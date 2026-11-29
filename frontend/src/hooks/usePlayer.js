import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl, getAudioCandidates, normalizeTrack } from '../utils/helpers.js'
import { resolveTrackDetails } from '../utils/audioTagger.js'

const toRestorableTrack = (track) => ({
  ...track,
  downloadUrl: [],
  detailsLoaded: false
})

const HIGHEST_QUALITY = '320kbps'

export function usePlayer({ showToast, persistKey = '' }) {
  const audioRef = useRef(null)
  if (!audioRef.current) {
    const audio = new Audio()
    audio.preload = 'auto'
    audio.playsInline = true
    audio.setAttribute('playsinline', '')
    audioRef.current = audio
  }

  const playPromiseRef = useRef(null)
  const playRequestIdRef = useRef(0)
  const fallbackRef = useRef({ urls: [], index: 0 })
  const playedIdsRef = useRef(new Set())
  const radioPromiseRef = useRef(null)
  const consecutiveErrorsRef = useRef(0)

  const [queue, setQueue] = useState([])
  const [currentIndex, setCurrentIndex] = useState(-1)
  const [currentTrack, setCurrentTrack] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState('none')
  const [volume, setVolume] = useState(0.8)
  const [sleepTimerMode, setSleepTimerModeState] = useState(null) // null | 15 | 30 | 'end'
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0)
  const sleepDeadlineRef = useRef(0)
  const fadeRafRef = useRef(0)

  const stateRef = useRef({ queue, currentIndex, currentTrack, repeat, shuffle, volume, sleepTimerMode })
  useEffect(() => {
    stateRef.current = { queue, currentIndex, currentTrack, repeat, shuffle, volume, sleepTimerMode }
  }, [queue, currentIndex, currentTrack, repeat, shuffle, volume, sleepTimerMode])

  useEffect(() => {
    const audio = audioRef.current
    if (!persistKey) {
      playRequestIdRef.current += 1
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
      const list = Array.isArray(saved?.queue)
        ? saved.queue.filter((t) => t?.id).map(toRestorableTrack)
        : []
      const idx = Number.isInteger(saved?.currentIndex) ? saved.currentIndex : 0
      if (list.length > 0 && idx >= 0 && idx < list.length) {
        setQueue(list)
        setCurrentIndex(idx)
        setCurrentTrack(list[idx])
      }
      if (typeof saved?.volume === 'number' && Number.isFinite(saved.volume)) {
        const clamped = Math.max(0, Math.min(1, saved.volume))
        audio.volume = clamped
        setVolume(clamped)
      }
    } catch {}
  }, [persistKey])

  useEffect(() => {
    if (!persistKey || !currentTrack?.id) return
    try {
      localStorage.setItem(persistKey, JSON.stringify({
        currentIndex: Math.max(0, currentIndex),
        volume,
        queue: queue.slice(0, 30).map(toRestorableTrack)
      }))
    } catch {}
  }, [persistKey, currentTrack, currentIndex, queue, volume])

  const buildUrls = useCallback((track) => {
    const urls = []
    for (const c of getAudioCandidates(track, HIGHEST_QUALITY)) {
      urls.push(c.url, apiUrl(`/api/stream?url=${encodeURIComponent(c.url)}`))
    }
    return urls
  }, [])

  const startSource = useCallback(async (url, resumeTime = 0, requestId = playRequestIdRef.current) => {
    const audio = audioRef.current
    setIsBuffering(true)
    audio.src = url
    audio.onloadedmetadata = resumeTime > 0
      ? () => {
          if (audio.src === url && Number.isFinite(audio.duration) && resumeTime < audio.duration) {
            audio.currentTime = resumeTime
          }
          audio.onloadedmetadata = null
        }
      : null
    const promise = audio.play()
    playPromiseRef.current = promise
    try {
      await promise
      if (requestId !== playRequestIdRef.current) return
      setIsPlaying(true)
      setIsBuffering(false)
    } catch (err) {
      if (requestId === playRequestIdRef.current && err.name !== 'AbortError') {
        setIsPlaying(false)
        setIsBuffering(false)
      }
    }
  }, [])

  const fetchSimilarTracks = useCallback(async (seedTrack, existingList = []) => {
    if (!seedTrack?.id) return []
    const exclude = new Set(playedIdsRef.current)
    existingList.forEach((t) => { if (t?.id) exclude.add(t.id) })
    exclude.add(seedTrack.id)

    let candidates = []
    try {
      const res = await fetch(apiUrl(`/api/songs/${encodeURIComponent(seedTrack.id)}/suggestions?limit=15`))
      if (res.ok) {
        const json = await res.json()
        candidates = (json.data || []).map(normalizeTrack).filter((t) => t && !exclude.has(t.id))
      }
    } catch {}

    if (!candidates.length) {
      const q = (seedTrack.artist || '').split(',')[0].trim() || seedTrack.name
      if (q) {
        try {
          const res = await fetch(apiUrl(`/api/search/songs?query=${encodeURIComponent(q)}&page=0&limit=15&sort=smart`))
          if (res.ok) {
            const json = await res.json()
            candidates = (json.data?.results || []).map(normalizeTrack).filter((t) => t && !exclude.has(t.id))
          }
        } catch {}
      }
    }

    if (candidates[0] && !candidates[0].detailsLoaded) {
      await resolveTrackDetails(candidates[0]).catch(() => {})
    }
    return candidates
  }, [])

  const replenishRadio = useCallback((seedTrack) => {
    if (!seedTrack?.id || radioPromiseRef.current) return radioPromiseRef.current
    const req = (async () => {
      const baseQueue = stateRef.current.queue
      const additions = await fetchSimilarTracks(seedTrack, baseQueue)
      if (!additions.length) return []
      let added = []
      setQueue((prev) => {
        const seen = new Set(prev.map((t) => t.id))
        added = additions.filter((t) => !seen.has(t.id))
        if (!added.length) return prev
        let nextQueue = [...prev, ...added]
        // Trim stale already-played tracks if queue grows very long during continuous sessions
        if (nextQueue.length > 80 && stateRef.current.currentIndex > 30) {
          const drop = stateRef.current.currentIndex - 20
          nextQueue = nextQueue.slice(drop)
          const adjustedIdx = stateRef.current.currentIndex - drop
          stateRef.current.currentIndex = adjustedIdx
          setCurrentIndex(adjustedIdx)
        }
        stateRef.current.queue = nextQueue
        return nextQueue
      })
      return added
    })().finally(() => {
      radioPromiseRef.current = null
    })
    radioPromiseRef.current = req
    return req
  }, [fetchSimilarTracks])

  const playAtIndex = useCallback(async (idx, customQueue = null) => {
    const list = customQueue || stateRef.current.queue
    if (idx < 0 || idx >= list.length) return
    const requestId = ++playRequestIdRef.current
    const track = list[idx]

    playedIdsRef.current.add(track.id)
    if (playedIdsRef.current.size > 150) {
      const oldest = playedIdsRef.current.values().next().value
      playedIdsRef.current.delete(oldest)
    }

    stateRef.current.queue = list
    stateRef.current.currentIndex = idx
    stateRef.current.currentTrack = track
    setCurrentIndex(idx)
    setCurrentTrack(track)

    let urls = buildUrls(track)
    if (!urls.length) {
      setIsBuffering(true)
      try {
        await resolveTrackDetails(track)
        if (requestId !== playRequestIdRef.current) return
        urls = buildUrls(track)
      } catch (err) {
        if (requestId !== playRequestIdRef.current) return
        setIsBuffering(false)
        showToast(err.message || 'Could not resolve audio stream', true)
        return
      }
    }

    if (requestId !== playRequestIdRef.current) return
    if (!urls.length) {
      setIsBuffering(false)
      showToast('Audio stream unavailable', true)
      return
    }

    fallbackRef.current = { urls, index: 0, requestId }
    const playPromise = startSource(urls[0], 0, requestId)

    const upcoming = list[idx + 1]
    if (upcoming && !upcoming.detailsLoaded) {
      resolveTrackDetails(upcoming).catch(() => {})
    }
    const afterNext = list[idx + 2]
    if (afterNext && !afterNext.detailsLoaded) {
      resolveTrackDetails(afterNext).catch(() => {})
    }

    if (list.length - 1 - idx <= 2 && stateRef.current.repeat === 'none') {
      replenishRadio(list[list.length - 1] || track)
    }

    await playPromise
  }, [buildUrls, replenishRadio, showToast, startSource])

  const playQueue = useCallback((tracks, startIndex = 0) => {
    setQueue(tracks)
    playAtIndex(startIndex, tracks)
  }, [playAtIndex])

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current
    if (!audio.src) {
      const targetIdx = stateRef.current.currentIndex >= 0 ? stateRef.current.currentIndex : 0
      if (stateRef.current.queue.length > targetIdx) playAtIndex(targetIdx)
      return
    }
    if (audio.paused) {
      playPromiseRef.current = audio.play()
      playPromiseRef.current
        .then(() => setIsPlaying(true))
        .catch((err) => {
          if (err.name !== 'AbortError') showToast('Could not resume playback', true)
        })
    } else {
      audio.pause()
      setIsPlaying(false)
    }
  }, [playAtIndex, showToast])

  const playNext = useCallback(async () => {
    const { queue: q, currentIndex: cIdx, shuffle: shuf, repeat: rep } = stateRef.current
    if (!q.length) return

    let nextIdx = cIdx + 1
    if (shuf && q.length > 1) {
      const unplayedIndices = []
      for (let i = 0; i < q.length; i++) {
        if (i !== cIdx && !playedIdsRef.current.has(q[i].id)) unplayedIndices.push(i)
      }
      if (unplayedIndices.length > 0) {
        nextIdx = unplayedIndices[Math.floor(Math.random() * unplayedIndices.length)]
      } else if (rep === 'none') {
        nextIdx = q.length
      } else {
        nextIdx = Math.floor(Math.random() * q.length)
        if (nextIdx === cIdx) nextIdx = (nextIdx + 1) % q.length
      }
    }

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
          const addedIdx = Math.max(0, latestQueue.length - added.length)
          playAtIndex(addedIdx, latestQueue)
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
    playAtIndex(cIdx > 0 ? cIdx - 1 : q.length - 1)
  }, [playAtIndex])

  const seek = useCallback((time) => {
    if (Number.isFinite(time)) audioRef.current.currentTime = Math.max(0, time)
  }, [])

  const changeVolume = useCallback((vol) => {
    const clamped = Math.max(0, Math.min(1, vol))
    audioRef.current.volume = clamped
    setVolume(clamped)
  }, [])

  const toggleShuffle = useCallback(() => {
    setShuffle((prev) => {
      showToast(!prev ? 'Shuffle on' : 'Shuffle off')
      return !prev
    })
  }, [showToast])

  const toggleRepeat = useCallback(() => {
    setRepeat((prev) => {
      const next = prev === 'none' ? 'all' : prev === 'all' ? 'one' : 'none'
      showToast(next === 'one' ? 'Repeat one' : next === 'all' ? 'Repeat all' : 'Repeat off')
      return next
    })
  }, [showToast])

  const removeFromQueue = useCallback((removeIdx) => {
    setQueue((prev) => {
      if (removeIdx === stateRef.current.currentIndex) return prev
      if (removeIdx < stateRef.current.currentIndex) setCurrentIndex((c) => Math.max(0, c - 1))
      return prev.filter((_, i) => i !== removeIdx)
    })
  }, [])

  const clearUpcoming = useCallback(() => {
    setQueue((prev) => (stateRef.current.currentIndex < 0 ? [] : prev.slice(0, stateRef.current.currentIndex + 1)))
    showToast('Cleared upcoming queue')
  }, [showToast])

  const addToQueue = useCallback((track) => {
    if (!track?.id) return
    if (!stateRef.current.currentTrack) {
      playQueue([track], 0)
      return
    }
    setQueue((prev) => {
      const next = [...prev, track]
      stateRef.current.queue = next
      return next
    })
    showToast(`Added “${track.name}” to queue`)
  }, [playQueue, showToast])

  const playNextInQueue = useCallback((track) => {
    if (!track?.id) return
    if (!stateRef.current.currentTrack) {
      playQueue([track], 0)
      return
    }
    setQueue((prev) => {
      const cIdx = stateRef.current.currentIndex
      const insertAt = Math.max(0, cIdx + 1)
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
      const remSec = Math.ceil(remMs / 1000)
      setSleepRemainingSec(remSec)
      if (remMs <= 8000) {
        audioRef.current.volume = stateRef.current.volume * Math.max(0.05, remMs / 8000)
      }
    }, 500)
    return () => clearInterval(id)
  }, [sleepTimerMode, showToast])

  const actionsRef = useRef({ playNext, playPrev, togglePlayPause, seek, showToast, startSource })
  useEffect(() => {
    actionsRef.current = { playNext, playPrev, togglePlayPause, seek, showToast, startSource }
  }, [playNext, playPrev, togglePlayPause, seek, showToast, startSource])

  useEffect(() => {
    const audio = audioRef.current
    audio.volume = stateRef.current.volume

    const syncMediaPosition = () => {
      if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return
      const duration = audio.duration
      const position = audio.currentTime
      if (Number.isFinite(duration) && duration > 0 && Number.isFinite(position) && position >= 0 && position <= duration) {
        try {
          navigator.mediaSession.setPositionState({
            duration,
            playbackRate: audio.playbackRate || 1,
            position
          })
        } catch {}
      }
    }

    const onWaiting = () => setIsBuffering(true)
    const onCanPlay = () => setIsBuffering(false)
    const onPlaying = () => {
      consecutiveErrorsRef.current = 0
      setIsPlaying(true)
      setIsBuffering(false)
      syncMediaPosition()

      cancelAnimationFrame(fadeRafRef.current)
      const targetVol = stateRef.current.volume
      if (audio.currentTime < 0.8 && stateRef.current.sleepTimerMode === null && typeof requestAnimationFrame !== 'undefined') {
        const start = performance.now()
        const dur = 380
        audio.volume = targetVol * 0.25
        const step = (now) => {
          const t = Math.min(1, (now - start) / dur)
          if (!audio.paused && stateRef.current.sleepTimerMode === null) {
            audio.volume = stateRef.current.volume * (0.25 + 0.75 * t)
          }
          if (t < 1 && !audio.paused) {
            fadeRafRef.current = requestAnimationFrame(step)
          }
        }
        fadeRafRef.current = requestAnimationFrame(step)
      }
    }
    const onPause = () => {
      cancelAnimationFrame(fadeRafRef.current)
      setIsPlaying(false)
      syncMediaPosition()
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
    const onError = () => {
      if (!audio.src) return
      const fb = fallbackRef.current
      if (fb.requestId !== playRequestIdRef.current) return
      if (fb.index + 1 < fb.urls.length) {
        fb.index += 1
        actionsRef.current.startSource(fb.urls[fb.index], audio.currentTime || 0, fb.requestId)
        return
      }
      consecutiveErrorsRef.current += 1
      if (stateRef.current.queue.length > 1 && consecutiveErrorsRef.current < 3) {
        actionsRef.current.playNext()
        return
      }
      setIsBuffering(false)
      setIsPlaying(false)
      actionsRef.current.showToast('Stream unavailable for this track', true)
    }

    audio.addEventListener('loadstart', onWaiting)
    audio.addEventListener('waiting', onWaiting)
    audio.addEventListener('canplay', onCanPlay)
    audio.addEventListener('playing', onPlaying)
    audio.addEventListener('pause', onPause)
    audio.addEventListener('ended', onEnded)
    audio.addEventListener('error', onError)
    audio.addEventListener('loadedmetadata', syncMediaPosition)
    audio.addEventListener('durationchange', syncMediaPosition)
    audio.addEventListener('seeked', syncMediaPosition)

    return () => {
      audio.removeEventListener('loadstart', onWaiting)
      audio.removeEventListener('waiting', onWaiting)
      audio.removeEventListener('canplay', onCanPlay)
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      audio.removeEventListener('loadedmetadata', syncMediaPosition)
      audio.removeEventListener('durationchange', syncMediaPosition)
      audio.removeEventListener('seeked', syncMediaPosition)
    }
  }, [])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
  }, [isPlaying])

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return
    const thumb = currentTrack.image || currentTrack.coverImage
    const cover = currentTrack.coverImage || currentTrack.image
    const artwork = [
      thumb && { src: thumb, sizes: '150x150', type: 'image/jpeg' },
      cover && { src: cover, sizes: '500x500', type: 'image/jpeg' }
    ].filter(Boolean)
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.name || 'Untitled',
      artist: currentTrack.artist || 'Various Artists',
      album: currentTrack.album?.name || 'Single',
      artwork
    })
  }, [currentTrack])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.setActionHandler('play', () => actionsRef.current.togglePlayPause())
      navigator.mediaSession.setActionHandler('pause', () => actionsRef.current.togglePlayPause())
      navigator.mediaSession.setActionHandler('previoustrack', () => actionsRef.current.playPrev())
      navigator.mediaSession.setActionHandler('nexttrack', () => actionsRef.current.playNext())
      navigator.mediaSession.setActionHandler('seekbackward', (d) => actionsRef.current.seek(audioRef.current.currentTime - (d.seekOffset || 10)))
      navigator.mediaSession.setActionHandler('seekforward', (d) => actionsRef.current.seek(audioRef.current.currentTime + (d.seekOffset || 10)))
      navigator.mediaSession.setActionHandler('seekto', (d) => d.seekTime !== undefined && actionsRef.current.seek(d.seekTime))
    } catch {}
  }, [])

  return {
    audioRef,
    stateRef,
    queue,
    setQueue,
    currentIndex,
    currentTrack,
    isPlaying,
    isBuffering,
    shuffle,
    repeat,
    volume,
    sleepTimerMode,
    sleepRemainingSec,
    playAtIndex,
    playQueue,
    togglePlayPause,
    playNext,
    playPrev,
    seek,
    changeVolume,
    toggleShuffle,
    toggleRepeat,
    removeFromQueue,
    clearUpcoming,
    addToQueue,
    playNextInQueue,
    setSleepTimer
  }
}
