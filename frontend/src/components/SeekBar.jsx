import React, { useMemo, useRef, useState } from 'react'
import { formatDuration } from '../utils/helpers.js'

const WAVE_PERIOD = 24
const WAVE_AMPLITUDE = 3.2
const WAVE_SVG_WIDTH = 960

function buildWavePath(width, amplitude) {
  if (width <= 0) return 'M 0 6'
  let d = 'M 0 6'
  const step = 4
  for (let x = step; x <= width + WAVE_PERIOD; x += step) {
    const y = 6 + Math.sin((x / WAVE_PERIOD) * Math.PI * 2) * amplitude
    d += ` L ${x} ${y.toFixed(2)}`
  }
  return d
}

export function SeekBar({ currentTime, duration, isPlaying = false, onSeek, className = '' }) {
  const barRef = useRef(null)
  const draggingRef = useRef(false)
  const [isDragging, setIsDragging] = useState(false)
  const [hover, setHover] = useState(null)

  const calcPct = (clientX) => {
    if (!duration || !barRef.current) return 0
    const rect = barRef.current.getBoundingClientRect()
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }

  const handlePointerDown = (e) => {
    if (!duration) return
    draggingRef.current = true
    setIsDragging(true)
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
    setIsDragging(false)
    setHover(null)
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
  const wavePath = useMemo(() => buildWavePath(WAVE_SVG_WIDTH, WAVE_AMPLITUDE), [])

  return (
    <div className={`seek-row ${className}`}>
      <span className="time-code">{formatDuration(currentTime)}</span>
      <div
        ref={barRef}
        className={`seek-track ${isPlaying ? 'is-playing' : ''} ${isDragging ? 'is-dragging' : ''}`}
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
        <div className="seek-rail" />
        <div className="seek-wave-clip" style={{ width: `${pct}%` }}>
          {isPlaying ? (
            <svg
              className="seek-wave-svg"
              width={WAVE_SVG_WIDTH}
              height={12}
              viewBox={`0 0 ${WAVE_SVG_WIDTH} 12`}
              aria-hidden="true"
            >
              <path d={wavePath} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
            </svg>
          ) : (
            <div className="seek-flat-fill" />
          )}
        </div>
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
