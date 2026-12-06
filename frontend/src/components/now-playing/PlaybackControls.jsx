import React from 'react'
import { Play, Pause, SkipBack, SkipForward, Shuffle, Repeat, Repeat1, Loader2 } from 'lucide-react'

export function PlaybackControls({
  isPlaying = false,
  isBuffering = false,
  shuffle = false,
  repeat = 'none',
  onTogglePlayPause,
  onPlayPrev,
  onPlayNext,
  onToggleShuffle,
  onToggleRepeat
}) {
  const repeatLabel =
    repeat === 'one'
      ? 'Repeat one active. Click to turn off repeat'
      : repeat === 'all'
        ? 'Repeat all active. Click to repeat one'
        : 'Repeat off. Click to repeat all'

  return (
    <div className="np-transport" role="group" aria-label="Playback controls">
      <button
        type="button"
        className={`np-ctrl-btn np-ctrl-secondary ${shuffle ? 'is-active' : ''}`}
        onClick={onToggleShuffle}
        aria-label={shuffle ? 'Disable shuffle' : 'Enable shuffle'}
        aria-pressed={shuffle}
        title="Shuffle (S)"
      >
        <Shuffle size={18} />
        <span className="np-active-dot" aria-hidden="true" />
      </button>

      <button
        type="button"
        className="np-ctrl-btn np-ctrl-skip"
        onClick={onPlayPrev}
        aria-label="Previous track"
        title="Previous"
      >
        <SkipBack size={22} fill="currentColor" />
      </button>

      <button
        type="button"
        className={`np-play-btn ${isPlaying ? 'is-playing' : ''}`}
        onClick={onTogglePlayPause}
        aria-label={isBuffering && !isPlaying ? 'Buffering audio' : isPlaying ? 'Pause' : 'Play'}
        title="Play / Pause (Space)"
      >
        {isBuffering ? (
          <Loader2 size={26} className="spin" />
        ) : isPlaying ? (
          <Pause size={26} fill="currentColor" />
        ) : (
          <Play size={26} fill="currentColor" />
        )}
      </button>

      <button
        type="button"
        className="np-ctrl-btn np-ctrl-skip"
        onClick={onPlayNext}
        aria-label="Next track"
        title="Next"
      >
        <SkipForward size={22} fill="currentColor" />
      </button>

      <button
        type="button"
        className={`np-ctrl-btn np-ctrl-secondary ${repeat !== 'none' ? 'is-active' : ''}`}
        onClick={onToggleRepeat}
        aria-label={repeatLabel}
        aria-pressed={repeat !== 'none'}
        title={repeat === 'one' ? 'Repeat one (R)' : repeat === 'all' ? 'Repeat all (R)' : 'Repeat off (R)'}
      >
        {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
        <span className="np-active-dot" aria-hidden="true" />
      </button>
    </div>
  )
}
