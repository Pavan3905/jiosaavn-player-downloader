import React, { useRef } from 'react'
import {
  FileText,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  MonitorSpeaker,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX
} from 'lucide-react'
import { useLivePlaybackProgress } from '../../state/PlaybackContext.jsx'
import { coverUrl, FALLBACK_COVER, formatDuration, handleImageError } from '../../utils/helpers.js'
import { MarqueeText } from '../MarqueeText.jsx'

export function PlayerBar({
  currentTrack,
  isPlaying,
  isBuffering,
  shuffle,
  repeat,
  volume,
  queueCount,
  isLiked = false,
  onTogglePlayPause,
  onPlayPrev,
  onPlayNext,
  onToggleShuffle,
  onToggleRepeat,
  onSeek,
  onVolumeChange,
  onToggleLike,
  onOpenNowPlaying,
  onOpenLyrics,
  onOpenQueue,
  onOpenDevices,
  onGoToArtist,
  onPreloadNowPlaying
}) {
  const { currentTime, duration } = useLivePlaybackProgress(Boolean(currentTrack))
  const barRef = useRef(null)
  const draggingRef = useRef(false)
  const touchRef = useRef({ x: 0, y: 0, t: 0, skip: false })

  if (!currentTrack) return null

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0
  const artwork = coverUrl(currentTrack.image || FALLBACK_COVER, 150) || FALLBACK_COVER
  const volPct = Math.round(Math.max(0, Math.min(1, volume)) * 100)

  const calcPct = (clientX) => {
    if (!duration || !barRef.current) return 0
    const rect = barRef.current.getBoundingClientRect()
    return rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0
  }

  const onSeekPointerDown = (e) => {
    if (!duration) return
    draggingRef.current = true
    onSeek?.(calcPct(e.clientX) * duration)
    e.currentTarget.setPointerCapture?.(e.pointerId)
  }

  const onSeekPointerMove = (e) => {
    if (!draggingRef.current || !duration) return
    onSeek?.(calcPct(e.clientX) * duration)
  }

  const onSeekPointerUp = (e) => {
    if (!draggingRef.current) return
    draggingRef.current = false
    try { e.currentTarget.releasePointerCapture?.(e.pointerId) } catch {}
  }

  const onTouchStart = (e) => {
    const t = e.touches[0]
    touchRef.current = {
      x: t.clientX,
      y: t.clientY,
      t: Date.now(),
      skip: Boolean(e.target.closest('.mini-player-actions, .player-bar-right, input, [role="slider"]'))
    }
  }

  const onTouchEnd = (e) => {
    if (touchRef.current.skip) return
    const t = e.changedTouches[0]
    const dy = t.clientY - touchRef.current.y
    const dx = t.clientX - touchRef.current.x
    const dt = Date.now() - touchRef.current.t
    if (dy < -36 && Math.abs(dy) > Math.abs(dx) && dt < 700) {
      onOpenNowPlaying?.()
    } else if (Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 500) {
      if (dx < 0) onPlayNext?.()
      else onPlayPrev?.()
    }
  }

  const handleArtistClick = () => {
    if (window.matchMedia('(max-width: 960px)').matches) {
      onOpenNowPlaying?.()
      return
    }
    const firstArtist = (currentTrack.artist || '').split(',')[0].trim()
    if (firstArtist && onGoToArtist) onGoToArtist(firstArtist)
    else onOpenNowPlaying?.()
  }

  return (
    <footer
      className="player-bar"
      onPointerEnter={onPreloadNowPlaying}
      onTouchStart={(e) => {
        onPreloadNowPlaying?.()
        onTouchStart(e)
      }}
      onTouchEnd={onTouchEnd}
    >
      <div className="mini-progress-edge" aria-hidden="true">
        <div className="mini-progress-fill" style={{ width: `${pct}%` }} />
      </div>

      {/* Left: Track artwork, meta & Like */}
      <div className="player-bar-left">
        <button
          type="button"
          className="player-cover-btn"
          onClick={onOpenNowPlaying}
          aria-label={`Open Now Playing: ${currentTrack.name}`}
        >
          <img
            className="player-cover-img"
            src={artwork}
            alt=""
            width="46"
            height="46"
            decoding="async"
            onError={handleImageError}
          />
          <span className="player-cover-expand" aria-hidden="true">
            <Maximize2 size={14} />
          </span>
        </button>

        <div className="player-track-meta">
          <button
            type="button"
            className="player-track-title"
            onClick={onOpenNowPlaying}
            title={currentTrack.name}
          >
            <MarqueeText text={currentTrack.name} className="player-bar-marquee" />
          </button>

          <button
            type="button"
            className="player-track-artist"
            onClick={handleArtistClick}
            title={currentTrack.artist}
          >
            <span className="player-artist-btn">{currentTrack.artist}</span>
          </button>
        </div>

        {onToggleLike && (
          <button
            type="button"
            className={`player-icon-btn hide-on-mobile-player ${isLiked ? 'is-liked' : ''}`}
            onClick={() => onToggleLike(currentTrack)}
            aria-label={isLiked ? `Unlike ${currentTrack.name}` : `Like ${currentTrack.name}`}
            aria-pressed={isLiked}
            title={isLiked ? 'Unlike (L)' : 'Like (L)'}
          >
            <Heart size={16} fill={isLiked ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      {/* Center: Transport + Precision Seek Bar */}
      <div className="player-bar-center">
        <div className="player-transport">
          <button
            type="button"
            className={`player-icon-btn ${shuffle ? 'is-active' : ''}`}
            onClick={onToggleShuffle}
            aria-label="Shuffle"
            aria-pressed={shuffle}
            title="Shuffle (S)"
          >
            <Shuffle size={15} />
          </button>

          <button
            type="button"
            className="player-icon-btn"
            onClick={onPlayPrev}
            aria-label="Previous track"
            title="Previous (Shift + ←)"
          >
            <SkipBack size={17} fill="currentColor" />
          </button>

          <button
            type="button"
            className={`player-play-btn ${isPlaying ? 'is-playing' : ''}`}
            onClick={onTogglePlayPause}
            aria-label={isBuffering ? 'Buffering' : isPlaying ? 'Pause' : 'Play'}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isBuffering ? (
              <Loader2 size={17} className="spin" />
            ) : isPlaying ? (
              <Pause size={17} fill="currentColor" />
            ) : (
              <Play size={17} fill="currentColor" />
            )}
          </button>

          <button
            type="button"
            className="player-icon-btn"
            onClick={onPlayNext}
            aria-label="Next track"
            title="Next (Shift + →)"
          >
            <SkipForward size={17} fill="currentColor" />
          </button>

          <button
            type="button"
            className={`player-icon-btn ${repeat !== 'none' ? 'is-active' : ''}`}
            onClick={onToggleRepeat}
            aria-label={`Repeat: ${repeat}`}
            aria-pressed={repeat !== 'none'}
            title={`Repeat: ${repeat} (R)`}
          >
            {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>

        <div className="player-seek-row">
          <span className="player-time">{formatDuration(currentTime)}</span>
          <div
            ref={barRef}
            className="player-seek-track"
            role="slider"
            tabIndex={0}
            aria-label="Playback position"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration || 0)}
            aria-valuenow={Math.round(currentTime)}
            aria-valuetext={`${formatDuration(currentTime)} of ${formatDuration(duration)}`}
            onPointerDown={onSeekPointerDown}
            onPointerMove={onSeekPointerMove}
            onPointerUp={onSeekPointerUp}
            onPointerCancel={onSeekPointerUp}
            onKeyDown={(e) => {
              if (!duration) return
              if (e.key === 'ArrowRight') {
                e.preventDefault()
                onSeek?.(Math.min(duration, currentTime + 5))
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault()
                onSeek?.(Math.max(0, currentTime - 5))
              }
            }}
          >
            <div className="player-seek-rail">
              <div className="player-seek-fill" style={{ width: `${pct}%` }} />
            </div>
            <div className="player-seek-thumb" style={{ left: `${pct}%` }} />
          </div>
          <span className="player-time">{formatDuration(duration)}</span>
        </div>
      </div>

      {/* Right: Desktop Utilities + Mobile Mini Actions */}
      <div className="player-bar-right">
        <button
          type="button"
          className="player-icon-btn hide-on-mobile-player"
          onClick={onOpenLyrics}
          aria-label="Open lyrics in Now Playing"
          title="Lyrics (Y)"
        >
          <FileText size={16} />
        </button>

        <button
          type="button"
          className="player-icon-btn hide-on-mobile-player"
          onClick={onOpenQueue}
          aria-label={`Open queue (${queueCount} tracks)`}
          title="Queue (Q)"
        >
          <ListMusic size={16} />
          {queueCount > 0 && <span className="player-queue-count">{queueCount > 99 ? '99+' : queueCount}</span>}
        </button>

        {onOpenDevices && (
          <button
            type="button"
            className="player-icon-btn hide-on-mobile-player"
            onClick={onOpenDevices}
            aria-label="Devices"
            title="Devices"
          >
            <MonitorSpeaker size={16} />
          </button>
        )}

        <div className="player-vol-wrap hide-on-mobile-player">
          <button
            type="button"
            className="player-icon-btn"
            onClick={() => onVolumeChange?.(volume > 0 ? 0 : 0.8)}
            aria-label={volume === 0 ? 'Unmute' : 'Mute'}
            title="Mute (M)"
          >
            {volume === 0 ? <VolumeX size={16} /> : volume < 0.45 ? <Volume1 size={16} /> : <Volume2 size={16} />}
          </button>

          <div className="player-vol-slider-box">
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              value={volume}
              onChange={(e) => onVolumeChange?.(parseFloat(e.target.value))}
              className="player-vol-range"
              style={{ '--vol-pct': `${volPct}%` }}
              aria-label="Volume"
            />
          </div>
        </div>

        <button
          type="button"
          className="player-icon-btn hide-on-mobile-player"
          onClick={onOpenNowPlaying}
          aria-label="Expand Now Playing"
          title="Expand Now Playing (F)"
        >
          <Maximize2 size={15} />
        </button>

        <div className="mini-player-actions">
          <button
            type="button"
            className={`player-icon-btn ${isLiked ? 'is-liked' : ''}`}
            onClick={() => onToggleLike?.(currentTrack)}
            aria-label={isLiked ? 'Unlike' : 'Like'}
            aria-pressed={isLiked}
          >
            <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
          </button>

          <button
            type="button"
            className="player-icon-btn is-mini-play"
            onClick={onTogglePlayPause}
            aria-label={isBuffering ? 'Buffering' : isPlaying ? 'Pause' : 'Play'}
          >
            {isBuffering ? (
              <Loader2 size={18} className="spin" />
            ) : isPlaying ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" />
            )}
          </button>

          <button
            type="button"
            className="player-icon-btn"
            onClick={onPlayNext}
            aria-label="Next track"
          >
            <SkipForward size={18} fill="currentColor" />
          </button>
        </div>
      </div>
    </footer>
  )
}
