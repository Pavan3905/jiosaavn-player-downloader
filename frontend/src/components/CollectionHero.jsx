import React from 'react'
import { ArrowLeft, Play, Shuffle, Download, Loader2 } from 'lucide-react'
import { FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export function CollectionHero({
  collection,
  onBack,
  onPlayAll,
  onShuffleAll,
  onDownloadAll,
  isDownloadingAll
}) {
  if (!collection) return null

  const artwork = collection.image || FALLBACK_COVER
  const metaParts = [
    collection.type === 'albums' ? 'Album' : collection.type === 'artists' ? 'Artist' : 'Playlist',
    collection.artist,
    collection.year,
    collection.songCount !== undefined
      ? `${collection.songCount} ${collection.songCount === 1 ? 'track' : 'tracks'}`
      : ''
  ].filter(Boolean)

  return (
    <section className="collection-hero">
      <button
        type="button"
        className="btn-back"
        onClick={onBack}
        title="Back"
        aria-label="Back"
      >
        <ArrowLeft size={17} />
      </button>

      <div className="collection-main">
        <div className={`collection-cover-box ${collection.type === 'artists' ? 'artist-circle' : ''}`}>
          <img src={artwork} alt={collection.name} className="collection-art" onError={handleImageError} />
        </div>

        <div className="collection-meta">
          <h1 className="collection-title">{collection.name}</h1>
          <p className="collection-submeta">{metaParts.join(' · ')}</p>

          <div className="collection-actions">
            <button
              type="button"
              className="btn-collection-play"
              onClick={onPlayAll}
              aria-label={`Play ${collection.name}`}
            >
              <Play size={15} fill="currentColor" />
              <span>Play</span>
            </button>

            <button
              type="button"
              className="btn-collection-action"
              onClick={onShuffleAll}
              title="Shuffle"
              aria-label={`Shuffle ${collection.name}`}
            >
              <Shuffle size={15} />
              <span>Shuffle</span>
            </button>

            {collection.songCount > 0 && onDownloadAll && (
              <button
                type="button"
                className="btn-collection-action"
                onClick={onDownloadAll}
                disabled={isDownloadingAll}
                title="Download all tracks"
                aria-label={`Download all tracks in ${collection.name}`}
              >
                {isDownloadingAll ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                <span>{isDownloadingAll ? 'Saving...' : 'Download'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
