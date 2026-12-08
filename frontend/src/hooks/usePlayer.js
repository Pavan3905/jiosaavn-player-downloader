import { useCallback, useEffect, useRef, useState } from 'react'
import { resolveTrackDetails } from '../utils/helpers.js'
import { scheduleUpcomingWarmup } from '../lib/queryCache.js'
import {
  buildAudioCandidateUrls,
  createAudioElement,
  runFadeOutAndPause,
  runPlayFadeIn
} from '../audio/audioEngine.js'
import {
  appendRadioAdditions,
  buildRestoredQueueState,
  fetchRadioSuggestions,
  moveQueueTrack,
  pickNextQueueIndex,
  pickPrevQueueIndex,
  removeQueueTrackAt,
  toRestorableTrack
} from '../audio/queueManager.js'
import {
  bindMediaSessionHandlers,
  syncMediaSessionMetadata,
  syncMediaSessionPlaybackState,
  syncMediaSessionPosition
} from '../audio/mediaSessionBridge.js'

/**
 * React adapter over the HTMLAudioElement engine, queue state, sleep timer,
 * OS MediaSession integration, and throttled session snapshot persistence.
 */
export function usePlayer({ showToast, persistKey = '' }) {
  const audioRef = useRef(null)
  if (!audioRef.current) audioRef.current = createAudioElement()

  const playPromiseRef = useRef(null)
  const playRequestIdRef = useRef(0)
  const fallbackRef = useRef({ urls: [], index: 0, requestId: 0 })
  const playedIdsRef = useRef(new Set())
  const radioPromiseRef = useRef(null)
  const consecutiveErrorsRef = useRef(0)
  const pendingSeekTimeRef = useRef(0)
  const playingWaitersRef = useRef([])
  const lastPersistSaveRef = useRef(0)
  const sleepDeadlineRef = useRef(0)
  const fadeRafRef = useRef(0)

  const [queue, setQueue] = useState([])
  const [currentIndex, setCurrentIndex] = useState(-1)
  const [currentTrack, setCurrentTrack] = useState(null)
  const [restoredPosition, setRestoredPosition] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState('none')
  const [volume, setVolume] = useState(0.8)
  const [playbackRate, setPlaybackRate] = useState(1)
  const [sleepTimerMode, setSleepTimerModeState] = useState(null) // null | 15 | 30 | 'end'
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0)

  const stateRef = useRef({ queue, currentIndex, currentTrack, repeat, shuffle, volume, playbackRate, sleepTimerMode })
  useEffect(() => {
    stateRef.current = { queue, currentIndex, currentTrack, repeat, shuffle, volume, playbackRate, sleepTimerMode }
  }, [queue, currentIndex, currentTrack, repeat, shuffle, volume, playbackRate, sleepTimerMode])

  const resolvePlayingWaiters = useCallback((requestId, result) => {
    const remaining = []
    for (const waiter of playingWaitersRef.current) {
      if (waiter.requestId === requestId || !waiter.requestId) {
        clearTimeout(waiter.timer)
        waiter.resolve(result)
      } else {
        remaining.push(waiter)
      }
    }
    playingWaitersRef.current = remaining
  }, [])

  const applyPendingSeek = useCallback((audio) => {
    const target = pendingSeekTimeRef.current
    if (!(target > 0)) return true
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return false
    const clamped = Math.min(Math.max(0, audio.duration - 0.35), target)
    if (Math.abs(audio.currentTime - clamped) > 0.75) {
      try { audio.currentTime = clamped } catch {}
    }
    if (Math.abs(audio.currentTime - clamped) <= 0.85) {
      pendingSeekTimeRef.current = 0
      setRestoredPosition(null)
      return true
    }
    return false
  }, [])

  const getEffectivePosition = useCallback(() => {
    if (pendingSeekTimeRef.current > 0) return pendingSeekTimeRef.current
    const t = audioRef.current?.currentTime
    return Number.isFinite(t) && t >= 0 ? t : 0
  }, [])

  const persistSnapshotNow = useCallback((key = persistKey) => {
    const st = stateRef.current
    if (!key || !st.currentTrack?.id) return
    lastPersistSaveRef.current = Date.now()
    try {
      localStorage.setItem(key, JSON.stringify({
        currentIndex: Math.max(0, st.currentIndex),
        volume: st.volume,
        position: Math.max(0, Number(getEffectivePosition()) || 0),
        queue: st.queue.slice(0, 30).map(toRestorableTrack)
      }))
    } catch {}
  }, [getEffectivePosition, persistKey])

  // Restore snapshot on account switch / clear when signed out
  useEffect(() => {
    const audio = audioRef.current
    if (!persistKey) {
      playRequestIdRef.current += 1
      pendingSeekTimeRef.current = 0
      setRestoredPosition(null)
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      setQueue([])
      setCurrentIndex(-1)
      setCurrentTrack(null)
      setIsPlaying(false)
      setIsBuffering(false)
      return
    }
    try {
      const raw = localStorage.getItem(persistKey)
      if (!raw) return
      const saved = JSON.parse(raw)
      const list = Array.isArray(saved?.queue) ? saved.queue.filter((t) => t?.id).map(toRestorableTrack) : []
      const idx = Number.isInteger(saved?.currentIndex) ? saved.currentIndex : 0
      if (list.length > 0 && idx >= 0 && idx < list.length) {
        setQueue(list)
        setCurrentIndex(idx)
        setCurrentTrack(list[idx])
        const pos = Math.max(0, Number(saved?.position) || 0)
        pendingSeekTimeRef.current = pos
        setRestoredPosition(pos > 0 ? pos : null)
      }
      if (typeof saved?.volume === 'number' && Number.isFinite(saved.volume)) {
        const clamped = Math.max(0, Math.min(1, saved.volume))
        audio.volume = clamped
        setVolume(clamped)
      }
    } catch {}
  }, [persistKey])

  useEffect(() => {
    persistSnapshotNow()
  }, [persistKey, currentTrack, currentIndex, queue, volume, persistSnapshotNow])

  useEffect(() => {
    if (!persistKey) return undefined
    const saveNow = () => persistSnapshotNow()
    window.addEventListener('pagehide', saveNow)
    return () => window.removeEventListener('pagehide', saveNow)
  }, [persistKey, persistSnapshotNow])

  // Warm upcoming queue tracks in idle time for instant track transitions
  useEffect(() => {
    if (!currentTrack?.id || !queue.length) return undefined
    return scheduleUpcomingWarmup(queue, currentIndex)
  }, [currentTrack?.id, currentIndex, queue])

  const startSource = useCallback(async (url, resumeTime = 0, requestId = playRequestIdRef.current, options = {}) => {
    const audio = audioRef.current
    const targetResume = Math.max(0, Number(resumeTime) || 0)
    pendingSeekTimeRef.current = targetResume
    setRestoredPosition(targetResume > 0 ? targetResume : null)
    setIsBuffering(true)
    audio.src = url
    audio.playbackRate = stateRef.current.playbackRate || 1

    const waitPromise = options.waitForPlaying
      ? new Promise((resolve) => {
          const timer = setTimeout(() => {
            resolvePlayingWaiters(requestId, { started: false, reason: 'timeout' })
          }, 12000)
          playingWaitersRef.current.push({ requestId, resolve, timer })
        })
      : null

    const promise = audio.play()
    playPromiseRef.current = promise
    try {
      await promise
      if (requestId !== playRequestIdRef.current) {
        resolvePlayingWaiters(requestId, { started: false, reason: 'aborted' })
        return { started: false, reason: 'aborted' }
      }
      setIsPlaying(true)
      setIsBuffering(false)
      applyPendingSeek(audio)
      if (waitPromise) return await waitPromise
      return { started: true }
    } catch (err) {
      if (requestId === playRequestIdRef.current && err?.name !== 'AbortError') {
        setIsPlaying(false)
        setIsBuffering(false)
        if (options.silentAutoplayFallback && err?.name === 'NotAllowedError') {
          pendingSeekTimeRef.current = targetResume
          setRestoredPosition(targetResume > 0 ? targetResume : null)
          resolvePlayingWaiters(requestId, { started: false, reason: 'blocked' })
          return { started: false, reason: 'blocked' }
        }
        resolvePlayingWaiters(requestId, { started: false, reason: 'error' })
        return { started: false, reason: 'error' }
      }
      resolvePlayingWaiters(requestId, { started: false, reason: 'aborted' })
      return { started: false, reason: 'aborted' }
    }
  }, [applyPendingSeek, resolvePlayingWaiters])

  const replenishRadio = useCallback((seedTrack) => {
    if (!seedTrack?.id || radioPromiseRef.current) return radioPromiseRef.current
    const req = (async () => {
      const additions = await fetchRadioSuggestions(seedTrack, stateRef.current.queue, playedIdsRef.current)
      if (!additions.length) return []
      let added = []
      setQueue((prev) => {
        const res = appendRadioAdditions(prev, stateRef.current.currentIndex, additions)
        added = res.added
        if (res.currentIndex !== stateRef.current.currentIndex) {
          stateRef.current.currentIndex = res.currentIndex
          setCurrentIndex(res.currentIndex)
        }
        stateRef.current.queue = res.queue
        return res.queue
      })
      return added
    })().finally(() => {
      radioPromiseRef.current = null
    })
    radioPromiseRef.current = req
    return req
  }, [])

  const playAtIndex = useCallback(async (idx, customQueue = null, resumeTime = 0, options = {}) => {
    const list = customQueue || stateRef.current.queue
    if (idx < 0 || idx >= list.length) return { started: false, reason: 'invalid' }
    const requestId = ++playRequestIdRef.current
    resolvePlayingWaiters(null, { started: false, reason: 'aborted' })
    const track = list[idx]

    playedIdsRef.current.add(track.id)
    if (playedIdsRef.current.size > 150) {
      playedIdsRef.current.delete(playedIdsRef.current.values().next().value)
    }

    stateRef.current.queue = list
    stateRef.current.currentIndex = idx
    stateRef.current.currentTrack = track
    setCurrentIndex(idx)
    setCurrentTrack(track)

    let urls = buildAudioCandidateUrls(track)
    if (!urls.length) {
      setIsBuffering(true)
      try {
        await resolveTrackDetails(track)
        if (requestId !== playRequestIdRef.current) return { started: false, reason: 'aborted' }
        urls = buildAudioCandidateUrls(track)
      } catch (err) {
        if (requestId !== playRequestIdRef.current) return { started: false, reason: 'aborted' }
        setIsBuffering(false)
        if (!options.silentAutoplayFallback) showToast(err.message || 'Could not resolve audio stream', true)
        return { started: false, reason: 'error' }
      }
    }

    if (requestId !== playRequestIdRef.current) return { started: false, reason: 'aborted' }
    if (!urls.length) {
      setIsBuffering(false)
      if (!options.silentAutoplayFallback) showToast('Audio stream unavailable', true)
      return { started: false, reason: 'error' }
    }

    fallbackRef.current = { urls, index: 0, requestId }
    const startResult = await startSource(urls[0], resumeTime > 0 ? resumeTime : 0, requestId, options)

    if (list.length - 1 - idx <= 2 && stateRef.current.repeat === 'none') {
      replenishRadio(list[list.length - 1] || track)
    }
    return startResult
  }, [replenishRadio, resolvePlayingWaiters, showToast, startSource])

  const playQueue = useCallback((tracks, startIndex = 0, resumeTime = 0, options = {}) => {
    setQueue(tracks)
    return playAtIndex(startIndex, tracks, resumeTime, options)
  }, [playAtIndex])

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current
    if (!audio.src) {
      const targetIdx = stateRef.current.currentIndex >= 0 ? stateRef.current.currentIndex : 0
      if (stateRef.current.queue.length > targetIdx) {
        playAtIndex(targetIdx, null, pendingSeekTimeRef.current || 0)
      }
      return
    }
    if (audio.paused) {
      playPromiseRef.current = audio.play()
      playPromiseRef.current
        .then(() => {
          setIsPlaying(true)
          applyPendingSeek(audio)
        })
        .catch((err) => {
          if (err.name !== 'AbortError') showToast('Could not resume playback', true)
        })
    } else {
      audio.pause()
      setIsPlaying(false)
    }
  }, [applyPendingSeek, playAtIndex, showToast])

  const playNext = useCallback(async () => {
    const { queue: q, currentIndex: cIdx, shuffle: shuf, repeat: rep } = stateRef.current
    if (!q.length) return
    const nextIdx = pickNextQueueIndex({ queue: q, currentIndex: cIdx, shuffle: shuf, repeat: rep, playedIds: playedIdsRef.current })

    if (nextIdx >= q.length) {
      if (rep === 'all') {
        playAtIndex(0)
        return
      }
      const curr = q[cIdx]
      if (curr?.id) {
        const added = await (radioPromiseRef.current || replenishRadio(curr))
        const latestQueue = stateRef.current.queue
        if (added && added.length > 0) {
          playAtIndex(Math.max(0, latestQueue.length - added.length), latestQueue)
          return
        }
        if (latestQueue.length > 1) {
          playAtIndex(0, latestQueue)
          return
        }
      }
      setIsPlaying(false)
      return
    }
    playAtIndex(nextIdx)
  }, [playAtIndex, replenishRadio])

  const playPrev = useCallback(() => {
    const audio = audioRef.current
    const { queue: q, currentIndex: cIdx } = stateRef.current
    if (!q.length) return
    if (audio.currentTime > 3) {
      audio.currentTime = 0
      return
    }
    playAtIndex(pickPrevQueueIndex(q, cIdx))
  }, [playAtIndex])

  const seek = useCallback((time) => {
    if (!Number.isFinite(time)) return
    const next = Math.max(0, time)
    const audio = audioRef.current
    if (!audio.src) {
      pendingSeekTimeRef.current = next
      setRestoredPosition(next > 0 ? next : null)
      persistSnapshotNow()
      return
    }
    audio.currentTime = next
    persistSnapshotNow()
  }, [persistSnapshotNow])

  const fadeOutAndPause = useCallback((durationMs = 220) => {
    runFadeOutAndPause({ audio: audioRef.current, fadeRafRef, stateRef, setIsPlaying, durationMs })
  }, [])

  const changeVolume = useCallback((vol) => {
    const clamped = Math.max(0, Math.min(1, vol))
    audioRef.current.volume = clamped
    setVolume(clamped)
  }, [])

  const changePlaybackRate = useCallback((rate) => {
    const valid = Number.isFinite(rate) ? Math.max(0.5, Math.min(2, rate)) : 1
    audioRef.current.playbackRate = valid
    stateRef.current.playbackRate = valid
    setPlaybackRate(valid)
  }, [])

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      stateRef.current.shuffle = !prev
      showToast(!prev ? 'Shuffle on' : 'Shuffle off')
      return !prev
    })
  }, [showToast])

  const setShuffleMode = useCallback((enabled) => {
    const next = Boolean(enabled)
    stateRef.current.shuffle = next
    setShuffle(next)
  }, [])

  const toggleRepeat = useCallback(() => {
    setRepeat((prev) => {
      const next = prev === 'none' ? 'all' : prev === 'all' ? 'one' : 'none'
      stateRef.current.repeat = next
      showToast(next === 'one' ? 'Repeat one' : next === 'all' ? 'Repeat all' : 'Repeat off')
      return next
    })
  }, [showToast])

  const setRepeatMode = useCallback((mode) => {
    const next = ['none', 'all', 'one'].includes(mode) ? mode : 'none'
    stateRef.current.repeat = next
    setRepeat(next)
  }, [])

  const removeFromQueue = useCallback((removeIdx) => {
    setQueue((prev) => {
      const res = removeQueueTrackAt(prev, stateRef.current.currentIndex, removeIdx)
      if (!res.changed) return prev
      stateRef.current.queue = res.queue
      if (res.currentIndex !== stateRef.current.currentIndex) {
        stateRef.current.currentIndex = res.currentIndex
        setCurrentIndex(res.currentIndex)
      }
      return res.queue
    })
  }, [])

  const reorderQueue = useCallback((fromIdx, toIdx) => {
    setQueue((prev) => {
      const res = moveQueueTrack(prev, stateRef.current.currentIndex, fromIdx, toIdx)
      if (!res.changed) return prev
      stateRef.current.queue = res.queue
      if (res.currentIndex !== stateRef.current.currentIndex) {
        stateRef.current.currentIndex = res.currentIndex
        setCurrentIndex(res.currentIndex)
      }
      return res.queue
    })
  }, [])

  const replaceQueue = useCallback((tracks, currentIdx = stateRef.current.currentIndex) => {
    const next = Array.isArray(tracks) ? tracks : []
    const boundedIndex = next.length ? Math.max(0, Math.min(next.length - 1, Number(currentIdx) || 0)) : -1
    stateRef.current.queue = next
    stateRef.current.currentIndex = boundedIndex
    setQueue(next)
    setCurrentIndex(boundedIndex)
  }, [])

  const restorePlaybackState = useCallback((snapshot = {}) => {
    const restored = buildRestoredQueueState(snapshot)
    const audio = audioRef.current
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    pendingSeekTimeRef.current = restored.position
    setRestoredPosition(restored.position > 0 ? restored.position : null)
    setIsPlaying(false)
    setIsBuffering(false)

    stateRef.current.queue = restored.queue
    stateRef.current.currentIndex = restored.currentIndex
    stateRef.current.currentTrack = restored.currentTrack
    setQueue(restored.queue)
    setCurrentIndex(restored.currentIndex)
    setCurrentTrack(restored.currentTrack)

    if (typeof snapshot.volume === 'number' && Number.isFinite(snapshot.volume)) {
      const clamped = Math.max(0, Math.min(1, snapshot.volume))
      audio.volume = clamped
      stateRef.current.volume = clamped
      setVolume(clamped)
    }
    if (typeof snapshot.playbackRate === 'number' && Number.isFinite(snapshot.playbackRate)) {
      const validRate = Math.max(0.5, Math.min(2, snapshot.playbackRate))
      audio.playbackRate = validRate
      stateRef.current.playbackRate = validRate
      setPlaybackRate(validRate)
    }
    if (typeof snapshot.shuffle === 'boolean') {
      stateRef.current.shuffle = snapshot.shuffle
      setShuffle(snapshot.shuffle)
    }
    if (['none', 'all', 'one'].includes(snapshot.repeat)) {
      stateRef.current.repeat = snapshot.repeat
      setRepeat(snapshot.repeat)
    }
  }, [])

  const clearUpcoming = useCallback(() => {
    setQueue((prev) => {
      const next = stateRef.current.currentIndex < 0 ? [] : prev.slice(0, stateRef.current.currentIndex + 1)
      stateRef.current.queue = next
      return next
    })
    showToast('Cleared upcoming queue')
  }, [showToast])

  const addToQueue = useCallback((track) => {
    if (!track?.id) return
    if (!stateRef.current.currentTrack) return playQueue([track], 0)
    setQueue((prev) => {
      const next = [...prev, track]
      stateRef.current.queue = next
      return next
    })
    showToast(`Added “${track.name}” to queue`)
  }, [playQueue, showToast])

  const playNextInQueue = useCallback((track) => {
    if (!track?.id) return
    if (!stateRef.current.currentTrack) return playQueue([track], 0)
    setQueue((prev) => {
      const insertAt = Math.max(0, stateRef.current.currentIndex + 1)
      const next = [...prev.slice(0, insertAt), track, ...prev.slice(insertAt)]
      stateRef.current.queue = next
      return next
    })
    showToast(`Playing “${track.name}” next`)
  }, [playQueue, showToast])

  const setSleepTimer = useCallback((mode) => {
    if (!mode) {
      sleepDeadlineRef.current = 0
      setSleepTimerModeState(null)
      setSleepRemainingSec(0)
      audioRef.current.volume = stateRef.current.volume
      showToast('Sleep timer off')
      return
    }
    if (mode === 'end') {
      sleepDeadlineRef.current = 0
      setSleepTimerModeState('end')
      setSleepRemainingSec(0)
      audioRef.current.volume = stateRef.current.volume
      showToast('Stopping at end of track')
      return
    }
    const mins = Number(mode)
    if (!Number.isFinite(mins) || mins <= 0) return
    sleepDeadlineRef.current = Date.now() + mins * 60 * 1000
    setSleepTimerModeState(mins)
    setSleepRemainingSec(mins * 60)
    showToast(`Sleep timer set for ${mins} min`)
  }, [showToast])

  useEffect(() => {
    if (typeof sleepTimerMode !== 'number') return undefined
    const id = setInterval(() => {
      const remMs = sleepDeadlineRef.current - Date.now()
      if (remMs <= 0) {
        audioRef.current.pause()
        audioRef.current.volume = stateRef.current.volume
        sleepDeadlineRef.current = 0
        setIsPlaying(false)
        setSleepTimerModeState(null)
        setSleepRemainingSec(0)
        showToast('Sleep timer paused playback')
        return
      }
      setSleepRemainingSec(Math.ceil(remMs / 1000))
      if (remMs <= 8000) {
        audioRef.current.volume = stateRef.current.volume * Math.max(0.05, remMs / 8000)
      }
    }, 500)
    return () => clearInterval(id)
  }, [sleepTimerMode, showToast])

  const actionsRef = useRef({
    playNext, playPrev, togglePlayPause, seek, showToast,
    startSource, applyPendingSeek, resolvePlayingWaiters, persistSnapshotNow
  })
  useEffect(() => {
    actionsRef.current = {
      playNext, playPrev, togglePlayPause, seek, showToast,
      startSource, applyPendingSeek, resolvePlayingWaiters, persistSnapshotNow
    }
  }, [playNext, playPrev, togglePlayPause, seek, showToast, startSource, applyPendingSeek, resolvePlayingWaiters, persistSnapshotNow])

  // Bind HTML5 Audio events cleanly once
  useEffect(() => {
    const audio = audioRef.current
    audio.volume = stateRef.current.volume

    const onWaiting = () => setIsBuffering(true)
    const onCanPlay = () => {
      setIsBuffering(false)
      actionsRef.current.applyPendingSeek(audio)
    }
    const onLoadedMetadata = () => {
      actionsRef.current.applyPendingSeek(audio)
      syncMediaSessionPosition(audio)
    }
    const onSeeked = () => {
      actionsRef.current.applyPendingSeek(audio)
      syncMediaSessionPosition(audio)
      if (!audio.paused && !pendingSeekTimeRef.current) {
        actionsRef.current.resolvePlayingWaiters(playRequestIdRef.current, { started: true })
      }
    }
    const onTimeUpdate = () => {
      if (!audio.paused && Date.now() - lastPersistSaveRef.current > 2000) {
        actionsRef.current.persistSnapshotNow()
      }
    }
    const onPlaying = () => {
      consecutiveErrorsRef.current = 0
      const settled = actionsRef.current.applyPendingSeek(audio)
      setIsPlaying(true)
      setIsBuffering(false)
      syncMediaSessionPosition(audio)
      if (settled) {
        actionsRef.current.resolvePlayingWaiters(playRequestIdRef.current, { started: true })
      }
      runPlayFadeIn({ audio, fadeRafRef, stateRef })
    }
    const onPause = () => {
      cancelAnimationFrame(fadeRafRef.current)
      setIsPlaying(false)
      syncMediaSessionPosition(audio)
      actionsRef.current.persistSnapshotNow()
    }
    const onEnded = () => {
      setIsBuffering(false)
      if (stateRef.current.sleepTimerMode === 'end') {
        sleepDeadlineRef.current = 0
        setSleepTimerModeState(null)
        setSleepRemainingSec(0)
        setIsPlaying(false)
        actionsRef.current.showToast('Stopped at end of track')
        return
      }
      if (stateRef.current.repeat === 'one') {
        audio.currentTime = 0
        audio.play().catch(() => {})
      } else {
        actionsRef.current.playNext()
      }
    }
    const onError = async () => {
      if (!audio.src) return
      const fb = fallbackRef.current
      if (fb.requestId !== playRequestIdRef.current) return
      if (fb.index + 1 < fb.urls.length) {
        fb.index += 1
        actionsRef.current.startSource(
          fb.urls[fb.index],
          pendingSeekTimeRef.current || audio.currentTime || 0,
          fb.requestId
        )
        return
      }
      const activeTrack = stateRef.current.currentTrack
      if (activeTrack?.id && !activeTrack.detailsLoaded) {
        try {
          await resolveTrackDetails(activeTrack)
          if (fb.requestId !== playRequestIdRef.current) return
          const freshUrls = buildAudioCandidateUrls(activeTrack)
          if (freshUrls.length) {
            fallbackRef.current = { urls: freshUrls, index: 0, requestId: fb.requestId }
            actionsRef.current.startSource(
              freshUrls[0],
              pendingSeekTimeRef.current || audio.currentTime || 0,
              fb.requestId
            )
            return
          }
        } catch {}
      }
      actionsRef.current.resolvePlayingWaiters(fb.requestId, { started: false, reason: 'error' })
      consecutiveErrorsRef.current += 1
      if (stateRef.current.queue.length > 1 && consecutiveErrorsRef.current < 3) {
        actionsRef.current.playNext()
        return
      }
      setIsBuffering(false)
      setIsPlaying(false)
      actionsRef.current.showToast('Stream unavailable for this track', true)
    }

    const syncPos = () => syncMediaSessionPosition(audio)
    audio.addEventListener('loadstart', onWaiting)
    audio.addEventListener('waiting', onWaiting)
    audio.addEventListener('canplay', onCanPlay)
    audio.addEventListener('playing', onPlaying)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('error', onError)
    audio.addEventListener('loadedmetadata', onLoadedMetadata)
    audio.addEventListener('durationchange', syncPos)
    audio.addEventListener('seeked', onSeeked)
    audio.addEventListener('timeupdate', onTimeUpdate)

    return () => {
      audio.removeEventListener('loadstart', onWaiting)
      audio.removeEventListener('waiting', onWaiting)
      audio.removeEventListener('canplay', onCanPlay)
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
      audio.removeEventListener('durationchange', syncPos)
      audio.removeEventListener('seeked', onSeeked)
      audio.removeEventListener('timeupdate', onTimeUpdate)
    }
  }, [])

  useEffect(() => { syncMediaSessionPlaybackState(isPlaying) }, [isPlaying])
  useEffect(() => { syncMediaSessionMetadata(currentTrack) }, [currentTrack])
  useEffect(() => { bindMediaSessionHandlers(audioRef.current, actionsRef) }, [])

  return {
    audioRef,
    stateRef,
    queue,
    setQueue,
    currentIndex,
    currentTrack,
    restoredPosition,
    isPlaying,
    isBuffering,
    shuffle,
    repeat,
    volume,
    playbackRate,
    sleepTimerMode,
    sleepRemainingSec,
    getEffectivePosition,
    playAtIndex,
    playQueue,
    togglePlayPause,
    fadeOutAndPause,
    playNext,
    playPrev,
    seek,
    changeVolume,
    changePlaybackRate,
    toggleShuffle,
    setShuffleMode,
    toggleRepeat,
    setRepeatMode,
    removeFromQueue,
    reorderQueue,
    replaceQueue,
    restorePlaybackState,
    clearUpcoming,
    addToQueue,
    playNextInQueue,
    setSleepTimer
  }
}
