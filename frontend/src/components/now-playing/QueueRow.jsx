import React, { useEffect, useRef, useState } from 'react'
import { GripVertical, MoreHorizontal, Music2, ArrowUp, ArrowDown, ListPlus, FolderPlus, Trash2 } from 'lucide-react'
import { formatDuration, handleImageError } from '../../utils/helpers.js'

export const QueueRow = React.memo(function QueueRow({
  track,
  queueIndex,
  style,
  canMoveUp = false,
  canMoveDown = false,
  isDragging = false,
  dropIndicator = null, // 'before' | 'after' | null
  onSelectTrack,
  onPlayNextInQueue,
  onMoveUp,
  onMoveDown,
  onAddToPlaylist,
  onRemoveTrack,
  onDragStart,
  rowRefCallback
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [imgFailed, setImgFailed] = useState(!track?.image)
  const rowRef = useRef(null)
  const menuWrapRef = useRef(null)

  useEffect(() => {
    setImgFailed(!track?.image)
  }, [track?.image])

  useEffect(() => {
    if (!menuOpen) return
    const handleOutside = (e) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target)) {
        setMenuOpen(false)
      }
    }
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setMenuOpen(false)
      }
    }
    document.addEventListener('pointerdown', handleOutside)
    window.addEventListener('keydown', handleEsc, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutside)
      window.removeEventListener('keydown', handleEsc, true)
    }
  }, [menuOpen])

  const setRefs = (el) => {
    rowRef.current = el
    rowRefCallback?.(queueIndex, el)
  }

  return (
    <div
      ref={setRefs}
      style={style}
      data-queue-index={queueIndex}
      className={[
        'np-queue-row',
        isDragging ? 'is-dragging' : '',
        dropIndicator === 'before' ? 'drop-before' : '',
        dropIndicator === 'after' ? 'drop-after' : '',
        menuOpen ? 'has-open-menu' : ''
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        type="button"
        className="np-queue-drag-handle"
        onPointerDown={(e) => onDragStart?.(queueIndex, e)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' && canMoveUp) {
            e.preventDefault()
            onMoveUp?.(queueIndex)
          } else if (e.key === 'ArrowDown' && canMoveDown) {
            e.preventDefault()
            onMoveDown?.(queueIndex)
          }
        }}
        aria-label={`Reorder ${track.name}. Use Up or Down arrow keys`}
        title="Drag to reorder (or Arrow Up / Down)"
      >
        <GripVertical size={16} />
      </button>

      <button
        type="button"
        className="np-queue-row-main"
        onClick={() => onSelectTrack?.(queueIndex)}
        aria-label={`Play ${track.name} by ${track.artist}`}
      >
        <div className="np-queue-thumb-wrap">
          {imgFailed ? (
            <div className="np-queue-thumb-fallback" aria-hidden="true">
              <Music2 size={16} />
            </div>
          ) : (
            <img
              src={track.image}
              alt=""
              className="np-queue-thumb"
              loading="lazy"
              onError={(e) => {
                setImgFailed(true)
                handleImageError(e)
              }}
            />
          )}
        </div>

        <div className="np-queue-info">
          <span className="np-queue-title">{track.name}</span>
          <span className="np-queue-artist">{track.artist}</span>
        </div>

        <span className="np-queue-duration">{formatDuration(track.duration)}</span>
      </button>

      <div ref={menuWrapRef} className="np-queue-row-menu-wrap">
        <button
          type="button"
          className="np-queue-more-btn"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label={`Actions for ${track.name}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <MoreHorizontal size={17} />
        </button>

        {menuOpen && (
          <div className="np-queue-row-popover" role="menu">
            {onPlayNextInQueue && canMoveUp && (
              <button
                type="button"
                role="menuitem"
                className="np-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onPlayNextInQueue(track, queueIndex)
                }}
              >
                <ListPlus size={15} /> Play next
              </button>
            )}
            {canMoveUp && (
              <button
                type="button"
                role="menuitem"
                className="np-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onMoveUp?.(queueIndex)
                }}
              >
                <ArrowUp size={15} /> Move up
              </button>
            )}
            {canMoveDown && (
              <button
                type="button"
                role="menuitem"
                className="np-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onMoveDown?.(queueIndex)
                }}
              >
                <ArrowDown size={15} /> Move down
              </button>
            )}
            {onAddToPlaylist && (
              <button
                type="button"
                role="menuitem"
                className="np-menu-item"
                onClick={() => {
                  setMenuOpen(false)
                  onAddToPlaylist(track)
                }}
              >
                <FolderPlus size={15} /> Add to playlist
              </button>
            )}
            {onRemoveTrack && (
              <button
                type="button"
                role="menuitem"
                className="np-menu-item is-danger"
                onClick={() => {
                  setMenuOpen(false)
                  onRemoveTrack(queueIndex)
                }}
              >
                <Trash2 size={15} /> Remove
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
})
