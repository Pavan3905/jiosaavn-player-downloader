import React, { useEffect, useRef } from 'react'
import {
  Check,
  Disc3,
  Download,
  FolderPlus,
  Gauge,
  Keyboard,
  Loader2,
  Moon,
  Share2,
  User,
  X
} from 'lucide-react'
import { formatDuration } from '../../utils/helpers.js'

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5]
const SLEEP_OPTIONS = [
  { id: null, label: 'Off' },
  { id: 15, label: '15m' },
  { id: 30, label: '30m' },
  { id: 'end', label: 'Track end' }
]

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'

export function OverflowMenu({
  isOpen = false,
  onClose,
  anchorRef,
  track,
  isMobileLayout = false,
  onAddToPlaylist,
  onDownload,
  isDownloading = false,
  isDownloaded = false,
  onShareTrack,
  onGoToAlbum,
  onGoToArtist,
  playbackRate = 1,
  onPlaybackRateChange,
  sleepTimerMode = null,
  sleepRemainingSec = 0,
  onSetSleepTimer,
  onOpenShortcuts
}) {
  const menuRef = useRef(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true
      requestAnimationFrame(() => {
        const firstBtn = menuRef.current?.querySelector(FOCUSABLE_SELECTOR)
        firstBtn?.focus()
      })
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false
      anchorRef?.current?.focus?.()
    }
  }, [isOpen, anchorRef])

  useEffect(() => {
    if (!isOpen) return

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose?.()
        return
      }
      if (e.key === 'Tab' && menuRef.current) {
        const items = [...menuRef.current.querySelectorAll(FOCUSABLE_SELECTOR)]
        if (!items.length) return
        const first = items[0]
        const last = items[items.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    const onPointerDown = (e) => {
      if (menuRef.current?.contains(e.target)) return
      if (anchorRef?.current?.contains(e.target)) return
      onClose?.()
    }

    window.addEventListener('keydown', onKeyDown, true)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [isOpen, onClose, anchorRef])

  if (!isOpen || !track) return null

  const primaryArtist = (track.artist || '').split(',')[0].trim()
  const hasAlbum = Boolean(track.album?.name && track.album.name !== 'Single')
  const sleepStatus =
    typeof sleepTimerMode === 'number' && sleepRemainingSec > 0
      ? formatDuration(sleepRemainingSec)
      : sleepTimerMode === 'end'
        ? 'Track end'
        : ''

  return (
    <div
      className={`np-overflow-layer ${isMobileLayout ? 'is-sheet' : 'is-popover'}`}
      role="presentation"
      onClick={isMobileLayout ? onClose : undefined}
    >
      <div
        ref={menuRef}
        className="np-overflow-panel"
        role={isMobileLayout ? 'dialog' : 'menu'}
        aria-modal={isMobileLayout ? 'true' : undefined}
        aria-label="Track options"
        onClick={(e) => e.stopPropagation()}
      >
        {isMobileLayout && (
          <div className="np-overflow-sheet-head">
            <div className="np-overflow-track-summary">
              <strong>{track.name}</strong>
              <span>{track.artist}</span>
            </div>
            <button
              type="button"
              className="np-icon-btn"
              onClick={onClose}
              aria-label="Close options"
            >
              <X size={18} />
            </button>
          </div>
        )}

        {(onAddToPlaylist || onDownload) && (
          <div className="np-overflow-group">
            {onAddToPlaylist && (
              <button
                type="button"
                role="menuitem"
                className="np-menu-item"
                onClick={() => {
                  onClose?.()
                  onAddToPlaylist(track)
                }}
              >
                <FolderPlus size={16} />
                <span>Add to playlist</span>
              </button>
            )}

            {onDownload && (
              <button
                type="button"
                role="menuitem"
                className={`np-menu-item ${isDownloaded ? 'is-accent' : ''}`}
                disabled={isDownloading}
                onClick={() => {
                  onClose?.()
                  onDownload(track)
                }}
              >
                {isDownloading ? (
                  <Loader2 size={16} className="spin" />
                ) : isDownloaded ? (
                  <Check size={16} />
                ) : (
                  <Download size={16} />
                )}
                <span>
                  {isDownloading ? 'Downloading…' : isDownloaded ? 'Downloaded · Download again' : 'Download track'}
                </span>
              </button>
            )}
          </div>
        )}

        <div className="np-overflow-group">
          {onShareTrack && (
            <button
              type="button"
              role="menuitem"
              className="np-menu-item"
              onClick={() => {
                onClose?.()
                onShareTrack(track)
              }}
            >
              <Share2 size={16} />
              <span>Share track</span>
            </button>
          )}

          {hasAlbum && onGoToAlbum && (
            <button
              type="button"
              role="menuitem"
              className="np-menu-item"
              onClick={() => {
                onClose?.()
                onGoToAlbum(track.album)
              }}
            >
              <Disc3 size={16} />
              <span>Go to album</span>
            </button>
          )}

          {primaryArtist && onGoToArtist && (
            <button
              type="button"
              role="menuitem"
              className="np-menu-item"
              onClick={() => {
                onClose?.()
                onGoToArtist(primaryArtist)
              }}
            >
              <User size={16} />
              <span>Go to artist</span>
            </button>
          )}
        </div>

        {onPlaybackRateChange && (
          <div className="np-overflow-inline-section">
            <div className="np-overflow-label">
              <Gauge size={14} />
              <span>Playback speed</span>
            </div>
            <div className="np-pill-row" role="group" aria-label="Playback speed">
              {SPEED_OPTIONS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className={`np-inline-pill ${Math.abs(playbackRate - rate) < 0.01 ? 'is-active' : ''}`}
                  aria-pressed={Math.abs(playbackRate - rate) < 0.01}
                  onClick={() => onPlaybackRateChange(rate)}
                >
                  {rate}×
                </button>
              ))}
            </div>
          </div>
        )}

        {onSetSleepTimer && (
          <div className="np-overflow-inline-section">
            <div className="np-overflow-label">
              <Moon size={14} />
              <span>Sleep timer</span>
              {sleepStatus && <span className="np-overflow-badge">{sleepStatus}</span>}
            </div>
            <div className="np-pill-row" role="group" aria-label="Sleep timer">
              {SLEEP_OPTIONS.map((opt) => (
                <button
                  key={String(opt.id)}
                  type="button"
                  className={`np-inline-pill ${sleepTimerMode === opt.id ? 'is-active' : ''}`}
                  aria-pressed={sleepTimerMode === opt.id}
                  onClick={() => onSetSleepTimer(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!isMobileLayout && onOpenShortcuts && (
          <div className="np-overflow-group">
            <button
              type="button"
              role="menuitem"
              className="np-menu-item"
              onClick={() => {
                onClose?.()
                onOpenShortcuts()
              }}
            >
              <Keyboard size={16} />
              <span>Keyboard shortcuts</span>
              <span className="np-kbd-hint">?</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
