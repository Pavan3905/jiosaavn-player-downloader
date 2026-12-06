import React, { useMemo, useRef, useState } from 'react'
import { formatDuration } from '../../utils/helpers.js'
import { useAudioTime } from '../../utils/useAudioTime.js'

export function ProgressBar({ audioRef, active = true, onSeek, currentTimeOverride, durationOverride }) {
  const audioTime = useAudioTime(audioRef, active)
  const currentTime = Number.isFinite(currentTimeOverride) ? currentTimeOverride : audioTime.currentTime
  const duration = Number.isFinite(durationOverride) ? durationOverride : audioTime.duration
  const bufferedEnd = Number.isFinite(durationOverride) ? duration : audioTime.bufferedEnd
  const barRef = useRef(null)
  const draggingRef = useRef(false)
  const [dragTime, setDragTime] = useState(null)
  const [hover, setHover] = useState(null)
  const [showRemaining, setShowRemaining] = useState(false)

  const disabled = !duration || !Number.isFinite(duration) || duration <= 0
  const displayTime = dragTime !== null ? dragTime : currentTime

  const calcPct = (clientX) => {
    if (disabled || !barRef.current) return 0
    const rect = barRef.current.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }

  const handlePointerDown = (e) => {
    if (disabled) return
    draggingRef.current = true
    const pct = calcPct(e.clientX)
    const nextTime = pct * duration
    setDragTime(nextTime)
    const rect = barRef.current?.getBoundingClientRect()
    if (rect) {
      setHover({ time: nextTime, x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)) })
    }
    onSeek?.(nextTime)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const handlePointerMove = (e) => {
    if (disabled || !barRef.current) return
    const rect = barRef.current.getBoundingClientRect()
    const pct = calcPct(e.clientX)
    const nextTime = pct * duration
    setHover({
      time: nextTime,
      x: Math.max(0, Math.min(rect.width, e.clientX - rect.left))
    })
    if (draggingRef.current) {
      setDragTime(nextTime)
      onSeek?.(nextTime)
    }
  }

  const handlePointerUp = (e) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    setDragTime(null)
    setHover(null)
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId)
    } catch {}
  }

  const handleKeyDown = (e) => {
    if (disabled) return
    const step = e.shiftKey ? 15 : 5
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      onSeek?.(Math.min(duration, currentTime + step))
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      onSeek?.(Math.max(0, currentTime - step))
    } else if (e.key === 'Home') {
      e.preventDefault()
      onSeek?.(0)
    } else if (e.key === 'End') {
      e.preventDefault()
      onSeek?.(duration)
    }
  }

  const playedPct = disabled ? 0 : Math.max(0, Math.min(100, (displayTime / duration) * 100))
  const bufferedPct = disabled
    ? 0
    : Math.max(playedPct, Math.min(100, (bufferedEnd / duration) * 100))

  const endLabel = useMemo(() => {
    if (disabled) return '0:00'
    if (showRemaining) {
      const rem = Math.max(0, Math.round(duration - displayTime))
      return `-${formatDuration(rem)}`
    }
    return formatDuration(duration)
  }, [disabled, showRemaining, duration, displayTime])

  return (
    <div className={`np-progress ${disabled ? 'is-disabled' : ''} ${dragTime !== null ? 'is-dragging' : ''}`}>
      <div
        ref={barRef}
        className="np-progress-hit"
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="Seek track position"
        aria-disabled={disabled}
        aria-valuemin={0}
        aria-valuemax={disabled ? 0 : Math.round(duration)}
        aria-valuenow={disabled ? 0 : Math.round(displayTime)}
        aria-valuetext={`${formatDuration(displayTime)} of ${formatDuration(duration)}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => !draggingRef.current && setHover(null)}
        onKeyDown={handleKeyDown}
      >
        <div className="np-progress-rail">
          <div className="np-progress-buffered" style={{ width: `${bufferedPct}%` }} />
          <div className="np-progress-fill" style={{ width: `${playedPct}%` }} />
        </div>
        <div className="np-progress-thumb" style={{ left: `${playedPct}%` }} />
        {hover && !disabled && (
          <div className="np-progress-tooltip" style={{ left: `${hover.x}px` }}>
            {formatDuration(hover.time)}
          </div>
        )}
      </div>

      <div className="np-progress-times">
        <span className="np-time-value">{formatDuration(displayTime)}</span>
        <button
          type="button"
          className="np-time-btn"
          onClick={() => !disabled && setShowRemaining((v) => !v)}
          aria-label={showRemaining ? 'Show total duration' : 'Show remaining time'}
          title={showRemaining ? 'Click for total duration' : 'Click for remaining time'}
          disabled={disabled}
        >
          {endLabel}
        </button>
      </div>
    </div>
  )
}
