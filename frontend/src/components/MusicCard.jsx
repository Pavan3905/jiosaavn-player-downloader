import React, { memo } from 'react'
import { Play, Pause, Download, Loader2 } from 'lucide-react'
import { decodeHtmlEntities, formatDuration, prefetchCollection } from '../utils/helpers.js'

const FALLBACK_COVER = 'https://www.jiosaavn.com/_i/3.0/artist-default-music.png'

export const MusicCard = memo(function MusicCard({
  item,
  type,
  onClick,
  onQuickPlay,
  onQuickDownload,
  isCurrent = false,
  isPlaying = false,
  isDownloading = false
}) {
  const effectiveType = item.cardType || type || 'playlists'
  const img =
    (Array.isArray(item.image) && item.image[item.image.length - 1]?.url) ||
    (typeof item.image === 'string' ? item.image : '') ||
    FALLBACK_COVER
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
    ? [rawArtist, item.duration ? formatDuration(item.duration) : ''].filter(Boolean).join(' • ')
    : effectiveType === 'playlists'
      ? (item.songCount ? `${item.songCount} tracks` : rawArtist || 'Playlist')
      : effectiveType === 'albums'
        ? [rawArtist, item.year].filter(Boolean).join(' • ') || 'Album'
        : 'Artist'

  const handlePrefetch = () => {
    if (!isSong) prefetchCollection(item.id, effectiveType)
  }

  return (
    <div
      className={`music-card ${isArtist ? 'artist-card' : ''} ${isCurrent ? 'is-current' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={`${title}${meta ? `, ${meta}` : ''}`}
      onMouseEnter={handlePrefetch}
      onFocus={handlePrefetch}
      onClick={() => onClick(item.id, effectiveType, item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onClick(item.id, effectiveType, item)
        }
      }}
    >
      <div className={`card-cover-wrap ${isArtist ? 'artist-avatar' : ''}`}>
        <img className="card-cover" src={img} alt={`${title} cover`} loading="lazy" decoding="async" />
        {canQuickPlay && (
          <div className="card-hover-actions">
            {isSong && onQuickDownload ? (
              <button
                type="button"
                className="card-dl-fab"
                onClick={(e) => {
                  e.stopPropagation()
                  onQuickDownload(item)
                }}
                disabled={isDownloading}
                title={`Download ${title}`}
                aria-label={`Download ${title}`}
              >
                {isDownloading ? <Loader2 size={14} className="spin" /> : <Download size={14} />}
              </button>
            ) : <span />}

            <button
              type="button"
              className="card-play-fab"
              onClick={(e) => {
                e.stopPropagation()
                if (!isSong && onQuickPlay) onQuickPlay(item.id, effectiveType)
                else onClick(item.id, effectiveType, item)
              }}
              title={isCurrent && isPlaying ? 'Pause' : `Play ${title}`}
              aria-label={isCurrent && isPlaying ? `Pause ${title}` : `Play ${title}`}
            >
              {isCurrent && isPlaying ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
            </button>
          </div>
        )}
      </div>
      <div className="card-title" title={title}>{title}</div>
      <div className="card-desc" title={meta}>{meta}</div>
    </div>
  )
})
