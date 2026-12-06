import React, { memo, useEffect, useRef, useState } from 'react'
import {
  Check,
  FolderPlus,
  Heart,
  ListMusic,
  ListPlus,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Trash2,
  User
} from 'lucide-react'
import { formatDuration, handleImageError } from '../../utils/helpers.js'

function formatClockTime(isoString) {
  const ts = Date.parse(isoString)
  if (!Number.isFinite(ts)) return ''
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  } catch {
    return ''
  }
}

export const HistoryRow = memo(function HistoryRow({
  entry,
  isCurrentTrack = false,
  isPlaying = false,
  isLiked = false,
  selected = false,
  onToggleSelect,
  onPlayEntry,
  onPlayNext,
  onAddToQueue,
  onAddToPlaylist,
  onToggleLike,
  onGoToArtist,
  onRemoveEntry
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuWrapRef = useRef(null)

  useEffect(() => {
    if (!menuOpen) return undefined
    const onOutside = (e) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) setMenuOpen(false)
    }
    const onEsc = (e) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onOutside)
    window.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      window.removeEventListener('keydown', onEsc)
    }
  }, [menuOpen])

  const unavailable = Boolean(entry.unavailable)
  const playedClock = formatClockTime(entry.playedAt)
  const contextText = entry.contextName ? `from ${entry.contextName}` : ''
  const primaryArtist = (entry.artist || '').split(',')[0].trim()

  return (
    <div
      className={[
        'history-row',
        isCurrentTrack ? 'is-current' : '',
        selected ? 'is-selected' : '',
        unavailable ? 'is-unavailable' : '',
        menuOpen ? 'has-open-menu' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {onToggleSelect && (
        <button
          type="button"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select ${entry.title}`}
          className={`history-check-btn ${selected ? 'is-checked' : ''}`}
          onClick={() => onToggleSelect(entry.id)}
        >
          {selected && <Check size={12} />}
        </button>
      )}

      <button
        type="button"
        className="history-row-main"
        disabled={unavailable}
        onClick={() => !unavailable && onPlayEntry?.(entry)}
        onDoubleClick={() => !unavailable && onPlayEntry?.(entry)}
        aria-label={unavailable ? `${entry.title} (Unavailable)` : `Play ${entry.title} by ${entry.artist}`}
      >
        <div className="history-thumb-wrap">
          {entry.artworkUrl ? (
            <img
              src={entry.artworkUrl}
              alt=""
              className="history-thumb"
              loading="lazy"
              decoding="async"
              onError={handleImageError}
            />
          ) : (
            <div className="history-thumb-fallback" aria-hidden="true">
              <Music2 size={16} />
            </div>
          )}

          {!unavailable && (
            <span className="history-play-badge" aria-hidden="true">
              {isCurrentTrack && isPlaying ? (
                <Pause size={14} fill="currentColor" />
              ) : (
                <Play size={14} fill="currentColor" />
              )}
            </span>
          )}
        </div>

        <div className="history-meta">
          <div className="history-title-row">
            <span className="history-title">{entry.title}</span>
            {unavailable && <span className="history-unavailable-pill">Unavailable</span>}
          </div>
          <div className="history-sub-row">
            <span>{entry.artist}</span>
            {contextText && (
              <>
                <span aria-hidden="true"> · </span>
                <span className="history-context">{contextText}</span>
              </>
            )}
          </div>
        </div>

        {isCurrentTrack && (
          <div className={`qa-eq ${isPlaying ? 'is-playing' : ''}`} aria-hidden="true">
            <span /><span /><span />
          </div>
        )}

        <span className="history-time-played">{playedClock}</span>
        <span className="history-duration">{formatDuration(entry.duration)}</span>
      </button>

      <div ref={menuWrapRef} className="history-row-menu-wrap">
        <button
          type="button"
          className="history-more-btn"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label={`More actions for ${entry.title}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <MoreHorizontal size={17} />
        </button>

        {menuOpen && (
          <div className="history-row-menu" role="menu">
            {!unavailable && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onPlayNext?.(entry)
                  }}
                >
                  <ListPlus size={15} /> Play next
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onAddToQueue?.(entry)
                  }}
                >
                  <ListMusic size={15} /> Add to queue
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onAddToPlaylist?.(entry)
                  }}
                >
                  <FolderPlus size={15} /> Add to playlist
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    onToggleLike?.(entry)
                  }}
                >
                  <Heart size={15} fill={isLiked ? 'currentColor' : 'none'} />
                  <span>{isLiked ? 'Unlike' : 'Like'}</span>
                </button>
                {primaryArtist && onGoToArtist && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false)
                      onGoToArtist(primaryArtist)
                    }}
                  >
                    <User size={15} /> Go to artist
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              role="menuitem"
              className="is-danger"
              onClick={() => {
                setMenuOpen(false)
                onRemoveEntry?.(entry.id)
              }}
            >
              <Trash2 size={15} /> Remove from history
            </button>
          </div>
        )}
      </div>
    </div>
  )
})
