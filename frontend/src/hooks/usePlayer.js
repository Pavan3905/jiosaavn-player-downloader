import { useCallback, useEffect, useRef, useState } from 'react'
import { apiUrl, getAudioCandidates, normalizeTrack } from '../utils/helpers.js'
import { resolveTrackDetails } from '../utils/audioTagger.js'

const QUALITY_KEY = 'saavn_stream_quality_v1'
export const QUALITIES = ['320kbps', '160kbps', '96kbps']

const readQuality = () => {
  try {
    const val = localStorage.getItem(QUALITY_KEY)
    return QUALITIES.includes(val) ? val : '320kbps'
  } catch {
    return '320kbps'
  }
}

export function usePlayer({ showToast }) {
  const audioRef = useRef(null)
  if (!audioRef.current) {
    const audio = new Audio()
    audio.preload = 'auto'
    audioRef.current = audio
  }

  const playPromiseRef = useRef(null)
  const fallbackRef = useRef({ urls: [], index: 0 })

  const [queue, setQueue] = useState([])
  const [currentIndex, setCurrentIndex] = useState(-1)
  const [currentTrack, setCurrentTrack] = useState(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState('none')
  const [volume, setVolume] = useState(0.8)
  const [quality, setQuality] = useState(readQuality)

  const stateRef = useRef({ queue, currentIndex, currentTrack, repeat, shuffle, volume, quality })
  useEffect(() => {
    stateRef.current = { queue, currentIndex, currentTrack, repeat, shuffle, volume, quality }
  }, [queue, currentIndex, currentTrack, repeat, shuffle, volume, quality])

  const buildUrls = useCallback((track, q) => {
    const urls = []
    for (const c of getAudioCandidates(track, q)) {
      urls.push(c.url, apiUrl(`/api/stream?url=${encodeURIComponent(c.url)}`))
    }
    return urls
  }, [])

  const startSource = useCallback(async (url, resumeTime = 0) => {
    const audio = audioRef.current
    if (playPromiseRef.current) {
      try { await playPromiseRef.current } catch {}
    }
    setIsBuffering(true)
    audio.src = url
    if (resumeTime > 0) {
      audio.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(audio.duration) && resumeTime < audio.duration) {
          audio.currentTime = resumeTime
        }
      }, { once: true })
    }
    playPromiseRef.current = audio.play()
    try {
      await playPromiseRef.current
      setIsPlaying(true)
      setIsBuffering(false)
    } catch (err) {
      if (err.name !== 'AbortError') {
        setIsPlaying(false)
        setIsBuffering(false)
      }
    }
  }, [])

  const playAtIndex = useCallback(async (idx, customQueue = null) => {
    const list = customQueue || stateRef.current.queue
    if (idx < 0 || idx >= list.length) return
    const track = list[idx]

    stateRef.current.queue = list
    stateRef.current.currentIndex = idx
    stateRef.current.currentTrack = track
    setCurrentIndex(idx)
    setCurrentTrack(track)

    let urls = buildUrls(track, stateRef.current.quality)
    if (!urls.length) {
      setIsBuffering(true)
      try {
        await resolveTrackDetails(track)
        urls = buildUrls(track, stateRef.current.quality)
      } catch (err) {
        setIsBuffering(false)
        showToast(err.message || 'Could not resolve audio stream', true)
        return
      }
    }

    if (!urls.length) {
      setIsBuffering(false)
      showToast('Audio stream unavailable', true)
      return
    }

    fallbackRef.current = { urls, index: 0 }
    await startSource(urls[0], 0)

    const next = list[idx + 1]
    if (next && !next.detailsLoaded) resolveTrackDetails(next).catch(() => {})
  }, [buildUrls, showToast, startSource])

  const playQueue = useCallback((tracks, startIndex = 0) => {
    setQueue(tracks)
    playAtIndex(startIndex, tracks)
  }, [playAtIndex])

  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current
    if (!audio.src) {
      if (stateRef.current.queue.length > 0) playAtIndex(0)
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

    let nextIdx = shuf && q.length > 1 ? Math.floor(Math.random() * q.length) : cIdx + 1
    if (shuf && q.length > 1 && nextIdx === cIdx) nextIdx = (nextIdx + 1) % q.length

    if (nextIdx >= q.length) {
      if (rep === 'all') {
        playAtIndex(0)
        return
      }
      const curr = q[cIdx]
      if (curr?.id) {
        showToast('Radio: Finding similar songs...')
        try {
          const res = await fetch(apiUrl(`/api/songs/${encodeURIComponent(curr.id)}/suggestions?limit=10`))
          if (res.ok) {
            const json = await res.json()
            const suggestions = (json.data || []).map(normalizeTrack).filter(Boolean)
            if (suggestions.length > 0) {
              const updated = [...q, ...suggestions]
              setQueue(updated)
              playAtIndex(q.length, updated)
              return
            }
          }
        } catch {}
      }
      setIsPlaying(false)
      return
    }
    playAtIndex(nextIdx)
  }, [playAtIndex, showToast])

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

  const changeQuality = useCallback(async (newQuality) => {
    setQuality(newQuality)
    try { localStorage.setItem(QUALITY_KEY, newQuality) } catch {}
    showToast(`Quality: ${newQuality}`)

    const track = stateRef.current.currentTrack
    const audio = audioRef.current
    if (!track || !audio.src) return

    const urls = buildUrls(track, newQuality)
    if (!urls.length) return

    const wasPlaying = !audio.paused
    const resumeTime = audio.currentTime || 0
    fallbackRef.current = { urls, index: 0 }

    if (wasPlaying) await startSource(urls[0], resumeTime)
    else {
      audio.src = urls[0]
      audio.currentTime = resumeTime
    }
  }, [buildUrls, showToast, startSource])

  const cycleQuality = useCallback(() => {
    const idx = QUALITIES.indexOf(stateRef.current.quality)
    changeQuality(QUALITIES[(idx + 1) % QUALITIES.length])
  }, [changeQuality])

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
    setQueue((prev) => [...prev, track])
    showToast(`Added “${track.name}” to queue`)
  }, [playQueue, showToast])

  const actionsRef = useRef({ playNext, playPrev, togglePlayPause, seek, showToast, startSource })
  useEffect(() => {
    actionsRef.current = { playNext, playPrev, togglePlayPause, seek, showToast, startSource }
  }, [playNext, playPrev, togglePlayPause, seek, showToast, startSource])

  useEffect(() => {
    const audio = audioRef.current
    audio.volume = stateRef.current.volume

    const onWaiting = () => setIsBuffering(true)
    const onCanPlay = () => setIsBuffering(false)
    const onPlaying = () => { setIsPlaying(true); setIsBuffering(false) }
    const onPause = () => setIsPlaying(false)
    const onEnded = () => {
      setIsBuffering(false)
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
      if (fb.index + 1 < fb.urls.length) {
        fb.index += 1
        actionsRef.current.startSource(fb.urls[fb.index], audio.currentTime || 0)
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

    return () => {
      audio.removeEventListener('loadstart', onWaiting)
      audio.removeEventListener('waiting', onWaiting)
      audio.removeEventListener('canplay', onCanPlay)
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
    }
  }, [])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
  }, [isPlaying])

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.name || 'Untitled',
      artist: currentTrack.artist || 'Various Artists',
      album: currentTrack.album?.name || 'Single',
      artwork: [
        { src: currentTrack.image || '', sizes: '150x150', type: 'image/jpeg' },
        { src: currentTrack.coverImage || currentTrack.image || '', sizes: '500x500', type: 'image/jpeg' }
      ]
    })
  }, [currentTrack])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    try {
      navigator.mediaSession.setActionHandler('play', () => actionsRef.current.togglePlayPause())
      navigator.mediaSession.setActionHandler('pause', () => actionsRef.current.togglePlayPause())
      navigator.mediaSession.setActionHandler('previoustrack', () => actionsRef.current.playPrev())
      navigator.mediaSession.setActionHandler('nexttrack', () => actionsRef.current.playNext())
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
    quality,
    playAtIndex,
    playQueue,
    togglePlayPause,
    playNext,
    playPrev,
    seek,
    changeVolume,
    changeQuality,
    cycleQuality,
    toggleShuffle,
    toggleRepeat,
    removeFromQueue,
    clearUpcoming,
    addToQueue
  }
}
