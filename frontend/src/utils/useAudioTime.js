import { useEffect, useState } from 'react'

export function useAudioTime(audioRef, active = true) {
  const [timeState, setTimeState] = useState({ currentTime: 0, duration: 0 })

  useEffect(() => {
    if (!active) return
    const audio = audioRef?.current
    if (!audio) return

    const sync = () => {
      setTimeState({
        currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : 0,
        duration: Number.isFinite(audio.duration) ? audio.duration : 0
      })
    }

    const onVisible = () => {
      if (!document.hidden) sync()
    }

    sync()
    audio.addEventListener('timeupdate', sync)
    audio.addEventListener('durationchange', sync)
    audio.addEventListener('loadedmetadata', sync)
    audio.addEventListener('seeked', sync)
    audio.addEventListener('emptied', sync)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      audio.removeEventListener('timeupdate', sync)
      audio.removeEventListener('durationchange', sync)
      audio.removeEventListener('loadedmetadata', sync)
      audio.removeEventListener('seeked', sync)
      audio.removeEventListener('emptied', sync)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [audioRef, active])

  return timeState
}
