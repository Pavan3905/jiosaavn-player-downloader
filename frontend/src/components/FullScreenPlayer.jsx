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
  ListMusic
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
  onToggleQueue,
  queueCount = 0,
  onGoToAlbum,
  isDownloading
}) {
  const { currentTime, duration } = useAudioTime(audioRef, isOpen && Boolean(currentTrack))
  const lyricsBoxRef = useRef(null)
  const activeLineRef = useRef(null)
  const touchRef = useRef({ x: 0, y: 0, t: 0, skip: false })
  const [tab, setTab] = useState(initialTab)
  const [lyrics, setLyrics] = useState(null)
  const [lyricsTrackId, setLyricsTrackId] = useState(null)
  const [loadingLyrics, setLoadingLyrics] = useState(false)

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

  useEffect(() => {
    if (tab !== 'lyrics' || activeIdx < 0) return
    const scrollToActive = (behavior = 'smooth') => {
      const box = lyricsBoxRef.current
      const el = activeLineRef.current
      if (!box || !el) return
      const targetTop = Math.max(0, el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2)
      box.scrollTo({ top: targetTop, behavior })
    }
    scrollToActive('smooth')
    const onVisible = () => {
      if (!document.hidden) scrollToActive('auto')
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [tab, activeIdx])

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
          skip: Boolean(e.target.closest('button, input, .seek-track, .fs-lyrics'))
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

      <div className="fs-shell">
        <header className="fs-head">
          <button type="button" className="fs-btn" onClick={onClose} aria-label="Minimize (Esc)">
            <ChevronDown size={22} />
          </button>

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
              className="fs-btn"
              onClick={() => onDownload(currentTrack)}
              disabled={isDownloading}
              title="Download M4A"
              aria-label="Download song"
            >
              {isDownloading ? <Loader2 size={18} className="spin" /> : <Download size={18} />}
            </button>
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
            <div className="fs-lyrics" ref={lyricsBoxRef}>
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
                        onClick={() => line.time !== null && onSeek(line.time)}
                      >
                        {line.text}
                      </button>
                    )
                  })}
                  {lyrics.copyright && <p className="lyrics-credit">{lyrics.copyright}</p>}
                </>
              ) : (
                <div className="fs-lyrics-state"><FileText size={24} /><span>No lyrics available for this track.</span></div>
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
          <SeekBar currentTime={currentTime} duration={duration} isPlaying={isPlaying} onSeek={onSeek} />

          <div className="fs-transport">
            <button type="button" className={`fs-btn fs-secondary-ctrl ${shuffle ? 'active' : ''}`} onClick={onToggleShuffle} aria-label="Shuffle">
              <Shuffle size={18} />
            </button>
            <button type="button" className="fs-btn" onClick={onPlayPrev} aria-label="Previous">
              <SkipBack size={22} />
            </button>
            <button type="button" className={`fs-play ${isPlaying ? 'playing' : ''}`} onClick={onTogglePlayPause} aria-label={isPlaying ? 'Pause' : 'Play'}>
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
