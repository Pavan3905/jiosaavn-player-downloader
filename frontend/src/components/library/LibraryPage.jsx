import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Grid2X2, Heart, List, ListMusic, Play, Plus, Search, X } from 'lucide-react'
import { coverUrl, FALLBACK_COVER, handleImageError } from '../../utils/helpers.js'
import '../../styles/library-history.css'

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
  const [filterOpen, setFilterOpen] = useState(false)
  const filterInputRef = useRef(null)
  const [layout, setLayout] = useState(() => {
    try { return localStorage.getItem('music:library-layout') === 'list' ? 'list' : 'grid' } catch { return 'grid' }
  })

  useEffect(() => {
    if (filterOpen) requestAnimationFrame(() => filterInputRef.current?.focus?.())
  }, [filterOpen])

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
    <section className="library-page" aria-label="Library">
      <header className="library-page-head">
        <h1>Library</h1>

        <div className="library-page-tools">
          <button
            type="button"
            className="library-filter-trigger"
            onClick={() => setFilterOpen((v) => !v)}
            aria-label="Filter playlists"
            aria-expanded={filterOpen}
          >
            <Search size={15} />
          </button>

          <div className={`library-filter-box ${filterOpen || filter ? 'is-open' : ''}`}>
            <Search size={14} />
            <input
              ref={filterInputRef}
              type="search"
              placeholder="Filter playlists"
              aria-label="Filter library playlists"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            {(filter || filterOpen) && (
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => {
                  setFilter('')
                  setFilterOpen(false)
                }}
                aria-label="Close library filter"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="library-action-group">
            <div className="library-layout-toggle" role="group" aria-label="Playlist layout">
              <button type="button" className={layout === 'grid' ? 'is-active' : ''} onClick={() => changeLayout('grid')} aria-label="Grid view" aria-pressed={layout === 'grid'} title="Grid view">
                <Grid2X2 size={16} />
              </button>
              <button type="button" className={layout === 'list' ? 'is-active' : ''} onClick={() => changeLayout('list')} aria-label="List view" aria-pressed={layout === 'list'} title="List view">
                <List size={17} />
              </button>
            </div>

            <button type="button" className="library-new-btn" onClick={onCreatePlaylist} aria-label="New playlist" title="New playlist">
              <Plus size={18} />
              <span className="library-new-text">New playlist</span>
            </button>
          </div>
        </div>
      </header>

      <div className={`library-grid is-${layout}`}>
        <article className="library-card is-liked-card">
          <button type="button" className="library-card-cover-btn" onClick={onOpenLiked} aria-label="Open Liked Songs">
            <div className="library-card-liked-art">
              <Heart size={36} fill="currentColor" />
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
              <Play size={15} fill="currentColor" />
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
                    <ListMusic size={32} />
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
                <Play size={15} fill="currentColor" />
              </button>
            </article>
          ))
        )}
      </div>
    </section>
  )
}
