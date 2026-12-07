import React, { useEffect, useRef, useState } from 'react'
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Shuffle
} from 'lucide-react'
import { coverUrl, decodeHtmlEntities, FALLBACK_COVER, formatDuration, handleImageError, prefetchCollection } from '../../utils/helpers.js'

export function HeroFeatured({
  items = [],
  activeContextId = '',
  isPlaying = false,
  pinnedIds,
  onPlayItem,
  onShuffleItem,
  onOpenItem,
  onToggleSave
}) {
  const slides = items.slice(0, 5)
  const [index, setIndex] = useState(0)
  const [isHovering, setIsHovering] = useState(false)
  const [ambientSrc, setAmbientSrc] = useState('')
  const [ambientReady, setAmbientReady] = useState(false)
  const touchStartXRef = useRef(0)

  const activeSlide = slides[index] || slides[0]
  const rawCover =
    (Array.isArray(activeSlide?.image) && activeSlide.image.at(-1)?.url) ||
    (typeof activeSlide?.image === 'string' ? activeSlide.image : '') ||
    FALLBACK_COVER
  const ambientThumb = coverUrl(rawCover, 150) || FALLBACK_COVER

  useEffect(() => {
    setIndex(0)
  }, [slides.length, slides[0]?.id])

  useEffect(() => {
    if (!activeSlide?.id) return
    const slideType = activeSlide.cardType || 'playlists'
    if (slideType !== 'songs' && slideType !== 'mixed') {
      prefetchCollection(activeSlide.id, slideType)
    }
  }, [activeSlide?.id, activeSlide?.cardType])

  useEffect(() => {
    if (!slides.length || !ambientThumb) {
      setAmbientSrc('')
      setAmbientReady(false)
      return undefined
    }
    let alive = true
    setAmbientReady(false)
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      if (!alive) return
      setAmbientSrc(ambientThumb)
      requestAnimationFrame(() => {
        if (alive) setAmbientReady(true)
      })
    }
    img.onerror = () => {
      if (alive) setAmbientReady(false)
    }
    const timer = setTimeout(() => {
      if (alive) img.src = ambientThumb
    }, 80)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [ambientThumb, slides.length])

  useEffect(() => {
    if (slides.length <= 1 || isHovering) return undefined
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) return undefined

    const id = setInterval(() => {
      setIndex((i) => (i + 1) % slides.length)
    }, 8000)
    return () => clearInterval(id)
  }, [slides.length, isHovering])

  if (!slides.length) return null

  const active = slides[index] || slides[0]
  const type = active.cardType || 'playlists'
  const cover = coverUrl(rawCover, 500) || FALLBACK_COVER
  const title = decodeHtmlEntities(active.name || active.title || 'Featured Playlist')
  const kicker =
    type === 'albums'
      ? 'Featured Album'
      : type === 'songs'
        ? 'Featured Track'
        : 'Featured Playlist'

  const metaParts = []
  if (active.songCount) metaParts.push(`${active.songCount} tracks`)
  if (active.duration) metaParts.push(formatDuration(active.duration))
  const subtitleText = metaParts.length
    ? metaParts.join(' · ')
    : decodeHtmlEntities(active.subtitle || active.artist || active.language || 'Handpicked discovery')

  const isCurrentActive = Boolean(activeContextId && activeContextId === active.id)
  const isSaved = Boolean(pinnedIds?.has(`${type}:${active.id}`) || pinnedIds?.has(active.id))

  return (
    <section
      className="hero-featured"
      aria-label="Featured discovery"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      onFocusCapture={() => setIsHovering(true)}
      onBlurCapture={() => setIsHovering(false)}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0].clientX
      }}
      onTouchEnd={(e) => {
        if (slides.length <= 1) return
        const dx = e.changedTouches[0].clientX - touchStartXRef.current
        if (dx < -56) setIndex((i) => (i + 1) % slides.length)
        else if (dx > 56) setIndex((i) => (i - 1 + slides.length) % slides.length)
      }}
      onKeyDown={(e) => {
        if (slides.length <= 1) return
        if (e.key === 'ArrowRight') setIndex((i) => (i + 1) % slides.length)
        else if (e.key === 'ArrowLeft') setIndex((i) => (i - 1 + slides.length) % slides.length)
      }}
    >
      <div className="hero-ambient-wrap" aria-hidden="true">
        <div
          key={ambientSrc || cover}
          className={`hero-ambient-img ${ambientReady ? 'is-ready' : ''}`}
          style={ambientSrc ? { backgroundImage: `url("${ambientSrc}")` } : undefined}
        />
        <div className="hero-ambient-gradient" />
      </div>

      <div className="hero-grid">
        <button
          type="button"
          className="hero-cover-btn"
          onClick={() => onOpenItem?.(active.id, type, active)}
          aria-label={`Open ${title}`}
        >
          <img
            src={cover}
            alt=""
            width="224"
            height="224"
            loading="eager"
            fetchpriority="high"
            decoding="async"
            className="hero-cover-img"
            onError={handleImageError}
          />
        </button>

        <div className="hero-content">
          <span className="hero-kicker">{kicker}</span>
          <h1 className="hero-title">
            <button
              type="button"
              className="hero-title-btn"
              title={title}
              onClick={() => onOpenItem?.(active.id, type, active)}
            >
              {title}
            </button>
          </h1>
          <p className="hero-meta">{subtitleText}</p>

          <div className="hero-actions">
            <button
              type="button"
              className="hero-play-btn"
              onClick={() => onPlayItem?.(active, type)}
            >
              {isCurrentActive && isPlaying ? (
                <>
                  <Pause size={17} fill="currentColor" />
                  <span>Pause</span>
                </>
              ) : (
                <>
                  <Play size={17} fill="currentColor" />
                  <span>Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              className="hero-ghost-btn"
              onClick={() => onShuffleItem?.(active, type)}
            >
              <Shuffle size={16} />
              <span>Shuffle</span>
            </button>

            {onToggleSave && (
              <button
                type="button"
                className={`hero-icon-btn ${isSaved ? 'is-saved' : ''}`}
                onClick={() => onToggleSave(active, type)}
                aria-label={isSaved ? 'Pinned to Quick access' : 'Pin to Quick access'}
                aria-pressed={isSaved}
                title={isSaved ? 'Pinned' : 'Pin to Quick access'}
              >
                {isSaved ? <Check size={17} /> : <Bookmark size={17} />}
              </button>
            )}

          </div>
        </div>
      </div>

      {slides.length > 1 && (
        <>
          <div className="hero-carousel-arrows">
            <button
              type="button"
              className="hero-arrow-btn"
              onClick={() => setIndex((i) => (i - 1 + slides.length) % slides.length)}
              aria-label="Previous featured item"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="hero-arrow-btn"
              onClick={() => setIndex((i) => (i + 1) % slides.length)}
              aria-label="Next featured item"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div className="hero-dots" role="tablist" aria-label="Featured slides">
            {slides.map((s, i) => (
              <button
                key={s.id || i}
                type="button"
                role="tab"
                aria-selected={i === index}
                className={`hero-dot ${i === index ? 'is-active' : ''}`}
                onClick={() => setIndex(i)}
                aria-label={`Slide ${i + 1}: ${decodeHtmlEntities(s.name || s.title || 'Featured')}`}
              />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
