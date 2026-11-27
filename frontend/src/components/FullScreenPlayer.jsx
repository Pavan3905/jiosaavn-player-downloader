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
  Volume2,
  VolumeX,
  Download,
  Loader2,
  Disc3,
  FileText,
  ListMusic
} from 'lucide-react'
import { fetchLyricsCached } from '../utils/helpers.js'
import { useAudioTime } from '../utils/useAudioTime.js'
import { SeekBar } from './SeekBar.jsx'
import { QUALITIES } from '../hooks/usePlayer.js'

const FALLBACK_COVER = 'https://www.jiosaavn.com/_i/3.0/artist-default-music.png'

export function FullScreenPlayer({
  isOpen,
  onClose,
  audioRef,
  currentTrack,
  isPlaying,
  isBuffering,
  shuffle,
  repeat,
  volume,
  quality,
  initialTab = 'artwork',
  onTogglePlayPause,
  onPlayPrev,
  onPlayNext,
  onToggleShuffle,
  onToggleRepeat,
  onSeek,
  onVolumeChange,
  onQualityChange,
  onDownload,
  onOpenQueue,
  onGoToAlbum,
  isDownloading
}) {
  const { currentTime, duration } = useAudioTime(audioRef, isOpen && Boolean(currentTrack))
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
      .then((res) => {
        if (!cancelled) setLyrics(res)
      })
      .catch(() => {
        if (!cancelled) setLyrics(null)
      })
      .finally(() => {
        if (!cancelled) setLoadingLyrics(false)
      })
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
      if (currentTime >= lyrics.lines[i].time) { activeIdx = i; break }
    }
  }

  useEffect(() => {
    if (tab === 'lyrics' && activeIdx >= 0) {
      activeLineRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }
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
        if (dy > 45 && Math.abs(dy) > Math.abs(dx) && Date.now() - touchRef.current.t < 800) onClose()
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

          <button
            type="button"
            className="fs-btn"
            onClick={() => { onClose(); onOpenQueue?.() }}
            title="Queue (Q)"
            aria-label="Open queue"
          >
            <ListMusic size={18} />
          </button>
        </header>

        <div className="fs-stage">
          {tab === 'lyrics' ? (
            <div className="fs-lyrics">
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
              <img src={artwork} alt={currentTrack.name} className={`fs-art ${isPlaying ? 'playing' : ''}`} />
            </div>
          )}

          <div className="fs-meta">
            <h1>{currentTrack.name}</h1>
            <p>{currentTrack.artist}</p>
            {currentTrack.album?.name && currentTrack.album.name !== 'Single' && (
              <button
                type="button"
                className="fs-album-sublink"
                onClick={() => { onClose(); onGoToAlbum?.(currentTrack.album) }}
              >
                <Disc3 size={12} />
                <span>{currentTrack.album.name}</span>
              </button>
            )}
          </div>
        </div>

        <div className="fs-footer">
          <SeekBar currentTime={currentTime} duration={duration} onSeek={onSeek} />

          <div className="fs-transport">
            <button type="button" className={`fs-btn ${shuffle ? 'active' : ''}`} onClick={onToggleShuffle} aria-label="Shuffle">
              <Shuffle size={18} />
            </button>
            <button type="button" className="fs-btn" onClick={onPlayPrev} aria-label="Previous">
              <SkipBack size={22} />
            </button>
            <button type="button" className="fs-play" onClick={onTogglePlayPause} aria-label={isPlaying ? 'Pause' : 'Play'}>
              {isBuffering ? <Loader2 size={24} className="spin" /> : isPlaying ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
            </button>
            <button type="button" className="fs-btn" onClick={onPlayNext} aria-label="Next">
              <SkipForward size={22} />
            </button>
            <button type="button" className={`fs-btn ${repeat !== 'none' ? 'active' : ''}`} onClick={onToggleRepeat} aria-label="Repeat">
              {repeat === 'one' ? <Repeat1 size={18} /> : <Repeat size={18} />}
            </button>
          </div>

          <div className="fs-tools">
            <div className="fs-qualities">
              {QUALITIES.map((q) => (
                <button key={q} type="button" className={`quality-chip ${quality === q ? 'active' : ''}`} onClick={() => onQualityChange(q)}>
                  {q.replace('kbps', 'k')}
                </button>
              ))}
            </div>

            <div className="vol-group">
              <button type="button" className="fs-btn-sm" onClick={() => onVolumeChange(volume > 0 ? 0 : 0.8)} aria-label="Mute">
                {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              </button>
              <input type="range" min="0" max="1" step="0.01" className="vol-range" value={volume} onChange={(e) => onVolumeChange(parseFloat(e.target.value))} aria-label="Volume" />
            </div>

            <div className="fs-actions">
              <button type="button" className="fs-btn" onClick={() => { onClose(); onOpenQueue?.() }} title="Queue (Q)" aria-label="Open queue">
                <ListMusic size={18} />
              </button>
              <button type="button" className="fs-btn" onClick={() => onDownload(currentTrack)} disabled={isDownloading} title="Download" aria-label="Download song">
                {isDownloading ? <Loader2 size={18} className="spin" /> : <Download size={18} />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
