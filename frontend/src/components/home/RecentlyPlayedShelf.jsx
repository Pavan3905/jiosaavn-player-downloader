import React, { useRef } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { coverUrl, FALLBACK_COVER, handleImageError } from '../../utils/helpers.js'

export function RecentlyPlayedShelf({
  entries = [],
  hasUnfinished = false,
  currentTrackId = '',
  isPlaying = false,
  onPlayEntry,
  onSeeAll
}) {
  const railRef = useRef(null)
  if (!entries.length) return null

  const title = hasUnfinished ? 'Continue listening' : 'Recently played'

  const scroll = (dir) => {
    railRef.current?.scrollBy({
      left: dir * Math.max(280, railRef.current.clientWidth * 0.72),
      behavior: 'smooth'
    })
  }

  return (
    <section className="home-shelf" aria-labelledby="recent-shelf-heading">
      <div className="home-shelf-heading">
        <h2 id="recent-shelf-heading">{title}</h2>
        <div className="shelf-head-actions">
          {onSeeAll && (
            <button type="button" className="see-all-btn" onClick={onSeeAll}>
              See all
            </button>
          )}
          <div className="shelf-controls">
            <button type="button" onClick={() => scroll(-1)} aria-label={`Scroll ${title} left`}>
              <ChevronLeft size={17} />
            </button>
            <button type="button" onClick={() => scroll(1)} aria-label={`Scroll ${title} right`}>
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>

      <div ref={railRef} className="home-shelf-rail">
        {entries.map((entry, idx) => {
          const isCurrent = currentTrackId && currentTrackId === entry.trackId
          const showResumeBar =
            idx === 0 &&
            hasUnfinished &&
            entry.duration > 0 &&
            entry.lastPositionSeconds > 0
          const resumePct = showResumeBar
            ? Math.max(4, Math.min(96, (entry.lastPositionSeconds / entry.duration) * 100))
            : 0

          return (
            <article
              key={`${entry.trackId}-${entry.id}`}
              className={`music-card recent-card ${isCurrent ? 'is-current' : ''}`}
            >
              <div className="card-cover-wrap">
                <button
                  type="button"
                  className="card-cover-button"
                  onClick={() => onPlayEntry?.(entry, showResumeBar)}
                  aria-label={showResumeBar ? `Resume ${entry.title}` : `Play ${entry.title}`}
                >
                  <img
                    className="card-cover"
                    src={coverUrl(entry.artworkUrl, 250) || FALLBACK_COVER}
                    alt=""
                    width="200"
                    height="200"
                    loading="lazy"
                    decoding="async"
                    onError={handleImageError}
                  />
                </button>

                <div className="card-hover-actions">
                  <button
                    type="button"
                    className="card-play-fab"
                    onClick={(e) => {
                      e.stopPropagation()
                      onPlayEntry?.(entry, showResumeBar)
                    }}
                    aria-label={isCurrent && isPlaying ? `Pause ${entry.title}` : `Play ${entry.title}`}
                  >
                    {isCurrent && isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
                  </button>
                </div>

                {showResumeBar && (
                  <div className="recent-resume-track" aria-hidden="true">
                    <div className="recent-resume-fill" style={{ width: `${resumePct}%` }} />
                  </div>
                )}
              </div>

              <button
                type="button"
                className="card-title-button"
                onClick={() => onPlayEntry?.(entry, showResumeBar)}
                title={entry.title}
              >
                <span className="card-title">{entry.title}</span>
              </button>
              <span className="card-meta" title={entry.artist}>
                {entry.artist}
              </span>
            </article>
          )
        })}
      </div>
    </section>
  )
}
