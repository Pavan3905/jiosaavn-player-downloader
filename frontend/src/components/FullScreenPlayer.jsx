import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Check, Download, FileText, ListMusic, Loader2, MonitorSpeaker } from 'lucide-react'
import '../styles/now-playing.css'
import { extractClampedAccent, getFallbackAccent } from './now-playing/accentColor.js'
import { PlayerHeader } from './now-playing/PlayerHeader.jsx'
import { Artwork } from './now-playing/Artwork.jsx'
import { TrackInfo } from './now-playing/TrackInfo.jsx'
import { ProgressBar } from './now-playing/ProgressBar.jsx'
import { PlaybackControls } from './now-playing/PlaybackControls.jsx'
import { VolumeControl } from './now-playing/VolumeControl.jsx'
import { ContextPanel } from './now-playing/ContextPanel.jsx'
import { BottomSheet } from './now-playing/BottomSheet.jsx'
import { LyricsView } from './now-playing/LyricsView.jsx'
import { QueueView } from './now-playing/QueueView.jsx'

const LazyOverflowMenu = lazy(() =>
  import('./now-playing/OverflowMenu.jsx').then((m) => ({ default: m.OverflowMenu }))
)
const LazyShortcutsModal = lazy(() =>
  import('./now-playing/ShortcutsModal.jsx').then((m) => ({ default: m.ShortcutsModal }))
)

const TWO_PANE_QUERY = '(min-width: 1024px), (min-width: 900px) and (orientation: landscape)'

function getCurrentTheme() {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
}

function getIsTwoPane() {
  if (typeof window === 'undefined' || !window.matchMedia) return true
  return window.matchMedia(TWO_PANE_QUERY).matches
}

export function FullScreenPlayer({
  isOpen,
  onClose,
  onOpenDevices,
  audioRef,
  currentTrack,
  currentTimeOverride,
  durationOverride,
  playingFrom = '',
  isPlaying,
  isBuffering,
  shuffle,
  repeat,
  volume = 0.8,
  playbackRate = 1,
  initialTab = 'artwork',
  queue = [],
  currentIndex = -1,
  onSelectTrack,
  onTogglePlayPause,
  onPlayPrev,
  onPlayNext,
  onToggleShuffle,
  onToggleRepeat,
  onSeek,
  onVolumeChange,
  onPlaybackRateChange,
  onRemoveFromQueue,
  onClearUpcoming,
  onReorderQueue,
  onPlayNextInQueue,
  onDownload,
  onCopyLyrics,
  onShareTrack,
  onGoToAlbum,
  onGoToArtist,
  sleepTimerMode = null,
  sleepRemainingSec = 0,
  onSetSleepTimer,
  isDownloading = false,
  isDownloaded = false,
  isLiked = false,
  onToggleLike,
  onAddToPlaylist
}) {
  const [themeMode, setThemeMode] = useState(getCurrentTheme)
  const [isTwoPane, setIsTwoPane] = useState(getIsTwoPane)
  const [contextTab, setContextTab] = useState('lyrics') // desktop right pane: 'lyrics' | 'queue'
  const [sheetMode, setSheetMode] = useState(null) // mobile bottom sheet: null | 'lyrics' | 'queue'
  const [overflowOpen, setOverflowOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [accentTokens, setAccentTokens] = useState(() => getFallbackAccent(getCurrentTheme()))
  const [ambientSrc, setAmbientSrc] = useState({ current: '', previous: '' })

  const overlayRef = useRef(null)
  const overflowBtnRef = useRef(null)
  const lyricsBtnRef = useRef(null)
  const queueBtnRef = useRef(null)
  const previousFocusRef = useRef(null)
  const wasOpenRef = useRef(false)
  const swipeStartRef = useRef(null)

  const coverSrc = currentTrack?.coverImage || currentTrack?.image || ''
  const upNextCount = currentIndex >= 0 ? Math.max(0, queue.length - currentIndex - 1) : queue.length

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined
    const mql = window.matchMedia(TWO_PANE_QUERY)
    const update = () => setIsTwoPane(mql.matches)
    update()
    mql.addEventListener?.('change', update)
    return () => mql.removeEventListener?.('change', update)
  }, [])

  useEffect(() => {
    if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') return undefined
    const observer = new MutationObserver(() => setThemeMode(getCurrentTheme()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!isOpen) return
    setOverflowOpen(false)
    setShortcutsOpen(false)
    if (initialTab === 'queue') {
      setContextTab('queue')
      setSheetMode(getIsTwoPane() ? null : 'queue')
    } else if (initialTab === 'lyrics') {
      setContextTab('lyrics')
      setSheetMode(getIsTwoPane() ? null : 'lyrics')
    } else {
      setContextTab('lyrics')
      setSheetMode(null)
    }
  }, [isOpen, initialTab])

  useEffect(() => {
    if (isTwoPane && sheetMode) {
      setContextTab(sheetMode)
      setSheetMode(null)
    }
  }, [isTwoPane, sheetMode])

  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true
      previousFocusRef.current = document.activeElement
      document.body.style.overflow = 'hidden'
      requestAnimationFrame(() => {
        overlayRef.current?.querySelector('.np-minimize-btn')?.focus()
      })
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false
      document.body.style.overflow = ''
      setOverflowOpen(false)
      setSheetMode(null)
      setShortcutsOpen(false)
      previousFocusRef.current?.focus?.()
    }
  }, [isOpen])

  useEffect(() => {
    return () => {
      document.body.style.overflow = ''
    }
  }, [])

  useEffect(() => {
    let active = true
    if (!isOpen || !coverSrc) {
      setAccentTokens(getFallbackAccent(themeMode))
      return undefined
    }
    extractClampedAccent(coverSrc, themeMode).then((tokens) => {
      if (active) setAccentTokens(tokens)
    })
    return () => {
      active = false
    }
  }, [isOpen, coverSrc, themeMode])

  useEffect(() => {
    if (!coverSrc) {
      setAmbientSrc({ current: '', previous: '' })
      return
    }
    setAmbientSrc((prev) => {
      if (prev.current === coverSrc) return prev
      return { current: coverSrc, previous: prev.current }
    })
  }, [coverSrc])

  const handleArtistNavigation = useCallback(
    (artistName) => {
      if (!artistName || !onGoToArtist) return
      onClose?.()
      onGoToArtist(artistName)
    },
    [onClose, onGoToArtist]
  )

  const handleAlbumNavigation = useCallback(
    (album) => {
      if (!album || !onGoToAlbum) return
      onClose?.()
      onGoToAlbum(album)
    },
    [onClose, onGoToAlbum]
  )

  useEffect(() => {
    if (!isOpen) return undefined

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (shortcutsOpen) setShortcutsOpen(false)
        else if (overflowOpen) setOverflowOpen(false)
        else if (sheetMode) setSheetMode(null)
        else onClose?.()
        return
      }

      if (e.key === 'Tab' && !shortcutsOpen && !overflowOpen && !sheetMode && overlayRef.current) {
        const selector =
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        const focusables = [...overlayRef.current.querySelectorAll(selector)].filter(
          (el) => el.offsetParent !== null
        )
        if (focusables.length) {
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault()
            last.focus()
            return
          }
          if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault()
            first.focus()
            return
          }
        }
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.closest('[role="slider"]'))
      ) {
        return
      }

      if (e.code === 'Space') {
        if (target instanceof HTMLElement && target.closest('button, a, [role="button"], [role="menuitem"], [role="tab"]')) {
          return
        }
        e.preventDefault()
        onTogglePlayPause?.()
      } else if (e.key === 'ArrowRight') {
        if (target instanceof HTMLElement && target.closest('[role="slider"]')) return
        e.preventDefault()
        const cur = audioRef?.current?.currentTime || 0
        onSeek?.(cur + (e.shiftKey ? 15 : 5))
      } else if (e.key === 'ArrowLeft') {
        if (target instanceof HTMLElement && target.closest('[role="slider"]')) return
        e.preventDefault()
        const cur = audioRef?.current?.currentTime || 0
        onSeek?.(Math.max(0, cur - (e.shiftKey ? 15 : 5)))
      } else if (e.key === 'ArrowUp' && !target?.closest?.('.np-queue-drag-handle')) {
        e.preventDefault()
        onVolumeChange?.(volume + 0.05)
      } else if (e.key === 'ArrowDown' && !target?.closest?.('.np-queue-drag-handle')) {
        e.preventDefault()
        onVolumeChange?.(volume - 0.05)
      } else if (e.key === 'm' || e.key === 'M') {
        onVolumeChange?.(volume > 0 ? 0 : 0.8)
      } else if ((e.key === 'l' || e.key === 'L') && currentTrack) {
        onToggleLike?.(currentTrack)
      } else if (e.key === 's' || e.key === 'S') {
        onToggleShuffle?.()
      } else if (e.key === 'r' || e.key === 'R') {
        onToggleRepeat?.()
      } else if (e.key === 'y' || e.key === 'Y') {
        if (isTwoPane) setContextTab('lyrics')
        else setSheetMode((s) => (s === 'lyrics' ? null : 'lyrics'))
      } else if (e.key === 'q' || e.key === 'Q') {
        if (isTwoPane) setContextTab('queue')
        else setSheetMode((s) => (s === 'queue' ? null : 'queue'))
      } else if (e.key === 'f' || e.key === 'F') {
        onClose?.()
      } else if (e.key === '?') {
        if (window.matchMedia('(max-width: 767px)').matches) return
        e.preventDefault()
        setShortcutsOpen((v) => !v)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    isOpen,
    shortcutsOpen,
    overflowOpen,
    sheetMode,
    isTwoPane,
    audioRef,
    volume,
    currentTrack,
    onClose,
    onTogglePlayPause,
    onSeek,
    onVolumeChange,
    onToggleLike,
    onToggleShuffle,
    onToggleRepeat
  ])

  const handleTouchStart = (e) => {
    if (sheetMode || overflowOpen || shortcutsOpen) return
    if (e.target.closest('button, a, input, [role="slider"], .np-context-panel')) return
    const t = e.touches[0]
    swipeStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() }
  }

  const handleTouchEnd = (e) => {
    const start = swipeStartRef.current
    swipeStartRef.current = null
    if (!start) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    const dt = Math.max(1, Date.now() - start.time)

    if (dy > 96 && Math.abs(dy) > Math.abs(dx) * 1.4 && dt < 600) {
      onClose?.()
    } else if (Math.abs(dx) > 96 && Math.abs(dx) > Math.abs(dy) * 1.5 && dt < 500) {
      if (dx < 0) onPlayNext?.()
      else onPlayPrev?.()
    }
  }

  if (!isOpen || !currentTrack) return null

  const dynamicVars = {
    '--np-accent': accentTokens.accent,
    '--np-accent-ink': accentTokens.ink,
    '--np-accent-soft': accentTokens.soft,
    '--np-accent-rgb': accentTokens.rgb
  }

  const sheetRestoreRef = sheetMode === 'queue' ? queueBtnRef : lyricsBtnRef

  return (
    <div
      ref={overlayRef}
      className="np-overlay"
      style={dynamicVars}
      role="dialog"
      aria-modal="true"
      aria-label={`Now playing: ${currentTrack.name}`}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        Now playing: {currentTrack.name} by {currentTrack.artist}
      </div>

      <div className="np-ambient-backdrop" aria-hidden="true">
        {ambientSrc.previous ? (
          <div
            key={`prev-${ambientSrc.previous}`}
            className="np-ambient-layer is-exiting"
            style={{ backgroundImage: `url("${ambientSrc.previous}")` }}
          />
        ) : null}
        {ambientSrc.current ? (
          <div
            key={`curr-${ambientSrc.current}`}
            className="np-ambient-layer is-current"
            style={{ backgroundImage: `url("${ambientSrc.current}")` }}
          />
        ) : null}
        <div className="np-ambient-scrim" />
      </div>

      <div className="np-shell">
        <PlayerHeader
          playingFrom={playingFrom}
          onMinimize={onClose}
          overflowOpen={overflowOpen}
          overflowButtonRef={overflowBtnRef}
          onOpenOverflow={() => setOverflowOpen((v) => !v)}
        />

        <main className="np-workspace">
          <section className="np-primary-pane" aria-label="Track and playback controls">
            <div className="np-artwork-stage">
              <Artwork
                coverSrc={coverSrc}
                altText={`${currentTrack.name} album art`}
                isPlaying={isPlaying}
              />
            </div>

            <div className="np-controls-stack">
              <TrackInfo
                track={currentTrack}
                isLiked={isLiked}
                onToggleLike={() => onToggleLike?.(currentTrack)}
                onGoToArtist={handleArtistNavigation}
              />

              <ProgressBar
                audioRef={audioRef}
                active={isOpen}
                onSeek={onSeek}
                currentTimeOverride={currentTimeOverride}
                durationOverride={durationOverride}
              />

              <PlaybackControls
                isPlaying={isPlaying}
                isBuffering={isBuffering}
                shuffle={shuffle}
                repeat={repeat}
                onTogglePlayPause={onTogglePlayPause}
                onPlayPrev={onPlayPrev}
                onPlayNext={onPlayNext}
                onToggleShuffle={onToggleShuffle}
                onToggleRepeat={onToggleRepeat}
              />

              {isTwoPane ? (
                <div className="np-desktop-extras">
                  <div className="np-desktop-extra-actions">
                    <button type="button" className="np-device-action" onClick={onOpenDevices} aria-label="Choose playback device" title="Devices">
                      <MonitorSpeaker size={19} />
                    </button>

                    {onDownload && (
                      <button
                        type="button"
                        className={`np-device-action ${isDownloaded ? 'is-saved' : ''}`}
                        onClick={() => onDownload(currentTrack)}
                        disabled={isDownloading}
                        aria-label={isDownloading ? 'Downloading track' : isDownloaded ? 'Downloaded · Download again' : 'Download track'}
                        title={isDownloading ? 'Downloading…' : isDownloaded ? 'Downloaded · Download again' : 'Download'}
                      >
                        {isDownloading ? <Loader2 size={18} className="spin" /> : isDownloaded ? <Check size={18} /> : <Download size={18} />}
                      </button>
                    )}
                  </div>

                  <VolumeControl volume={volume} onVolumeChange={onVolumeChange} />
                </div>
              ) : (
                <div className="np-mobile-dock" role="group" aria-label="Player tools">
                  <button
                    ref={lyricsBtnRef}
                    type="button"
                    className={`np-dock-btn ${sheetMode === 'lyrics' ? 'is-active' : ''}`}
                    onClick={() => setSheetMode('lyrics')}
                    aria-label="Lyrics"
                    title="Lyrics"
                  >
                    <FileText size={18} />
                  </button>

                  <button
                    ref={queueBtnRef}
                    type="button"
                    className={`np-dock-btn ${sheetMode === 'queue' ? 'is-active' : ''}`}
                    onClick={() => setSheetMode('queue')}
                    aria-label={`Queue${upNextCount ? `, ${upNextCount} tracks` : ''}`}
                    title="Queue"
                  >
                    <ListMusic size={18} />
                    {upNextCount > 0 && <span className="np-dock-badge">{upNextCount}</span>}
                  </button>

                  <button type="button" className="np-dock-btn" onClick={onOpenDevices} aria-label="Choose playback device" title="Devices">
                    <MonitorSpeaker size={18} />
                  </button>
                </div>
              )}
            </div>
          </section>

          {isTwoPane && (
            <ContextPanel
              activeTab={contextTab}
              onChangeTab={setContextTab}
              track={currentTrack}
              audioRef={audioRef}
              currentTimeOverride={currentTimeOverride}
              active={isOpen}
              onSeek={onSeek}
              onCopyLyrics={onCopyLyrics}
              queue={queue}
              currentIndex={currentIndex}
              onSelectTrack={onSelectTrack}
              onRemoveTrack={onRemoveFromQueue}
              onClearUpcoming={onClearUpcoming}
              onReorderQueue={onReorderQueue}
              onPlayNextInQueue={onPlayNextInQueue}
              onAddToPlaylist={onAddToPlaylist}
            />
          )}
        </main>

        {!isTwoPane && sheetMode && (
          <BottomSheet
            isOpen
            title={sheetMode === 'lyrics' ? 'Lyrics' : 'Queue'}
            allowFullScreen={sheetMode === 'lyrics'}
            initialSnap="half"
            onClose={() => setSheetMode(null)}
            restoreFocusRef={sheetRestoreRef}
          >
            {sheetMode === 'lyrics' ? (
              <LyricsView
                track={currentTrack}
                audioRef={audioRef}
                currentTimeOverride={currentTimeOverride}
                active={isOpen && sheetMode === 'lyrics'}
                onSeek={onSeek}
                onCopyLyrics={onCopyLyrics}
              />
            ) : sheetMode === 'queue' ? (
              <QueueView
                queue={queue}
                currentIndex={currentIndex}
                onSelectTrack={onSelectTrack}
                onRemoveTrack={onRemoveFromQueue}
                onClearUpcoming={onClearUpcoming}
                onReorderQueue={onReorderQueue}
                onPlayNextInQueue={onPlayNextInQueue}
                onAddToPlaylist={onAddToPlaylist}
              />
            ) : null}
          </BottomSheet>
        )}

        {overflowOpen && (
          <Suspense fallback={null}>
            <LazyOverflowMenu
              isOpen={overflowOpen}
              onClose={() => setOverflowOpen(false)}
              anchorRef={overflowBtnRef}
              track={currentTrack}
              isMobileLayout={!isTwoPane}
              onAddToPlaylist={onAddToPlaylist}
              onDownload={onDownload}
              isDownloading={isDownloading}
              isDownloaded={isDownloaded}
              onShareTrack={onShareTrack}
              onGoToAlbum={handleAlbumNavigation}
              onGoToArtist={handleArtistNavigation}
              playbackRate={playbackRate}
              onPlaybackRateChange={onPlaybackRateChange}
              sleepTimerMode={sleepTimerMode}
              sleepRemainingSec={sleepRemainingSec}
              onSetSleepTimer={onSetSleepTimer}
              onOpenShortcuts={() => setShortcutsOpen(true)}
            />
          </Suspense>
        )}

        {shortcutsOpen && (
          <Suspense fallback={null}>
            <LazyShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
          </Suspense>
        )}
      </div>
    </div>
  )
}
