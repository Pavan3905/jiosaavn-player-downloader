import React, { useMemo, useState } from 'react'
import { Heart, ListMusic, Play, Plus, Search } from 'lucide-react'
import { FALLBACK_COVER, handleImageError } from '../../utils/helpers.js'

export function LibraryPage({
  likes = [],
  playlists = [],
  onOpenLiked,
  onPlayLiked,
  onOpenPlaylist,
  onPlayPlaylist,
  onCreatePlaylist
}) {
  const [filter, setFilter] = useState('')

  const filteredPlaylists = useMemo(() => {
    const q = filter.trim().toLowerCase()
    if (!q) return playlists
    return playlists.filter((pl) => (pl.name || '').toLowerCase().includes(q))
  }, [playlists, filter])

  return (
    <section className="library-page" aria-label="Your Library">
      <header className="library-page-head">
        <div>
          <h1>Your Library</h1>
          <p className="library-page-sub">
            {likes.length} liked · {playlists.length} {playlists.length === 1 ? 'playlist' : 'playlists'}
          </p>
        </div>

        <div className="library-page-tools">
          <div className="library-filter-box">
            <Search size={15} />
            <input
              type="search"
              placeholder="Filter library"
              aria-label="Filter library playlists"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>

          <button type="button" className="library-new-btn" onClick={onCreatePlaylist}>
            <Plus size={16} />
            <span>New playlist</span>
          </button>
        </div>
      </header>

      <div className="library-grid">
        <article className="library-card is-liked-card">
          <button type="button" className="library-card-cover-btn" onClick={onOpenLiked} aria-label="Open Liked Songs">
            <div className="library-card-liked-art">
              <Heart size={38} fill="currentColor" />
            </div>
          </button>
          <div className="library-card-body">
            <button type="button" className="library-card-title" onClick={onOpenLiked}>
              Liked Songs
            </button>
            <span className="library-card-meta">
              {likes.length} {likes.length === 1 ? 'song' : 'songs'}
            </span>
          </div>
          {likes.length > 0 && (
            <button
              type="button"
              className="library-card-play"
              onClick={onPlayLiked}
              aria-label="Play Liked Songs"
            >
              <Play size={16} fill="currentColor" />
            </button>
          )}
        </article>

        {filteredPlaylists.map((pl) => (
          <article key={pl.id} className="library-card">
            <button
              type="button"
              className="library-card-cover-btn"
              onClick={() => onOpenPlaylist?.(pl.id)}
              aria-label={`Open ${pl.name}`}
            >
              {pl.cover ? (
                <img src={pl.cover || FALLBACK_COVER} alt="" loading="lazy" decoding="async" onError={handleImageError} />
              ) : (
                <div className="library-card-placeholder">
                  <ListMusic size={34} />
                </div>
              )}
            </button>

            <div className="library-card-body">
              <button
                type="button"
                className="library-card-title"
                onClick={() => onOpenPlaylist?.(pl.id)}
                title={pl.name}
              >
                {pl.name}
              </button>
              <span className="library-card-meta">
                {pl.trackCount || 0} {pl.trackCount === 1 ? 'track' : 'tracks'}
              </span>
            </div>

            <button
              type="button"
              className="library-card-play"
              onClick={() => onPlayPlaylist?.(pl)}
              aria-label={`Play ${pl.name}`}
            >
              <Play size={16} fill="currentColor" />
            </button>
          </article>
        ))}
      </div>
    </section>
  )
}
