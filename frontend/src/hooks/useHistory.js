import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getHistoryService } from '../services/historyService.js'

export function useHistory({ scopeKey = 'guest', audioRef, currentTrack, playbackContext, showToast }) {
  const service = useMemo(() => getHistoryService(scopeKey), [scopeKey])
  const [snapshot, setSnapshot] = useState(() => ({
    entries: service.getAllEntries(),
    paused: service.isPaused(),
    pinnedContexts: service.getPinnedContexts()
  }))

  useEffect(() => {
    setSnapshot({
      entries: service.getAllEntries(),
      paused: service.isPaused(),
      pinnedContexts: service.getPinnedContexts()
    })
    return service.subscribe((next) => {
      setSnapshot({
        entries: [...next.entries],
        paused: Boolean(next.paused),
        pinnedContexts: [...(next.pinnedContexts || [])]
      })
    })
  }, [service])

  // Track cumulative play duration to enforce >=30s OR >=50% duration recording rule
  const sessionRef = useRef({
    trackId: '',
    entryId: '',
    listenedSeconds: 0,
    lastPos: 0,
    completed: false,
    lastFlushTs: 0,
    context: null
  })
  const contextRef = useRef(playbackContext)
  useEffect(() => {
    contextRef.current = playbackContext
  }, [playbackContext])

  useEffect(() => {
    const audio = audioRef?.current
    if (!audio || !currentTrack?.id) return undefined

    // Flush previous unfinished session before starting the new track session
    if (sessionRef.current.entryId && sessionRef.current.trackId !== currentTrack.id) {
      service.updateEntry(
        sessionRef.current.entryId,
        {
          lastPositionSeconds: Math.round(sessionRef.current.lastPos),
          listenedSeconds: Math.round(sessionRef.current.listenedSeconds),
          completed: sessionRef.current.completed
        },
        { debounce: false }
      )
    }

    sessionRef.current = {
      trackId: currentTrack.id,
      entryId: '',
      listenedSeconds: 0,
      lastPos: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
      completed: false,
      lastFlushTs: Date.now(),
      context: contextRef.current || { contextType: 'queue', contextId: '', contextName: '' }
    }

    const tryRecordOrUpdate = (forceFlush = false, forceCompleted = false) => {
      const s = sessionRef.current
      if (!s.trackId || s.trackId !== currentTrack.id) return
      const curTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0
      const duration = Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : Number(currentTrack.duration) || 0

      if (!s.entryId && !service.isPaused()) {
        const threshold = duration > 0 ? Math.min(30, duration * 0.5) : 30
        if (s.listenedSeconds >= threshold) {
          const ctx = s.context || {}
          const created = service.addEntry({
            trackId: currentTrack.id,
            title: currentTrack.name || 'Untitled',
            artist: currentTrack.artist || 'Various Artists',
            album: currentTrack.album?.name || '',
            albumId: currentTrack.album?.id || null,
            artworkUrl: currentTrack.image || currentTrack.coverImage || '',
            duration,
            playedAt: new Date().toISOString(),
            listenedSeconds: s.listenedSeconds,
            completed: forceCompleted || (duration > 0 && curTime >= duration * 0.9),
            contextType: ctx.type || 'queue',
            contextId: ctx.id || '',
            contextName: ctx.name || '',
            lastPositionSeconds: curTime,
            trackSnapshot: currentTrack
          })
          if (created) {
            s.entryId = created.id
            s.completed = created.completed
            s.lastFlushTs = Date.now()
          }
          return
        }
      }

      if (s.entryId) {
        const isDone = forceCompleted || s.completed || (duration > 0 && curTime >= duration * 0.9)
        s.completed = isDone
        const now = Date.now()
        if (forceFlush || now - s.lastFlushTs >= 2500) {
          s.lastFlushTs = now
          service.updateEntry(
            s.entryId,
            {
              lastPositionSeconds: curTime,
              listenedSeconds: s.listenedSeconds,
              completed: isDone
            },
            { debounce: !forceFlush }
          )
        }
      }
    }

    const onTimeUpdate = () => {
      const s = sessionRef.current
      const curTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0
      const delta = curTime - s.lastPos
      if (delta > 0 && delta <= 2.5) {
        s.listenedSeconds += delta
      }
      s.lastPos = curTime
      tryRecordOrUpdate(false, false)
    }

    const onPause = () => {
      tryRecordOrUpdate(true, false)
    }

    const onEnded = () => {
      tryRecordOrUpdate(true, true)
      // Reset session if track loops via repeat-one
      sessionRef.current = {
        trackId: currentTrack.id,
        entryId: '',
        listenedSeconds: 0,
        lastPos: 0,
        completed: false,
        lastFlushTs: Date.now(),
        context: contextRef.current || { type: 'queue', id: '', name: '' }
      }
    }

    audio.addEventListener('timeupdate', onTimeUpdate)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)

    return () => {
      tryRecordOrUpdate(true, false)
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
    }
  }, [audioRef, currentTrack, service])

  const recentlyPlayed = useMemo(() => {
    const seenTracks = new Set()
    const out = []
    for (const entry of snapshot.entries) {
      if (!entry?.trackId || seenTracks.has(entry.trackId)) continue
      seenTracks.add(entry.trackId)
      out.push(entry)
      if (out.length >= 12) break
    }
    return out
  }, [snapshot.entries])

  const hasUnfinishedTrack = useMemo(() => {
    const first = recentlyPlayed[0]
    return Boolean(
      first &&
      !first.completed &&
      first.lastPositionSeconds >= 10 &&
      first.duration > 30 &&
      first.lastPositionSeconds < first.duration * 0.9
    )
  }, [recentlyPlayed])

  const recentContexts = useMemo(() => {
    const seenCtx = new Set()
    const out = []
    for (const entry of snapshot.entries) {
      const type = entry.contextType
      const id = entry.contextId
      if (!id || (type !== 'playlists' && type !== 'albums' && type !== 'custom' && type !== 'liked' && type !== 'artists')) {
        continue
      }
      const key = `${type}:${id}`
      if (seenCtx.has(key)) continue
      seenCtx.add(key)
      out.push({
        key: `hist-${key}`,
        kind: type,
        id,
        name: entry.contextName || entry.album || entry.title,
        image: entry.artworkUrl || '',
        sub: type === 'liked' ? 'Liked Songs' : type === 'albums' ? 'Album' : 'Playlist',
        fromHistory: true
      })
      if (out.length >= 6) break
    }
    return out
  }, [snapshot.entries])

  const removeEntryWithUndo = useCallback((id) => {
    const removed = service.removeEntry(id)
    if (!removed) return
    showToast?.('Removed from history', {
      actionLabel: 'Undo',
      onAction: () => service.restoreEntry(removed)
    })
  }, [service, showToast])

  const removeManyEntries = useCallback((ids) => {
    const removed = service.removeEntries(ids)
    if (removed.length) {
      showToast?.(`Removed ${removed.length} ${removed.length === 1 ? 'item' : 'items'} from history`, {
        actionLabel: 'Undo',
        onAction: () => removed.forEach((entry) => service.restoreEntry(entry))
      })
    }
  }, [service, showToast])

  const clearAllHistory = useCallback(() => {
    service.clear()
    showToast?.('Listening history cleared')
  }, [service, showToast])

  const togglePaused = useCallback(() => {
    const next = !service.isPaused()
    service.setPaused(next)
    showToast?.(next ? 'Listening history paused' : 'Listening history resumed')
    return next
  }, [service, showToast])

  const togglePinContext = useCallback((ctx) => {
    const pinned = service.togglePinContext(ctx)
    showToast?.(pinned ? `Pinned “${ctx.name}” to Quick access` : `Unpinned “${ctx.name}”`)
    return pinned
  }, [service, showToast])

  return {
    service,
    entries: snapshot.entries,
    isPaused: snapshot.paused,
    pinnedContexts: snapshot.pinnedContexts,
    recentlyPlayed,
    hasUnfinishedTrack,
    recentContexts,
    removeEntryWithUndo,
    removeManyEntries,
    clearAllHistory,
    togglePaused,
    togglePinContext
  }
}
