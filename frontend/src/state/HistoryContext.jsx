import React, { createContext, useCallback, useContext, useMemo } from 'react'
import { useHistory } from '../hooks/useHistory.js'
import { useLibraryContext } from './LibraryContext.jsx'
import { usePlaybackContext } from './PlaybackContext.jsx'

const HistoryContext = createContext(null)

/** Normalizes any history item into a playable queue track snapshot. */
export function entryToPlayableTrack(entry) {
  if (!entry) return null
  if (entry.trackSnapshot && entry.trackSnapshot.id) {
    return {
      ...entry.trackSnapshot,
      id: entry.trackSnapshot.id,
      name: entry.trackSnapshot.name || entry.title,
      artist: entry.trackSnapshot.artist || entry.artist,
      duration: entry.trackSnapshot.duration || entry.duration,
      image: entry.trackSnapshot.image || entry.artworkUrl,
      coverImage: entry.trackSnapshot.coverImage || entry.artworkUrl
    }
  }
  return {
    id: entry.trackId,
    name: entry.title || 'Untitled',
    artist: entry.artist || 'Various Artists',
    album: { id: entry.albumId || null, name: entry.album || 'Single', url: '' },
    duration: entry.duration || 0,
    image: entry.artworkUrl || '',
    coverImage: entry.artworkUrl || '',
    downloadUrl: [],
    detailsLoaded: false
  }
}

/** Provides persistent listening history, quick resume playback, and pinned collection lookups. */
export function HistoryProvider({ children }) {
  const { library, showToast } = useLibraryContext()
  const { player, playbackContext, startQueue } = usePlaybackContext()

  const history = useHistory({
    scopeKey: library.user?.uid || 'guest',
    audioRef: player.audioRef,
    currentTrack: player.currentTrack,
    playbackContext,
    showToast
  })

  const pinnedIdSet = useMemo(() => {
    const set = new Set()
    history.pinnedContexts.forEach((p) => {
      if (p?.key) set.add(p.key)
      if (p?.id) set.add(`${p.kind}:${p.id}`)
    })
    return set
  }, [history.pinnedContexts])

  const playHistoryEntry = useCallback((entry, entryList = [], useResume = false) => {
    const playableList = (entryList.length ? entryList : [entry])
      .filter((e) => !e.unavailable)
      .map(entryToPlayableTrack)
      .filter(Boolean)
    if (!playableList.length) return
    const idx = Math.max(0, playableList.findIndex((t) => t.id === entry.trackId))
    const resumeAt = useResume && entry.lastPositionSeconds > 10 ? entry.lastPositionSeconds : 0
    startQueue(
      playableList,
      idx,
      { type: entry.contextType || 'queue', id: entry.contextId || '', name: entry.contextName || 'History' },
      resumeAt
    )
  }, [startQueue])

  const value = useMemo(() => ({
    history,
    pinnedIdSet,
    playHistoryEntry
  }), [history, pinnedIdSet, playHistoryEntry])

  return <HistoryContext.Provider value={value}>{children}</HistoryContext.Provider>
}

export function useHistoryContext() {
  const ctx = useContext(HistoryContext)
  if (!ctx) throw new Error('useHistoryContext must be used inside HistoryProvider')
  return ctx
}
