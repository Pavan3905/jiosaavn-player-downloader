import React, { memo, useEffect, useRef, useState } from 'react'
import { Bookmark, Heart, ListMusic, ListPlus, Pause, Play, Share2 } from 'lucide-react'
import { coverUrl, handleImageError, prefetchCollection } from '../../utils/helpers.js'

export const QuickAccessCard = memo(function QuickAccessCard({
  entry,
  isPlayingContext = false,
  isPinned = false,
  onOpen,
  onQuickPlay,
  onAddToQueue,
  onTogglePin,
  onShare
}) {
  const [menuPos, setMenuPos] = useState(null)
  const longPressTimerRef = useRef(0)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!menuPos) return undefined
    const onOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuPos(null)
    }
    const onEsc = (e) => {
      if (e.key === 'Escape') setMenuPos(null)
    }
    document.addEventListener('pointerdown', onOutside)
    window.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      window.removeEventListener('keydown', onEsc)
    }
  }, [menuPos])

  useEffect(() => () => clearTimeout(longPressTimerRef.current), [])

  const openMenuAt = (x, y) => {
    const safeX = Math.max(12, Math.min(window.innerWidth - 208, x))
    const safeY = Math.max(12, Math.min(window.innerHeight - 210, y))
    setMenuPos({ x: safeX, y: safeY })
  }

  const triggerPrefetch = () => {
    if (entry?.id && entry.kind && entry.kind !== 'liked' && entry.kind !== 'custom' && entry.kind !== 'songs') {
      prefetchCollection(entry.id, entry.kind)
    }
  }

  return (
    <div
      className={`qa-card ${isPlayingContext ? 'is-playing' : ''}`}
      onMouseEnter={triggerPrefetch}
      onFocus={triggerPrefetch}
      onContextMenu={(e) => {
        e.preventDefault()
        openMenuAt(e.clientX, e.clientY)
      }}
      onTouchStart={(e) => {
        triggerPrefetch()
        const touch = e.touches[0]
        longPressTimerRef.current = setTimeout(() => {
          openMenuAt(touch.clientX, touch.clientY)
        }, 520)
      }}
      onTouchEnd={() => clearTimeout(longPressTimerRef.current)}
      onTouchMove={() => clearTimeout(longPressTimerRef.current)}
    >
      <button
        type="button"
        className="qa-open-btn"
        onClick={() => onOpen?.(entry)}
      >
        <span className={`qa-thumb ${entry.kind === 'liked' ? 'is-liked' : ''}`}>
          {entry.kind === 'liked' && !entry.image ? (
            <Heart size={20} fill="currentColor" aria-hidden="true" />
          ) : entry.image ? (
            <img
              src={coverUrl(entry.image, 150)}
              alt=""
              width="56"
              height="56"
              loading="eager"
              decoding="async"
              onError={handleImageError}
            />
          ) : (
            <ListMusic size={20} aria-hidden="true" />
          )}
        </span>

        <span className="qa-meta">
          <strong className={isPlayingContext ? 'is-accent' : ''}>{entry.name}</strong>
          <span>{entry.sub}</span>
        </span>
      </button>

      {isPlayingContext && (
        <div className="qa-eq" aria-hidden="true">
          <span /><span /><span />
        </div>
      )}

      {entry.kind !== 'artists' && (
        <button
          type="button"
          className="qa-play-fab"
          onClick={(e) => {
            e.stopPropagation()
            onQuickPlay?.(entry)
          }}
          aria-label={isPlayingContext ? `Pause ${entry.name}` : `Play ${entry.name}`}
          title={isPlayingContext ? 'Pause' : `Play ${entry.name}`}
        >
          {isPlayingContext ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </button>
      )}

      {menuPos && (
        <div
          ref={menuRef}
          className="qa-context-menu"
          role="menu"
          style={{ left: `${menuPos.x}px`, top: `${menuPos.y}px` }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuPos(null)
              onQuickPlay?.(entry)
            }}
          >
            <Play size={14} /> Play
          </button>

          {onAddToQueue && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuPos(null)
                onAddToQueue(entry)
              }}
            >
              <ListPlus size={14} /> Add to queue
            </button>
          )}

          {onTogglePin && entry.kind !== 'liked' && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuPos(null)
                onTogglePin(entry)
              }}
            >
              <Bookmark size={14} /> {isPinned ? 'Unpin' : 'Pin'}
            </button>
          )}

          {onShare && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuPos(null)
                onShare(entry)
              }}
            >
              <Share2 size={14} /> Share
            </button>
          )}
        </div>
      )}
    </div>
  )
})
