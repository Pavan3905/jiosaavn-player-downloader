import React, { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Download,
  Loader2,
  Disc3,
  FileText,
  ListMusic,
  Copy,
  Check,
  Heart,
  FolderPlus,
  MoreHorizontal
} from 'lucide-react'
import { fetchLyricsCached, FALLBACK_COVER, handleImageError } from '../utils/helpers.js'
import { useAudioTime } from '../utils/useAudioTime.js'
import { MarqueeText } from './MarqueeText.jsx'
import { SeekBar } from './SeekBar.jsx'

export function FullScreenPlayer({
  isOpen,
  onClose,
  audioRef,
  currentTrack,
  isPlaying,
  isBuffering,
  shuffle,
  repeat,
  initialTab = 'artwork',
  onTogglePlayPause,
  onPlayPrev,
  onPlayNext,
  onToggleShuffle,
  onToggleRepeat,
  onSeek,
  onDownload,
  onCopyLyrics,
  onToggleQueue,
  queueCount = 0,
  onGoToAlbum,
  isDownloading,
  isDownloaded = false,
  isLiked = false,
  onToggleLike,
  onAddToPlaylist
}) {
  const { currentTime, duration } = useAudioTime(audioRef, isOpen && Boolean(currentTrack))
  const lyricsBoxRef = useRef(null)
  const activeLineRef = useRef(null)
  const touchRef = useRef({ x: 0, y: 0, t: 0, skip: false })
  const manualScrollUntilRef = useRef(0)
  const [tab, setTab] = useState(initialTab)
  const [lyrics, setLyrics] = useState(null)
  const [lyricsTrackId, setLyricsTrackId] = useState(null)
  const [loadingLyrics, setLoadingLyrics] = useState(false)
  const [lyricsManualPause, setLyricsManualPause] = useState(false)

  useEffect(() => {
    if (isOpen) setTab(initialTab || 'artwork')
  }, [isOpen, initialTab])

  useEffect(() => {
    if (!isOpen || !currentTrack?.id) return
    if (lyricsTrackId === currentTrack.id && lyrics) return
    let cancelled = false
    setLyrics(null)
    setLyricsTrackId(currentTrack.id)
    setLoadingLyrics(true)
    fetchLyricsCached(currentTrack.id)
      .then((res) => { if (!cancelled) setLyrics(res) })
      .catch(() => { if (!cancelled) setLyrics(null) })
      .finally(() => { if (!cancelled) setLoadingLyrics(false) })
    return () => { cancelled = true }
  }, [isOpen, currentTrack?.id])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      if (e.key === 'l' || e.key === 'L') setTab((t) => (t === 'lyrics' ? 'artwork' : 'lyrics'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen])

  let activeIdx = -1
  if (lyrics?.synced) {
    for (let i = lyrics.lines.length - 1; i >= 0; i--) {
      if (currentTime + 0.15 >= lyrics.lines[i].time) { activeIdx = i; break }
    }
  }

  const pauseAutoScroll = () => {
    manualScrollUntilRef.current = Date.now() + 4500
    setLyricsManualPause(true)
  }

  useEffect(() => {
    if (!lyricsManualPause) return undefined
    const timer = setInterval(() => {
      if (Date.now() >= manualScrollUntilRef.current) {
        setLyricsManualPause(false)
      }
    }, 600)
    return () => clearInterval(timer)
  }, [lyricsManualPause])

  useEffect(() => {
    if (tab !== 'lyrics' || activeIdx < 0) return
    const scrollToActive = (behavior = 'smooth') => {
      const box = lyricsBoxRef.current
      const el = activeLineRef.current
      if (!box || !el) return
      const targetTop = Math.max(0, el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2)
      box.scrollTo({ top: targetTop, behavior })
    }
    if (!lyricsManualPause) scrollToActive('smooth')
    const onVisible = () => {
      if (!document.hidden && !lyricsManualPause) scrollToActive('auto')
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [tab, activeIdx, lyricsManualPause])

  if (!isOpen || !currentTrack) return null

  const artwork = currentTrack.coverImage || currentTrack.image || FALLBACK_COVER

  return (
    <div
      className="fs-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
      onTouchStart={(e) => {
        const t = e.touches[0]
        touchRef.current = {
          x: t.clientX,
          y: t.clientY,
          t: Date.now(),
          skip: Boolean(e.target.closest('button, input, summary, .fs-mobile-actions, .seek-track, .fs-lyrics'))
        }
      }}
      onTouchEnd={(e) => {
        if (touchRef.current.skip) return
        const t = e.changedTouches[0]
        const dy = t.clientY - touchRef.current.y
        const dx = t.clientX - touchRef.current.x
        const elapsed = Date.now() - touchRef.current.t
        if (elapsed >= 800) return
        if (dy > 45 && Math.abs(dy) > Math.abs(dx) && e.currentTarget.scrollTop <= 2) {
          onClose()
        } else if (tab === 'artwork' && Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          if (dx < 0) onPlayNext?.()
          else onPlayPrev?.()
        }
      }}
    >
      <div className="fs-glow" style={{ backgroundImage: `url(${artwork})` }} aria-hidden="true" />

      <div className={`fs-shell ${tab === 'lyrics' ? 'lyrics-mode' : ''}`}>
        <header className="fs-head">
          <div className="fs-head-left">
            <button type="button" className="fs-btn" onClick={onClose} aria-label="Minimize (Esc)">
              <ChevronDown size={22} />
            </button>
            {onToggleLike && (
              <button
                type="button"
                className={`fs-btn heart-btn ${isLiked ? 'is-liked' : ''}`}
                onClick={() => onToggleLike(currentTrack)}
                title={isLiked ? 'Unlike song' : 'Like song'}
                aria-label={isLiked ? 'Unlike song' : 'Like song'}
              >
                <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
              </button>
            )}
          </div>

          <div className="fs-mode-switch" role="tablist" aria-label="Player view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'artwork'}
              className={`fs-mode-pill ${tab === 'artwork' ? 'active' : ''}`}
              onClick={() => setTab('artwork')}
            >
              Cover
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'lyrics'}
              className={`fs-mode-pill ${tab === 'lyrics' ? 'active' : ''}`}
              onClick={() => setTab('lyrics')}
              title="Toggle Lyrics (L)"
            >
              Lyrics
            </button>
          </div>

          <div className="fs-head-actions">
            {onAddToPlaylist && (
              <button
                type="button"
                className="fs-btn"
                onClick={() => onAddToPlaylist(currentTrack)}
                title="Add to playlist"
                aria-label="Add to playlist"
              >
                <FolderPlus size={18} />
              </button>
            )}
            {onToggleQueue && (
              <button
                type="button"
                className="fs-btn"
                onClick={onToggleQueue}
                title={`Queue (${queueCount})`}
                aria-label={`Open queue (${queueCount})`}
              >
                <ListMusic size={18} />
              </button>
            )}
            <button
              type="button"
              className={`fs-btn ${isDownloaded ? 'is-saved' : ''}`}
              onClick={() => onDownload(currentTrack)}
              disabled={isDownloading}
              title={isDownloaded ? 'Saved in session' : 'Download M4A'}
              aria-label="Download song"
            >
              {isDownloading ? <Loader2 size={18} className="spin" /> : isDownloaded ? <Check size={18} /> : <Download size={18} />}
            </button>
            <details className="fs-mobile-actions">
              <summary className="fs-btn" aria-label="More track actions" title="More track actions">
                <MoreHorizontal size={20} />
              </summary>
              <div className="fs-mobile-actions-panel" role="group" aria-label="More track actions">
                {onToggleQueue && (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.currentTarget.closest('details').open = false
                      onToggleQueue()
                    }}
                  >
                    <ListMusic size={17} />
                    <span>Queue ({queueCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isDownloading}
                  onClick={(event) => {
                    event.currentTarget.closest('details').open = false
                    onDownload(currentTrack)
                  }}
                >
                  {isDownloading ? <Loader2 size={17} className="spin" /> : isDownloaded ? <Check size={17} /> : <Download size={17} />}
                  <span>{isDownloading ? 'Saving…' : isDownloaded ? 'Saved in session' : 'Download track'}</span>
                </button>
              </div>
            </details>
          </div>
        </header>

        <div className="fs-meta">
          <MarqueeText as="h1" text={currentTrack.name} className="fs-title-marquee" />
          <div className="fs-meta-extra">
            <MarqueeText as="p" text={currentTrack.artist} className="fs-artist-marquee" />
            {currentTrack.album?.name && currentTrack.album.name !== 'Single' && (
              <button
                type="button"
                className="fs-album-sublink"
                onClick={() => { onClose(); onGoToAlbum?.(currentTrack.album) }}
              >
                <Disc3 size={12} />
                <MarqueeText as="span" text={currentTrack.album.name} className="fs-album-marquee" />
              </button>
            )}
          </div>
        </div>

        <div className="fs-stage">
          {tab === 'lyrics' ? (
            <div className="fs-lyrics-wrap">
              <div
                className="fs-lyrics"
                ref={lyricsBoxRef}
                onWheel={pauseAutoScroll}
                onTouchMove={pauseAutoScroll}
              >
                {loadingLyrics ? (
                  <div className="fs-lyrics-state"><Loader2 size={22} className="spin" /><span>Loading lyrics...</span></div>
                ) : lyrics?.lines?.length ? (
                  <>
                    {lyrics.lines.map((line, i) => {
                      const active = lyrics.synced && i === activeIdx
                      return (
                        <button
                          key={i}
                          ref={active ? activeLineRef : null}
                          type="button"
                          disabled={!lyrics.synced || line.time === null}
                          className={`lyric-line ${active ? 'active' : ''} ${lyrics.synced ? 'synced' : 'unsynced'}`}
                          onClick={() => {
                            if (line.time !== null) {
                              manualScrollUntilRef.current = 0
                              setLyricsManualPause(false)
                              onSeek(line.time)
                            }
                          }}
                        >
                          {line.text}
                        </button>
                      )
                    })}
                    <div className="lyrics-bottom-meta">
                      {onCopyLyrics && (
                        <button
                          type="button"
                          className="lyrics-copy-btn"
                          onClick={() => onCopyLyrics(lyrics)}
                        >
                          <Copy size={12} />
                          <span>Copy lyrics</span>
                        </button>
                      )}
                      {lyrics.copyright && <p className="lyrics-credit">{lyrics.copyright}</p>}
                    </div>
                  </>
                ) : (
                  <div className="fs-lyrics-state"><FileText size={24} /><span>No lyrics available for this track.</span></div>
                )}
              </div>

              {lyricsManualPause && lyrics?.synced && activeIdx >= 0 && (
                <button
                  type="button"
                  className="lyrics-sync-pill"
                  onClick={() => {
                    manualScrollUntilRef.current = 0
                    setLyricsManualPause(false)
                    const box = lyricsBoxRef.current
                    const el = activeLineRef.current
                    if (box && el) {
                      box.scrollTo({
                        top: Math.max(0, el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2),
                        behavior: 'smooth'
                      })
                    }
                  }}
                >
                  Sync
                </button>
              )}
            </div>
          ) : (
            <div className="fs-art-wrap">
              <img src={artwork} alt={currentTrack.name} className={`fs-art ${isPlaying ? 'playing' : ''}`} onError={handleImageError} />
            </div>
          )}

          {tab === 'artwork' && (
            <div className="fs-stage-meta">
              <MarqueeText as="p" text={currentTrack.artist} className="fs-stage-artist" />
              {currentTrack.album?.name && currentTrack.album.name !== 'Single' && (
                <button
                  type="button"
                  className="fs-album-sublink"
                  onClick={() => { onClose(); onGoToAlbum?.(currentTrack.album) }}
                >
                  <Disc3 size={12} />
                  <MarqueeText as="span" text={currentTrack.album.name} className="fs-album-marquee" />
                </button>
              )}
            </div>
          )}
        </div>

        <div className="fs-footer">
          <div className="fs-mobile-footer-actions">
            {onToggleLike && (
              <button
                type="button"
                className={`fs-btn heart-btn ${isLiked ? 'is-liked' : ''}`}
                onClick={() => onToggleLike(currentTrack)}
                aria-label={isLiked ? 'Unlike song' : 'Like song'}
                title={isLiked ? 'Unlike song' : 'Like song'}
              >
                <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
              </button>
            )}
            {onAddToPlaylist && (
              <button
                type="button"
                className="fs-btn"
                onClick={() => onAddToPlaylist(currentTrack)}
                aria-label="Add to playlist"
                title="Add to playlist"
              >
                <FolderPlus size={18} />
              </button>
            )}
          </div>
          <SeekBar currentTime={currentTime} duration={duration} isPlaying={isPlaying} onSeek={onSeek} />

          <div className="fs-transport">
            <button type="button" className={`fs-btn fs-secondary-ctrl ${shuffle ? 'active' : ''}`} onClick={onToggleShuffle} aria-label="Shuffle">
              <Shuffle size={18} />
            </button>
            <button type="button" className="fs-btn" onClick={onPlayPrev} aria-label="Previous">
              <SkipBack size={22} />
            </button>
            <button type="button" className={`fs-play ${isPlaying ? 'playing' : ''}`} onClick={() => { navigator.vibrate?.(6); onTogglePlayPause() }} aria-label={isPlaying ? 'Pause' : 'Play'}>
              {isBuffering ? <Loader2 size={24} className="spin" /> : isPlaying ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
            </button>
            <button type="button" className="fs-btn" onClick={onPlayNext} aria-label="Next">
              <SkipForward size={22} />
            </button>
            <button type="button" className={`fs-btn fs-secondary-ctrl ${repeat !== 'none' ? 'active' : ''}`} onClick={onToggleRepeat} aria-label="Repeat">
              {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
