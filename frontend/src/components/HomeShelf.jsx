import React, { memo, useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MusicCard } from './MusicCard.jsx'

export const HomeShelf = memo(function HomeShelf({
  shelf,
  onCardClick,
  onQuickPlay,
  onQuickDownload,
  currentTrackId,
  isPlaying,
  downloadingTrackIds
}) {
  const railRef = useRef(null)
  const shelfKey = shelf.key || `${shelf.id}-${shelf.language || shelf.title}`

  const scroll = (direction) => {
    railRef.current?.scrollBy({
      left: direction * Math.max(280, railRef.current.clientWidth * 0.75),
      behavior: 'smooth'
    })
  }

  return (
    <section className="home-shelf" aria-labelledby={`shelf-${shelfKey}`}>
      <div className="home-shelf-heading">
        <h2 id={`shelf-${shelfKey}`}>{shelf.title}</h2>
        <div className="shelf-controls">
          <button type="button" onClick={() => scroll(-1)} aria-label={`Scroll ${shelf.title} left`}>
            <ChevronLeft size={17} />
          </button>
          <button type="button" onClick={() => scroll(1)} aria-label={`Scroll ${shelf.title} right`}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="home-shelf-rail" ref={railRef}>
        {shelf.items.map((item) => {
          const itemType = item.cardType || shelf.id
          return (
            <MusicCard
              key={`${shelfKey}-${item.id}`}
              item={item}
              type={itemType}
              onClick={onCardClick}
              onQuickPlay={onQuickPlay}
              onQuickDownload={itemType === 'songs' ? onQuickDownload : undefined}
              isCurrent={itemType === 'songs' && currentTrackId === item.id}
              isPlaying={isPlaying}
              isDownloading={Boolean(downloadingTrackIds?.has(item.id))}
            />
          )
        })}
      </div>
    </section>
  )
})
