import React, { useRef, useState } from 'react'
import { formatDuration } from '../utils/helpers.js'

export function SeekBar({ currentTime, duration, onSeek, className = '' }) {
  const barRef = useRef(null)
  const draggingRef = useRef(false)
  const [hover, setHover] = useState(null)

  const calcPct = (clientX) => {
    if (!duration || !barRef.current) return 0
    const rect = barRef.current.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }

  const handlePointerDown = (e) => {
    if (!duration) return
    draggingRef.current = true
    onSeek(calcPct(e.clientX) * duration)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e) => {
    if (!duration || !barRef.current) return
    const rect = barRef.current.getBoundingClientRect()
    const pct = calcPct(e.clientX)
    setHover({
      time: pct * duration,
      x: Math.max(0, Math.min(rect.width, e.clientX - rect.left))
    })
    if (draggingRef.current) onSeek(pct * duration)
  }

  const handlePointerUp = (e) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch {}
  }

  const handleKeyDown = (e) => {
    if (!duration) return
    if (e.key === 'ArrowRight') { e.preventDefault(); onSeek(Math.min(duration, currentTime + 5)) }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); onSeek(Math.max(0, currentTime - 5)) }
    else if (e.key === 'Home') { e.preventDefault(); onSeek(0) }
    else if (e.key === 'End') { e.preventDefault(); onSeek(duration) }
  }

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  return (
    <div className={`seek-row ${className}`}>
      <span className="time-code">{formatDuration(currentTime)}</span>
      <div
        ref={barRef}
        className="seek-track"
        role="slider"
        tabIndex={0}
        aria-label="Seek track position"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(currentTime)}
        aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => !draggingRef.current && setHover(null)}
        onKeyDown={handleKeyDown}
      >
        <div className="seek-fill" style={{ width: `${pct}%` }} />
        <div className="seek-thumb" style={{ left: `${pct}%` }} />
        {hover && (
          <div className="seek-tooltip" style={{ left: `${hover.x}px` }}>
            {formatDuration(hover.time)}
          </div>
        )}
      </div>
      <span className="time-code">{formatDuration(duration)}</span>
    </div>
  )
}
