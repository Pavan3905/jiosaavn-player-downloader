import React from 'react'
import { Volume2, Volume1, VolumeX } from 'lucide-react'

export function VolumeControl({ volume = 0.8, onVolumeChange }) {
  const muted = volume <= 0.001
  const pct = Math.round(Math.max(0, Math.min(1, volume)) * 100)

  const handleMuteToggle = () => {
    onVolumeChange?.(muted ? 0.8 : 0)
  }

  return (
    <div className="np-volume-control">
      <button
        type="button"
        className="np-icon-btn np-volume-btn"
        onClick={handleMuteToggle}
        aria-label={muted ? 'Unmute audio' : 'Mute audio'}
        aria-pressed={muted}
        title={muted ? 'Unmute (M)' : 'Mute (M)'}
      >
        {muted ? <VolumeX size={18} /> : volume < 0.45 ? <Volume1 size={18} /> : <Volume2 size={18} />}
      </button>

      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={volume}
        onChange={(e) => onVolumeChange?.(parseFloat(e.target.value))}
        className="np-volume-slider"
        style={{ '--vol-pct': `${pct}%` }}
        aria-label="Volume"
        aria-valuetext={`${pct}%`}
      />
    </div>
  )
}
