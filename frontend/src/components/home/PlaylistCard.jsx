import React, { memo } from 'react'
import { Pause, Play } from 'lucide-react'
import { coverUrl, decodeHtmlEntities, FALLBACK_COVER, formatDuration, handleImageError, prefetchCollection } from '../../utils/helpers.js'

export const PlaylistCard = memo(function PlaylistCard({
  item,
  type,
  onClick,
  onQuickPlay,
  isCurrent = false,
  isPlaying = false,
  eager = false
}) {
  const effectiveType = item.cardType || type || 'playlists'
  const rawImg =
    (Array.isArray(item.image) && item.image[item.image.length - 1]?.url) ||
    (typeof item.image === 'string' ? item.image : '') ||
    FALLBACK_COVER
  const img = coverUrl(rawImg, 250) || FALLBACK_COVER
  const title = decodeHtmlEntities(item.name || item.title || '')
  const rawArtist = decodeHtmlEntities(
    item.subtitle ||
      item.artists?.primary?.[0]?.name ||
      item.artist ||
      ''
  )

  const isArtist = effectiveType === 'artists'
  const isSong = effectiveType === 'songs'
  const canQuickPlay = isSong || effectiveType === 'albums' || effectiveType === 'playlists'

  const meta = isSong
    ? [rawArtist, item.duration ? formatDuration(item.duration) : ''].filter(Boolean).join(' · ')
    : effectiveType === 'playlists'
      ? (item.songCount ? `${item.songCount} tracks` : rawArtist || 'Playlist')
      : effectiveType === 'albums'
        ? [rawArtist, item.year].filter(Boolean).join(' · ') || 'Album'
        : 'Artist'

  const handlePrefetch = () => {
    if (!isSong) prefetchCollection(item.id, effectiveType)
  }

  const openItem = () => onClick(item.id, effectiveType, item)

  return (
    <article
      className={`music-card ${isArtist ? 'artist-card' : ''} ${isCurrent ? 'is-current' : ''}`}
      onMouseEnter={handlePrefetch}
      onFocus={handlePrefetch}
    >
      <div className={`card-cover-wrap ${isArtist ? 'artist-avatar' : ''}`}>
        <button
          type="button"
          className="card-cover-button"
          onClick={openItem}
          aria-label={`Open ${title}${meta ? `, ${meta}` : ''}`}
        >
          <img
            className="card-cover"
            src={img}
            alt=""
            width="200"
            height="200"
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            onError={handleImageError}
          />
        </button>

        {canQuickPlay && (
          <div className="card-hover-actions">
            <button
              type="button"
              className="card-play-fab"
              onClick={(e) => {
                e.stopPropagation()
                if (isCurrent && isPlaying && isSong) onClick(item.id, effectiveType, item)
                else if (!isSong && onQuickPlay) onQuickPlay(item.id, effectiveType)
                else openItem()
              }}
              title={isCurrent && isPlaying ? 'Pause' : `Play ${title}`}
              aria-label={isCurrent && isPlaying ? `Pause ${title}` : `Play ${title}`}
            >
              {isCurrent && isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        className="card-title-button"
        onClick={openItem}
        onKeyDown={(e) => {
          if (e.code === 'Space' && canQuickPlay) {
            e.preventDefault()
            if (!isSong && onQuickPlay) onQuickPlay(item.id, effectiveType)
            else openItem()
          }
        }}
        title={title}
      >
        <span className="card-title">{title}</span>
      </button>
      <span className="card-meta" title={meta}>{meta}</span>
    </article>
  )
})
