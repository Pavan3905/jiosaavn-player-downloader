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

    sync()
    audio.addEventListener('timeupdate', sync)
    audio.addEventListener('durationchange', sync)
    audio.addEventListener('loadedmetadata', sync)
    audio.addEventListener('seeked', sync)
    audio.addEventListener('emptied', sync)

    return () => {
      audio.removeEventListener('timeupdate', sync)
      audio.removeEventListener('durationchange', sync)
      audio.removeEventListener('loadedmetadata', sync)
      audio.removeEventListener('seeked', sync)
      audio.removeEventListener('emptied', sync)
    }
  }, [audioRef, active])

  return timeState
}
