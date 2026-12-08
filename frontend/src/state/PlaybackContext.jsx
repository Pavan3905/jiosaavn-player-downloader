import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { usePlayer } from '../hooks/usePlayer.js'
import { toPlaybackTrack, usePlaybackSync } from '../hooks/usePlaybackSync.js'
import { useAudioTime } from '../utils/useAudioTime.js'
import { decodeHtmlEntities, fetchCollectionCached, normalizeTrack } from '../utils/helpers.js'
import { useLibraryContext } from './LibraryContext.jsx'

const PlaybackContext = createContext(null)

const loadFullScreenPlayer = () => import('../components/FullScreenPlayer.jsx')

/**
 * Coordinates local HTML5 playback + instant real-time cross-device sync
 * with optimistic remote control responsiveness.
 */
export function PlaybackProvider({ children }) {
  const { library, showToast } = useLibraryContext()
  const persistKey = library.user?.uid ? `music:player:${library.user.uid}` : ''

  const player = usePlayer({ showToast, persistKey })
  const playbackSync = usePlaybackSync({ user: library.user, player, showToast })

  const [playbackContext, setPlaybackContext] = useState({ type: 'queue', id: '', name: '' })
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [playerMounted, setPlayerMounted] = useState(false)
  const [fsTab, setFsTab] = useState('artwork')

  // Optimistic patch layered over remote session during command roundtrip so UI responds at 0ms
  const [optimisticRemote, setOptimisticRemote] = useState(null)
  const optimisticTimerRef = useRef(0)

  const applyOptimisticRemote = useCallback((patch) => {
    clearTimeout(optimisticTimerRef.current)
    setOptimisticRemote((prev) => ({ ...(prev || {}), ...patch, updatedAt: Date.now() }))
    optimisticTimerRef.current = setTimeout(() => setOptimisticRemote(null), 1600)
  }, [])

  // Clear optimistic overlay whenever fresh server session arrives
  useEffect(() => {
    clearTimeout(optimisticTimerRef.current)
    setOptimisticRemote(null)
  }, [playbackSync.session])

  const preloadNowPlaying = useCallback(() => {
    loadFullScreenPlayer().catch(() => {})
  }, [])

  const openFullPlayer = useCallback((tab = 'artwork') => {
    setPlayerMounted(true)
    setFsTab(tab)
    setIsFullScreen(true)
    if (!window.history.state?.fullPlayer) {
      window.history.pushState({ ...window.history.state, fullPlayer: true }, '', window.location.href)
    }
  }, [])

  const closeFullPlayer = useCallback(() => {
    setIsFullScreen(false)
    if (window.history.state?.fullPlayer) {
      window.history.back()
    }
  }, [])

  useEffect(() => () => {
    clearTimeout(optimisticTimerRef.current)
    player.audioRef.current?.pause()
  }, [player.audioRef])

  const remotePlayback = playbackSync.remoteActive
  const effectiveRemoteSession = useMemo(() => {
    if (!playbackSync.session) return null
    return optimisticRemote ? { ...playbackSync.session, ...optimisticRemote } : playbackSync.session
  }, [optimisticRemote, playbackSync.session])

  const displayTrack = remotePlayback ? effectiveRemoteSession?.currentTrack : player.currentTrack
  const displayQueue = remotePlayback ? (effectiveRemoteSession?.queue || []) : player.queue
  const displayIndex = remotePlayback ? (effectiveRemoteSession?.currentIndex ?? -1) : player.currentIndex
  const displayPlaying = remotePlayback ? Boolean(effectiveRemoteSession?.isPlaying) : player.isPlaying
  const displayShuffle = remotePlayback ? Boolean(effectiveRemoteSession?.shuffle) : player.shuffle
  const displayRepeat = remotePlayback ? (effectiveRemoteSession?.repeat || 'none') : player.repeat
  const displayVolume = remotePlayback ? (Number(effectiveRemoteSession?.volume) || 0) : player.volume

  const startQueue = useCallback((list, startIndex = 0, ctx = { type: 'queue', id: '', name: '' }, resumeSeconds = 0) => {
    if (!Array.isArray(list) || !list.length) return
    setPlaybackContext(ctx || { type: 'queue', id: '', name: '' })
    if (playbackSync.remoteActive) {
      const nextQueue = list.slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
      const boundedIdx = Math.max(0, Math.min(nextQueue.length - 1, startIndex))
      applyOptimisticRemote({
        queue: nextQueue,
        currentIndex: boundedIdx,
        currentTrack: nextQueue[boundedIdx],
        position: Math.max(0, resumeSeconds),
        isPlaying: true
      })
      playbackSync.sendCommand('playQueue', {
        queue: nextQueue,
        currentIndex: boundedIdx,
        position: Math.max(0, resumeSeconds),
        isPlaying: true
      })
      return
    }
    player.playQueue(list, startIndex, resumeSeconds)
  }, [applyOptimisticRemote, playbackSync, player])

  const addToPlaybackQueue = useCallback((track) => {
    if (!track?.id) return
    if (!playbackSync.remoteActive) return player.addToQueue(track)
    const base = playbackSync.session?.queue || []
    if (!playbackSync.session?.currentTrack && !base.length) return startQueue([track])
    const nextQueue = [...base, track].slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
    const curIdx = Math.max(0, playbackSync.session?.currentIndex ?? 0)
    applyOptimisticRemote({ queue: nextQueue, currentIndex: curIdx })
    playbackSync.sendCommand('setQueue', { queue: nextQueue, currentIndex: curIdx })
  }, [applyOptimisticRemote, playbackSync, player, startQueue])

  const playNextInPlaybackQueue = useCallback((track) => {
    if (!track?.id) return
    if (!playbackSync.remoteActive) return player.playNextInQueue(track)
    const base = playbackSync.session?.queue || []
    if (!playbackSync.session?.currentTrack && !base.length) return startQueue([track])
    const currentIndex = Math.max(0, playbackSync.session?.currentIndex ?? 0)
    const next = [...base]
    next.splice(currentIndex + 1, 0, track)
    const nextQueue = next.slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
    applyOptimisticRemote({ queue: nextQueue, currentIndex })
    playbackSync.sendCommand('setQueue', { queue: nextQueue, currentIndex })
  }, [applyOptimisticRemote, playbackSync, player, startQueue])

  const togglePlayback = useCallback(() => {
    if (remotePlayback) {
      applyOptimisticRemote({ isPlaying: !displayPlaying, position: playbackSync.getRemotePosition() })
      playbackSync.sendCommand('toggle')
    } else {
      player.togglePlayPause()
    }
  }, [applyOptimisticRemote, displayPlaying, playbackSync, player, remotePlayback])

  const playNext = useCallback(() => {
    if (remotePlayback) {
      const nextIdx = displayIndex + 1
      if (nextIdx < displayQueue.length) {
        applyOptimisticRemote({ currentIndex: nextIdx, currentTrack: displayQueue[nextIdx], position: 0, isPlaying: true })
      }
      playbackSync.sendCommand('next')
    } else {
      player.playNext()
    }
  }, [applyOptimisticRemote, displayIndex, displayQueue, playbackSync, player, remotePlayback])

  const playPrevious = useCallback(() => {
    if (remotePlayback) {
      playbackSync.sendCommand('previous')
    } else {
      player.playPrev()
    }
  }, [playbackSync, player, remotePlayback])

  const seekPlayback = useCallback((seconds) => {
    const safeSec = Math.max(0, seconds)
    if (remotePlayback) {
      applyOptimisticRemote({ position: safeSec })
      playbackSync.sendCommand('seek', { seconds: safeSec })
    } else {
      player.seek(seconds)
    }
  }, [applyOptimisticRemote, playbackSync, player, remotePlayback])

  const toggleShuffle = useCallback(() => {
    if (remotePlayback) {
      applyOptimisticRemote({ shuffle: !displayShuffle })
      playbackSync.sendCommand('shuffle', { enabled: !displayShuffle })
    } else {
      player.toggleShuffle()
    }
  }, [applyOptimisticRemote, displayShuffle, playbackSync, player, remotePlayback])

  const toggleRepeat = useCallback(() => {
    const next = displayRepeat === 'none' ? 'all' : displayRepeat === 'all' ? 'one' : 'none'
    if (remotePlayback) {
      applyOptimisticRemote({ repeat: next })
      playbackSync.sendCommand('repeat', { repeat: next })
    } else {
      player.toggleRepeat()
    }
  }, [applyOptimisticRemote, displayRepeat, playbackSync, player, remotePlayback])

  const changeVolume = useCallback((volume) => {
    const clamped = Math.max(0, Math.min(1, volume))
    if (remotePlayback) {
      applyOptimisticRemote({ volume: clamped })
      playbackSync.sendCommand('volume', { volume: clamped })
    } else {
      player.changeVolume(volume)
    }
  }, [applyOptimisticRemote, playbackSync, player, remotePlayback])

  const selectQueueTrack = useCallback((index) => {
    if (remotePlayback) {
      const nextQueue = displayQueue.slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
      applyOptimisticRemote({
        queue: nextQueue,
        currentIndex: index,
        currentTrack: nextQueue[index] || displayTrack,
        position: 0,
        isPlaying: true
      })
      playbackSync.sendCommand('playQueue', { queue: nextQueue, currentIndex: index, position: 0, isPlaying: true })
    } else if (index === player.currentIndex) {
      player.togglePlayPause()
    } else {
      player.playAtIndex(index)
    }
  }, [applyOptimisticRemote, displayQueue, displayTrack, playbackSync, player, remotePlayback])

  const replacePlaybackQueue = useCallback((queue, currentIndex = displayIndex) => {
    if (!remotePlayback) return player.replaceQueue(queue, currentIndex)
    const nextQueue = queue.slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
    const safeIdx = Math.max(0, currentIndex)
    applyOptimisticRemote({ queue: nextQueue, currentIndex: safeIdx })
    playbackSync.sendCommand('setQueue', { queue: nextQueue, currentIndex: safeIdx })
  }, [applyOptimisticRemote, displayIndex, playbackSync, player, remotePlayback])

  const removePlaybackQueueItem = useCallback((index) => {
    if (!remotePlayback) return player.removeFromQueue(index)
    if (index === displayIndex || index < 0 || index >= displayQueue.length) return
    const queue = displayQueue.filter((_, queueIndex) => queueIndex !== index)
    replacePlaybackQueue(queue, index < displayIndex ? displayIndex - 1 : displayIndex)
  }, [displayIndex, displayQueue, player, remotePlayback, replacePlaybackQueue])

  const clearPlaybackQueueUpcoming = useCallback(() => {
    if (!remotePlayback) return player.clearUpcoming()
    replacePlaybackQueue(displayQueue.slice(0, displayIndex + 1), displayIndex)
  }, [displayIndex, displayQueue, player, remotePlayback, replacePlaybackQueue])

  const reorderPlaybackQueue = useCallback((fromIndex, toIndex) => {
    if (!remotePlayback) return player.reorderQueue(fromIndex, toIndex)
    if (fromIndex === toIndex || fromIndex === displayIndex || toIndex === displayIndex) return
    const queue = [...displayQueue]
    const [moved] = queue.splice(fromIndex, 1)
    queue.splice(toIndex, 0, moved)
    const nextIndex = fromIndex < displayIndex && toIndex >= displayIndex
      ? displayIndex - 1
      : fromIndex > displayIndex && toIndex <= displayIndex
        ? displayIndex + 1
        : displayIndex
    replacePlaybackQueue(queue, nextIndex)
  }, [displayIndex, displayQueue, player, remotePlayback, replacePlaybackQueue])

  const playCollectionQuick = useCallback(async (id, type = 'playlists', { shufflePlay = false } = {}) => {
    if (!playbackSync.remoteActive && playbackContext?.id === id && player.stateRef.current.queue.length > 0 && !shufflePlay) {
      player.togglePlayPause()
      return
    }
    try {
      let list = []
      let sourceTitle = 'Collection'
      if (type === 'liked') {
        list = library.likes
        sourceTitle = 'Liked Songs'
      } else if (type === 'custom') {
        const d = await library.fetchCustomPlaylist(id)
        list = d.songs || []
        sourceTitle = d.name || 'Playlist'
      } else {
        const data = await fetchCollectionCached(id, type)
        list = ((type === 'artists' ? data.topSongs : data.songs) || []).map(normalizeTrack).filter(Boolean)
        sourceTitle = decodeHtmlEntities(data.name || data.title || 'Collection')
      }
      if (!list.length) return showToast('No playable tracks found', true)
      const shuffleEnabled = playbackSync.remoteActive
        ? Boolean(playbackSync.session?.shuffle)
        : player.stateRef.current.shuffle
      if (shufflePlay && !shuffleEnabled) {
        if (playbackSync.remoteActive) playbackSync.sendCommand('shuffle', { enabled: true })
        else player.toggleShuffle()
      }
      const idx = shufflePlay ? Math.floor(Math.random() * list.length) : 0
      startQueue(list, idx, { type, id, name: sourceTitle })
      showToast(`Playing “${sourceTitle}”`)
    } catch {
      showToast('Could not start playback', true)
    }
  }, [library, playbackContext?.id, playbackSync, player, showToast, startQueue])

  const enqueueCollection = useCallback(async (id, type = 'playlists') => {
    try {
      const data = type === 'custom'
        ? await library.fetchCustomPlaylist(id)
        : await fetchCollectionCached(id, type)
      const list = ((type === 'custom' ? data.songs : type === 'artists' ? data.topSongs : data.songs) || [])
        .map(normalizeTrack)
        .filter(Boolean)
      if (!list.length) return showToast('No playable tracks found', true)
      const sourceTitle = decodeHtmlEntities(data.name || data.title || 'Collection')
      if (playbackSync.remoteActive) {
        const base = playbackSync.session?.queue || []
        if (!playbackSync.session?.currentTrack && !base.length) {
          startQueue(list.slice(0, 20), 0, { type, id, name: sourceTitle })
        } else {
          const nextQueue = [...base, ...list.slice(0, 20)].slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
          playbackSync.sendCommand('setQueue', {
            queue: nextQueue,
            currentIndex: Math.max(0, playbackSync.session?.currentIndex ?? 0)
          })
        }
      } else {
        list.slice(0, 20).forEach((t) => player.addToQueue(t))
      }
      showToast(`Added ${Math.min(20, list.length)} tracks to queue`)
    } catch {
      showToast('Could not add to queue', true)
    }
  }, [library, playbackSync, player, showToast, startQueue])

  const value = useMemo(() => ({
    player,
    playbackSync,
    playbackContext,
    setPlaybackContext,
    remotePlayback,
    optimisticRemote,
    displayTrack,
    displayQueue,
    displayIndex,
    displayPlaying,
    displayShuffle,
    displayRepeat,
    displayVolume,
    startQueue,
    addToPlaybackQueue,
    playNextInPlaybackQueue,
    togglePlayback,
    playNext,
    playPrevious,
    seekPlayback,
    toggleShuffle,
    toggleRepeat,
    changeVolume,
    selectQueueTrack,
    removePlaybackQueueItem,
    clearPlaybackQueueUpcoming,
    reorderPlaybackQueue,
    playCollectionQuick,
    enqueueCollection,
    isFullScreen,
    setIsFullScreen,
    playerMounted,
    fsTab,
    openFullPlayer,
    closeFullPlayer,
    preloadNowPlaying
  }), [
    player, playbackSync, playbackContext, remotePlayback, optimisticRemote,
    displayTrack, displayQueue, displayIndex, displayPlaying, displayShuffle,
    displayRepeat, displayVolume, startQueue, addToPlaybackQueue, playNextInPlaybackQueue,
    togglePlayback, playNext, playPrevious, seekPlayback, toggleShuffle, toggleRepeat,
    changeVolume, selectQueueTrack, removePlaybackQueueItem, clearPlaybackQueueUpcoming,
    reorderPlaybackQueue, playCollectionQuick, enqueueCollection, isFullScreen,
    playerMounted, fsTab, openFullPlayer, closeFullPlayer, preloadNowPlaying
  ])

  return <PlaybackContext.Provider value={value}>{children}</PlaybackContext.Provider>
}

export function usePlaybackContext() {
  const ctx = useContext(PlaybackContext)
  if (!ctx) throw new Error('usePlaybackContext must be used inside PlaybackProvider')
  return ctx
}

export function useLivePlaybackProgress(active = true) {
  const { player, playbackSync, remotePlayback, optimisticRemote, displayTrack } = usePlaybackContext()
  const localAudioTime = useAudioTime(player.audioRef, active && !remotePlayback && Boolean(displayTrack))
  const [remotePos, setRemotePos] = useState(() => (
    remotePlayback ? playbackSync.getRemotePosition() : 0
  ))

  useEffect(() => {
    if (!active || !remotePlayback) return undefined
    setRemotePos(playbackSync.getRemotePosition())
    return playbackSync.subscribeRemotePosition((pos) => {
      setRemotePos(pos)
    })
  }, [active, playbackSync, remotePlayback])

  if (remotePlayback) {
    const duration = Number(playbackSync.session?.duration) || Number(displayTrack?.duration) || 0
    const currentTime = optimisticRemote && Number.isFinite(optimisticRemote.position)
      ? optimisticRemote.position
      : remotePos
    return { currentTime, duration, bufferedEnd: duration }
  }
  if (Number.isFinite(player.restoredPosition)) {
    return {
      currentTime: player.restoredPosition,
      duration: Number(displayTrack?.duration) || localAudioTime.duration || 0,
      bufferedEnd: 0
    }
  }
  return localAudioTime
}
