import React, { useRef } from 'react'
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Download,
  Maximize2,
  Loader2,
  ListMusic,
  FileText,
  Check,
  Heart,
  Music2
} from 'lucide-react'
import { SeekBar } from './SeekBar.jsx'
import { useAudioTime } from '../utils/useAudioTime.js'
import { FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export function Player({
  audioRef,
  currentTrack,
  isPlaying,
  isBuffering,
  shuffle,
  repeat,
  volume,
  queueCount,
  onTogglePlayPause,
  onPlayPrev,
  onPlayNext,
  onToggleShuffle,
  onToggleRepeat,
  onSeek,
  onVolumeChange,
  onDownload,
  onOpenFullScreen,
  onOpenLyrics,
  onToggleQueue,
  onGoToAlbum,
  isDownloading,
  isDownloaded = false,
  isLiked = false,
  onToggleLike,
  isQueueOpen = false,
  onPlayIdle
}) {
  const hasTrack = Boolean(currentTrack)
  const { currentTime, duration } = useAudioTime(audioRef, hasTrack)
  const touchRef = useRef({ x: 0, y: 0, t: 0, skip: false })
  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  const onTouchStart = (e) => {
    if (!hasTrack) return
    const t = e.touches[0]
    touchRef.current = {
      x: t.clientX,
      y: t.clientY,
      t: Date.now(),
      skip: Boolean(e.target.closest('button, input, .seek-track'))
    }
  }

  const onTouchEnd = (e) => {
    if (!hasTrack || touchRef.current.skip) return
    const t = e.changedTouches[0]
    const dy = t.clientY - touchRef.current.y
    const dx = t.clientX - touchRef.current.x
    if (dy < -30 && Math.abs(dy) > Math.abs(dx) && Date.now() - touchRef.current.t < 800) {
      onOpenFullScreen?.()
    }
  }

  const artwork = currentTrack?.image || FALLBACK_COVER
  const handleMainPlay = () => {
    if (!hasTrack) onPlayIdle?.()
    else onTogglePlayPause()
  }

  return (
    <footer className={`player-dock ${hasTrack ? '' : 'is-idle'}`} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      {hasTrack && <div className="player-ambient" style={{ backgroundImage: `url(${artwork})` }} aria-hidden="true" />}
      <div className="mini-progress-track" aria-hidden="true">
        <div className="mini-progress-fill" style={{ width: `${pct}%` }} />
      </div>

      <div className="player-left">
        <div
          className="player-track"
          onClick={hasTrack ? onOpenFullScreen : handleMainPlay}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === 'Enter' && (hasTrack ? onOpenFullScreen?.() : handleMainPlay())}
        >
          {hasTrack ? (
            <img className="player-cover" src={artwork} alt={currentTrack.name} onError={handleImageError} />
          ) : (
            <div className="player-cover idle" aria-hidden="true">
              <Music2 size={18} />
            </div>
          )}
          <div className="player-meta">
            <div className="player-title">{hasTrack ? currentTrack.name : 'Ready to listen'}</div>
            {hasTrack ? (
              <button
                type="button"
                className="player-artist"
                onClick={(e) => {
                  e.stopPropagation()
                  if (currentTrack.album?.id) onGoToAlbum?.(currentTrack.album)
                  else onOpenFullScreen?.()
                }}
              >
                {currentTrack.artist}
              </button>
            ) : (
              <div className="player-artist">Pick any track or press Play</div>
            )}
          </div>
        </div>
        {hasTrack && onToggleLike && (
          <button
            type="button"
            className={`ctrl-btn heart-btn player-like-btn ${isLiked ? 'is-liked' : ''}`}
            onClick={() => onToggleLike(currentTrack)}
            title={isLiked ? 'Unlike' : 'Like song'}
            aria-label={isLiked ? `Unlike ${currentTrack.name}` : `Like ${currentTrack.name}`}
          >
            <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button type="button" className={`ctrl-btn ${shuffle ? 'active' : ''}`} onClick={onToggleShuffle} title="Shuffle (S)" aria-label="Toggle shuffle">
            <Shuffle size={15} />
          </button>
          <button type="button" className="ctrl-btn" onClick={onPlayPrev} disabled={!hasTrack} title="Previous" aria-label="Previous track">
            <SkipBack size={17} />
          </button>
          <button type="button" className={`play-btn ${hasTrack && isPlaying ? 'playing' : ''}`} onClick={handleMainPlay} title={isBuffering ? 'Buffering' : hasTrack && isPlaying ? 'Pause (Space)' : 'Play (Space)'} aria-label={hasTrack && isPlaying ? 'Pause' : 'Play'}>
            {isBuffering ? <Loader2 size={17} className="spin" /> : hasTrack && isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>
          <button type="button" className="ctrl-btn" onClick={onPlayNext} disabled={!hasTrack} title="Next" aria-label="Next track">
            <SkipForward size={17} />
          </button>
          <button type="button" className={`ctrl-btn ${repeat !== 'none' ? 'active' : ''}`} onClick={onToggleRepeat} title={`Repeat: ${repeat} (R)`} aria-label={`Repeat mode ${repeat}`}>
            {repeat === 'one' ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>
        <SeekBar currentTime={currentTime} duration={duration} isPlaying={hasTrack && isPlaying} onSeek={onSeek} />
      </div>

      <div className="player-right">
        <button type="button" className="ctrl-btn hide-mobile" onClick={onOpenLyrics} disabled={!hasTrack} title="Lyrics (L)" aria-label="Open lyrics">
          <FileText size={16} />
        </button>

        <button type="button" className={`ctrl-btn queue-trigger hide-mobile ${isQueueOpen ? 'active' : ''}`} onClick={onToggleQueue} title="Queue (Q)" aria-label={`Open queue (${queueCount})`}>
          <ListMusic size={16} />
          {queueCount > 0 && <span className="queue-pill">{queueCount > 99 ? '99+' : queueCount}</span>}
        </button>

        <div className="vol-group">
          <button type="button" className="ctrl-btn" onClick={() => onVolumeChange(volume > 0 ? 0 : 0.8)} title="Mute (M)" aria-label="Toggle mute">
            {volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            className="vol-range"
            value={volume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            aria-label="Volume"
          />
        </div>

        <button type="button" className={`ctrl-btn hide-mobile ${isDownloaded ? 'is-saved' : ''}`} onClick={() => hasTrack && onDownload(currentTrack)} disabled={!hasTrack || isDownloading} title={isDownloaded ? 'Saved in session' : 'Download M4A'} aria-label="Download song">
          {isDownloading ? <Loader2 size={16} className="spin" /> : isDownloaded ? <Check size={16} /> : <Download size={16} />}
        </button>

        <button type="button" className={`play-btn show-mobile-only ${hasTrack && isPlaying ? 'playing' : ''}`} onClick={() => { navigator.vibrate?.(6); handleMainPlay() }} aria-label={hasTrack && isPlaying ? 'Pause' : 'Play'}>
          {isBuffering ? <Loader2 size={18} className="spin" /> : hasTrack && isPlaying ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </button>

        <button type="button" className="ctrl-btn hide-mobile" onClick={onOpenFullScreen} disabled={!hasTrack} title="Expand (F)" aria-label="Full screen player">
          <Maximize2 size={15} />
        </button>
      </div>
    </footer>
  )
}
