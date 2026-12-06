import React, { useMemo } from 'react'
import { MarqueeText } from '../MarqueeText.jsx'
import { LikeButton } from './LikeButton.jsx'

export function TrackInfo({
  track,
  isLiked = false,
  onToggleLike,
  onGoToArtist
}) {
  const artists = useMemo(() => {
    const raw = track?.artist || 'Various Artists'
    const parts = raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    return parts.length ? parts : ['Various Artists']
  }, [track?.artist])

  return (
    <div className="np-track-info">
      <div className="np-track-meta">
        <h2 className="np-track-title">
          <MarqueeText text={track?.name || 'Untitled'} className="np-track-title-marquee" />
        </h2>

        <MarqueeText as="div" text={artists.join(', ')} className="np-track-artists" role="group" aria-label="Artists">
          {artists.map((artistName, index) => (
            <React.Fragment key={`${artistName}-${index}`}>
              {index > 0 && <span className="np-artist-sep" aria-hidden="true">, </span>}
              {onGoToArtist ? (
                <button
                  type="button"
                  className="np-artist-link"
                  onClick={() => onGoToArtist(artistName)}
                >
                  {artistName}
                </button>
              ) : (
                <span className="np-artist-text">{artistName}</span>
              )}
            </React.Fragment>
          ))}
        </MarqueeText>
      </div>

      <LikeButton isLiked={isLiked} onToggle={onToggleLike} />
    </div>
  )
}
