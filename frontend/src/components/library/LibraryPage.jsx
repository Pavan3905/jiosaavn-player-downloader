import React, { useMemo, useState } from 'react'
import { Grid2X2, Heart, List, ListMusic, Play, Plus, Search } from 'lucide-react'
import { coverUrl, FALLBACK_COVER, handleImageError } from '../../utils/helpers.js'

export function LibraryPage({
  likes = [],
  playlists = [],
  loading = false,
  onOpenLiked,
  onPlayLiked,
  onOpenPlaylist,
  onPlayPlaylist,
  onCreatePlaylist
}) {
  const [filter, setFilter] = useState('')
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem('music:library-layout') === 'list' ? 'list' : 'grid' } catch { return 'grid' }
  })

  const changeLayout = (next) => {
    setLayout(next)
    try { localStorage.setItem('music:library-layout', next) } catch {}
  }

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

          <div className="library-layout-toggle" role="group" aria-label="Playlist layout">
            <button type="button" className={layout === 'grid' ? 'is-active' : ''} onClick={() => changeLayout('grid')} aria-label="Grid view" aria-pressed={layout === 'grid'} title="Grid view">
              <Grid2X2 size={17} />
            </button>
            <button type="button" className={layout === 'list' ? 'is-active' : ''} onClick={() => changeLayout('list')} aria-label="List view" aria-pressed={layout === 'list'} title="List view">
              <List size={18} />
            </button>
          </div>

          <button type="button" className="library-new-btn" onClick={onCreatePlaylist}>
            <Plus size={16} />
            <span>New playlist</span>
          </button>
        </div>
      </header>

      <div className={`library-grid is-${layout}`}>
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

        {loading && likes.length === 0 && playlists.length === 0 ? (
          [1, 2, 3, 4].map((n) => (
            <div key={n} className="sk-card" aria-hidden="true">
              <div className="sk sk-box" />
              <div className="sk sk-line" />
            </div>
          ))
        ) : (
          filteredPlaylists.map((pl, idx) => (
            <article key={pl.id} className="library-card">
              <button
                type="button"
                className="library-card-cover-btn"
                onClick={() => onOpenPlaylist?.(pl.id)}
                aria-label={`Open ${pl.name}`}
              >
                {pl.cover ? (
                  <img
                    src={coverUrl(pl.cover, 250) || FALLBACK_COVER}
                    alt=""
                    width="200"
                    height="200"
                    loading={idx < 4 ? 'eager' : 'lazy'}
                    fetchpriority={idx === 0 ? 'high' : undefined}
                    decoding="async"
                    onError={handleImageError}
                  />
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
          ))
        )}
      </div>
    </section>
  )
}
