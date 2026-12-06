import { useEffect, useState } from 'react'

function getBufferedEnd(audio, currentTime) {
  const ranges = audio?.buffered
  if (!ranges || ranges.length === 0) return 0
  let maxEnd = 0
  for (let i = 0; i < ranges.length; i++) {
    const start = ranges.start(i)
    const end = ranges.end(i)
    if (currentTime >= start - 0.5 && currentTime <= end + 0.5) {
      return end
    }
    if (end > maxEnd) maxEnd = end
  }
  return maxEnd
}

export function useAudioTime(audioRef, active = true) {
  const [timeState, setTimeState] = useState({ currentTime: 0, duration: 0, bufferedEnd: 0 })

  useEffect(() => {
    if (!active) return
    const audio = audioRef?.current
    if (!audio) return

    const sync = () => {
      const currentTime = Number.isFinite(audio.currentTime) ? audio.currentTime : 0
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0
      const bufferedEnd = getBufferedEnd(audio, currentTime)
      setTimeState((prev) => {
        if (
          Math.abs(prev.currentTime - currentTime) < 0.04 &&
          prev.duration === duration &&
          Math.abs(prev.bufferedEnd - bufferedEnd) < 0.25
        ) {
          return prev
        }
        return { currentTime, duration, bufferedEnd }
      })
    }

    const onVisible = () => {
      if (!document.hidden) sync()
    }

    sync()
    audio.addEventListener('timeupdate', sync)
    audio.addEventListener('progress', sync)
    audio.addEventListener('durationchange', sync)
    audio.addEventListener('loadedmetadata', sync)
    audio.addEventListener('seeked', sync)
    audio.addEventListener('emptied', sync)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      audio.removeEventListener('timeupdate', sync)
      audio.removeEventListener('progress', sync)
      audio.removeEventListener('durationchange', sync)
      audio.removeEventListener('loadedmetadata', sync)
      audio.removeEventListener('seeked', sync)
      audio.removeEventListener('emptied', sync)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [audioRef, active])

  return timeState
}
