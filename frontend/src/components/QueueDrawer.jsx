import React, { useEffect } from 'react'
import { X, Trash2, Play, Pause, ListMusic } from 'lucide-react'
import { formatDuration, FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export function QueueDrawer({
  isOpen,
  onClose,
  queue,
  currentIndex,
  isPlaying,
  onSelectTrack,
  onRemoveTrack,
  onClearUpcoming
}) {
  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const hasUpcoming = currentIndex >= 0 && currentIndex < queue.length - 1

  return (
    <div className="drawer-overlay" onClick={onClose} role="presentation">
      <aside
        className="drawer-panel queue-drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Play queue"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-header">
          <div className="drawer-title-group">
            <ListMusic size={18} className="drawer-title-icon" />
            <div>
              <h2>Play Queue</h2>
              <p className="drawer-subtitle">
                {queue.length} {queue.length === 1 ? 'track' : 'tracks'}
              </p>
            </div>
          </div>

          <div className="drawer-header-actions">
            {hasUpcoming && (
              <button
                type="button"
                className="btn-drawer-clear"
                onClick={onClearUpcoming}
                title="Clear upcoming tracks"
              >
                Clear up next
              </button>
            )}
            <button
              type="button"
              className="drawer-close-btn"
              onClick={onClose}
              aria-label="Close play queue"
              title="Close (Esc)"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="queue-list">
          {queue.length === 0 ? (
            <div className="queue-empty">
              <p>Your queue is empty. Play any song or album to start listening.</p>
            </div>
          ) : (
            queue.map((track, idx) => {
              const isCurrent = idx === currentIndex
              return (
                <div
                  key={`${track.id}-${idx}`}
                  className={`queue-item ${isCurrent ? 'current' : ''}`}
                >
                  <button
                    type="button"
                    className="queue-item-main"
                    onClick={() => onSelectTrack(idx)}
                    aria-label={isCurrent ? `${track.name} (playing)` : `Play ${track.name}`}
                  >
                    <div className="queue-item-thumb-wrap">
                      <img
                        src={track.image || FALLBACK_COVER}
                        alt=""
                        className="queue-item-thumb"
                        loading="lazy"
                        onError={handleImageError}
                      />
                      <span className="queue-item-play-badge">
                        {isCurrent && isPlaying ? (
                          <Pause size={13} fill="currentColor" />
                        ) : (
                          <Play size={13} fill="currentColor" />
                        )}
                      </span>
                    </div>
                    <div className="queue-item-info">
                      <span className="queue-item-title">{track.name}</span>
                      <span className="queue-item-artist">{track.artist}</span>
                    </div>
                    <span className="queue-item-duration">{formatDuration(track.duration)}</span>
                  </button>

                  {!isCurrent && (
                    <button
                      type="button"
                      className="queue-item-remove"
                      onClick={() => onRemoveTrack(idx)}
                      title="Remove from queue"
                      aria-label={`Remove ${track.name} from queue`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              )
            })
          )}
        </div>
      </aside>
    </div>
  )
}
