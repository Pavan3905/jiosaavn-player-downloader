import { apiUrl, getAudioCandidates } from '../utils/helpers.js'

const HIGHEST_QUALITY = '320kbps'

/** Builds direct + proxied stream candidate URLs in highest-quality order (preserving direct transfer hints). */
export function buildAudioCandidateUrls(track) {
  const urls = []
  for (const candidate of getAudioCandidates(track, HIGHEST_QUALITY)) {
    urls.push(candidate.url, apiUrl(`/api/stream?url=${encodeURIComponent(candidate.url)}`))
  }
  if (!urls.length && typeof track?.resolvedUrl === 'string' && track.resolvedUrl.startsWith('https://')) {
    urls.push(track.resolvedUrl, apiUrl(`/api/stream?url=${encodeURIComponent(track.resolvedUrl)}`))
  }
  return urls
}

/** Creates the shared `<audio>` DOM element configured cleanly for mobile/inline playback. */
export function createAudioElement() {
  const audio = new Audio()
  audio.preload = 'auto'
  audio.playsInline = true
  audio.setAttribute('playsinline', '')
  return audio
}

/** Applies a smooth fade-in ramp when resuming or starting playback. */
export function runPlayFadeIn({ audio, fadeRafRef, stateRef }) {
  cancelAnimationFrame(fadeRafRef.current)
  if (!audio || stateRef.current.sleepTimerMode !== null || typeof requestAnimationFrame === 'undefined') return
  const targetVol = stateRef.current.volume
  const start = performance.now()
  const dur = audio.currentTime < 0.8 ? 320 : 200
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

/** Smoothly ramps audio down and pauses (used when handing off playback to another device). */
export function runFadeOutAndPause({ audio, fadeRafRef, stateRef, setIsPlaying, durationMs = 220 }) {
  cancelAnimationFrame(fadeRafRef.current)
  if (!audio || audio.paused) {
    setIsPlaying(false)
    return
  }
  const startVol = audio.volume
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now()

  const step = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const t = Math.min(1, (now - start) / Math.max(60, durationMs))
    if (t < 1 && !audio.paused) {
      audio.volume = startVol * Math.max(0, 1 - t)
      fadeRafRef.current = requestAnimationFrame(step)
    } else {
      audio.pause()
      audio.volume = stateRef.current.volume
      setIsPlaying(false)
    }
  }
  fadeRafRef.current = requestAnimationFrame(step)
}
