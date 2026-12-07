import React, { memo, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { PlaylistCard } from './PlaylistCard.jsx'

export const Shelf = memo(function Shelf({
  shelf,
  onCardClick,
  onQuickPlay,
  onSeeAll,
  currentTrackId,
  isPlaying,
  isFirst = false
}) {
  const railRef = useRef(null)
  if (!shelf?.items?.length) return null

  const shelfKey = shelf.key || `${shelf.id}-${shelf.language || shelf.title}`

  const scroll = (direction) => {
    railRef.current?.scrollBy({
      left: direction * Math.max(280, railRef.current.clientWidth * 0.75),
      behavior: 'smooth'
    })
  }

  return (
    <section className="home-shelf is-offscreen-opt" aria-labelledby={`shelf-${shelfKey}`}>
      <div className="home-shelf-heading">
        <h2 id={`shelf-${shelfKey}`}>{shelf.title}</h2>
        <div className="shelf-head-actions">
          {onSeeAll && (
            <button type="button" className="see-all-btn" onClick={() => onSeeAll(shelf)}>
              See all
            </button>
          )}
          <div className="shelf-controls">
            <button type="button" onClick={() => scroll(-1)} aria-label={`Scroll ${shelf.title} left`}>
              <ChevronLeft size={17} />
            </button>
            <button type="button" onClick={() => scroll(1)} aria-label={`Scroll ${shelf.title} right`}>
              <ChevronRight size={17} />
            </button>
          </div>
        </div>
      </div>

      <div className="home-shelf-rail" ref={railRef}>
        {shelf.items.map((item, cardIdx) => {
          const itemType = item.cardType || shelf.id
          return (
            <PlaylistCard
              key={`${shelfKey}-${item.id}`}
              item={item}
              type={itemType}
              onClick={onCardClick}
              onQuickPlay={onQuickPlay}
              isCurrent={itemType === 'songs' && currentTrackId === item.id}
              isPlaying={isPlaying}
              eager={isFirst && cardIdx < 4}
            />
          )
        })}
      </div>
    </section>
  )
})
