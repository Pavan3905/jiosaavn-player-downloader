import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, FileText, Loader2, RotateCcw } from 'lucide-react'
import { fetchLyricsCached } from '../../utils/helpers.js'
import { useAudioTime } from '../../utils/useAudioTime.js'

const LYRICS_SCALE_KEY = 'np_lyrics_scale'
const SCALES = ['sm', 'md', 'lg']

function loadSavedScale() {
  try {
    const idx = parseInt(localStorage.getItem(LYRICS_SCALE_KEY) || '1', 10)
    return Number.isInteger(idx) && idx >= 0 && idx < SCALES.length ? idx : 1
  } catch {
    return 1
  }
}

export function LyricsView({ track, audioRef, active = true, onSeek, onCopyLyrics }) {
  const { currentTime } = useAudioTime(audioRef, active)
  const [lyrics, setLyrics] = useState(null)
  const [status, setStatus] = useState('idle') // idle | loading | ready | empty | error
  const [retryToken, setRetryToken] = useState(0)
  const [copied, setCopied] = useState(false)
  const [scaleIdx, setScaleIdx] = useState(loadSavedScale)
  const [manualLock, setManualLock] = useState(false)

  const viewportRef = useRef(null)
  const lineRefs = useRef([])
  const copyTimerRef = useRef(0)
  const resumeTimerRef = useRef(0)
  const programmaticScrollUntilRef = useRef(0)
  const lastCenteredIdxRef = useRef(-1)

  const trackId = track?.id || ''
  const lyricsTrack = useMemo(() => ({
    name: track?.name || '',
    artist: track?.artist || '',
    duration: track?.duration,
    album: { name: track?.album?.name || '' },
    artists: { primary: [{ name: track?.artists?.primary?.[0]?.name || '' }] }
  }), [
    track?.name,
    track?.artist,
    track?.duration,
    track?.album?.name,
    track?.artists?.primary?.[0]?.name
  ])

  useEffect(() => {
    setCopied(false)
    setManualLock(false)
    lastCenteredIdxRef.current = -1
    lineRefs.current = []
    clearTimeout(resumeTimerRef.current)

    if (!trackId) {
      setLyrics(null)
      setStatus('empty')
      return
    }

    let cancelled = false
    setStatus('loading')

    fetchLyricsCached(trackId, lyricsTrack)
      .then((res) => {
        if (cancelled) return
        if (!res || !Array.isArray(res.lines) || res.lines.length === 0) {
          setLyrics(null)
          setStatus('empty')
        } else {
          setLyrics(res)
          setStatus('ready')
        }
      })
      .catch(() => {
        if (cancelled) return
        setLyrics(null)
        setStatus('error')
      })

    return () => {
      cancelled = true
    }
  }, [lyricsTrack, trackId, retryToken])

  useEffect(() => {
    return () => {
      clearTimeout(copyTimerRef.current)
      clearTimeout(resumeTimerRef.current)
    }
  }, [])

  const updateScale = (delta) => {
    setScaleIdx((prev) => {
      const next = Math.max(0, Math.min(SCALES.length - 1, prev + delta))
      try {
        localStorage.setItem(LYRICS_SCALE_KEY, String(next))
      } catch {}
      return next
    })
  }

  const activeLineIndex = useMemo(() => {
    if (!lyrics?.synced || !lyrics.lines?.length) return -1
    let idx = -1
    for (let i = 0; i < lyrics.lines.length; i++) {
      const t = lyrics.lines[i].time
      if (t !== null && t <= currentTime + 0.14) idx = i
      else break
    }
    return idx
  }, [lyrics, currentTime])

  const scrollToLine = useCallback((idx, instant = false) => {
    const viewport = viewportRef.current
    const el = lineRefs.current[idx]
    if (!viewport || !el) return

    const viewportCenter = viewport.clientHeight / 2
    const elCenter = el.offsetTop + el.offsetHeight / 2
    const maxScroll = Math.max(0, viewport.scrollHeight - viewport.clientHeight)
    const targetTop = Math.max(0, Math.min(maxScroll, elCenter - viewportCenter))

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

    programmaticScrollUntilRef.current = Date.now() + (instant || reducedMotion ? 100 : 560)
    viewport.scrollTo({
      top: targetTop,
      behavior: instant || reducedMotion ? 'auto' : 'smooth'
    })
    lastCenteredIdxRef.current = idx
  }, [])

  useEffect(() => {
    if (!active || status !== 'ready' || !lyrics?.synced || activeLineIndex < 0 || manualLock) return
    if (lastCenteredIdxRef.current === activeLineIndex) return
    scrollToLine(activeLineIndex)
  }, [active, status, lyrics?.synced, activeLineIndex, manualLock, scrollToLine])

  const scheduleAutoResume = useCallback(() => {
    clearTimeout(resumeTimerRef.current)
    resumeTimerRef.current = setTimeout(() => {
      setManualLock(false)
      if (activeLineIndex >= 0) {
        lastCenteredIdxRef.current = -1
        scrollToLine(activeLineIndex)
      }
    }, 3500)
  }, [activeLineIndex, scrollToLine])

  const markManualScroll = useCallback(() => {
    if (!lyrics?.synced) return
    setManualLock(true)
    scheduleAutoResume()
  }, [lyrics?.synced, scheduleAutoResume])

  const handleViewportScroll = useCallback(() => {
    if (!lyrics?.synced) return
    if (Date.now() < programmaticScrollUntilRef.current) return
    if (manualLock) {
      scheduleAutoResume()
    } else {
      markManualScroll()
    }
  }, [lyrics?.synced, manualLock, markManualScroll, scheduleAutoResume])

  const handleJumpToCurrent = () => {
    clearTimeout(resumeTimerRef.current)
    setManualLock(false)
    if (activeLineIndex >= 0) scrollToLine(activeLineIndex)
  }

  const handleCopy = () => {
    if (!lyrics) return
    onCopyLyrics?.(lyrics)
    setCopied(true)
    clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className={`np-lyrics-view scale-${SCALES[scaleIdx]}`}>
      <div className="np-lyrics-toolbar">
        <div className="np-lyrics-tools">
          <div className="np-font-stepper" role="group" aria-label="Lyrics font size">
            <button
              type="button"
              className="np-tool-btn"
              onClick={() => updateScale(-1)}
              disabled={scaleIdx === 0}
              aria-label="Decrease lyrics text size"
              title="Smaller text"
            >
              A−
            </button>
            <button
              type="button"
              className="np-tool-btn"
              onClick={() => updateScale(1)}
              disabled={scaleIdx === SCALES.length - 1}
              aria-label="Increase lyrics text size"
              title="Larger text"
            >
              A+
            </button>
          </div>

          {status === 'ready' && onCopyLyrics && (
            <button
              type="button"
              className="np-tool-btn np-copy-lyrics-btn"
              onClick={handleCopy}
              aria-label="Copy lyrics"
              title="Copy lyrics"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          )}
        </div>
      </div>

      {status === 'loading' ? (
        <div className="np-lyrics-state" aria-live="polite" aria-busy="true">
          <div className="np-lyrics-skeleton" aria-hidden="true">
            <span className="np-sk-line w-70" />
            <span className="np-sk-line w-85" />
            <span className="np-sk-line w-55" />
            <span className="np-sk-line w-80" />
            <span className="np-sk-line w-65" />
          </div>
          <span className="np-lyrics-loading-label">
            <Loader2 size={15} className="spin" /> Loading lyrics
          </span>
        </div>
      ) : status === 'error' ? (
        <div className="np-lyrics-state">
          <FileText size={28} strokeWidth={1.5} />
          <p className="np-lyrics-state-title">Couldn&apos;t load lyrics</p>
          <p className="np-lyrics-state-copy">Check your connection and try again.</p>
          <button
            type="button"
            className="np-ghost-pill"
            onClick={() => setRetryToken((n) => n + 1)}
          >
            <RotateCcw size={14} /> Retry
          </button>
        </div>
      ) : status === 'empty' || !lyrics?.lines?.length ? (
        <div className="np-lyrics-state">
          <FileText size={28} strokeWidth={1.5} />
          <p className="np-lyrics-state-title">No lyrics available for this track</p>
        </div>
      ) : (
        <div className="np-lyrics-stage">
          <div
            ref={viewportRef}
            className="np-lyrics-scroll"
            tabIndex={0}
            aria-label="Track lyrics"
            onWheel={markManualScroll}
            onTouchStart={markManualScroll}
            onScroll={handleViewportScroll}
          >
            {lyrics.lines.map((line, i) => {
              const isCurrent = lyrics.synced && i === activeLineIndex
              const isPast = lyrics.synced && activeLineIndex >= 0 && i < activeLineIndex
              const isUpcoming = lyrics.synced && (activeLineIndex < 0 || i > activeLineIndex)
              const cls = [
                'np-lyric-line',
                lyrics.synced ? 'is-synced' : 'is-unsynced',
                isCurrent ? 'is-active' : '',
                isPast ? 'is-past' : '',
                isUpcoming ? 'is-upcoming' : ''
              ]
                .filter(Boolean)
                .join(' ')

              return (
                <button
                  key={`${i}-${line.time ?? 'u'}`}
                  ref={(el) => {
                    lineRefs.current[i] = el
                  }}
                  type="button"
                  disabled={!lyrics.synced}
                  onClick={() => {
                    if (!lyrics.synced || line.time === null) return
                    clearTimeout(resumeTimerRef.current)
                    setManualLock(false)
                    onSeek?.(line.time)
                    scrollToLine(i)
                  }}
                  className={cls}
                  aria-current={isCurrent ? 'true' : undefined}
                >
                  {line.text}
                </button>
              )
            })}

            {lyrics.copyright && <p className="np-lyrics-credit">{lyrics.copyright}</p>}
            <div className="np-lyrics-spacer" aria-hidden="true" />
          </div>

          {lyrics.synced && manualLock && (
            <button
              type="button"
              className="np-jump-sync-btn"
              onClick={handleJumpToCurrent}
            >
              Jump to current
            </button>
          )}
        </div>
      )}
    </div>
  )
}
