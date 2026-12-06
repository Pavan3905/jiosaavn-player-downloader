import React, { useMemo, useState } from 'react'
import {
  Clock3,
  Heart,
  Home,
  Library,
  ListMusic,
  Music2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search
} from 'lucide-react'
import { FALLBACK_COVER, handleImageError } from '../../utils/helpers.js'

const NAV_ITEMS = [
  { id: 'home', label: 'Home', Icon: Home, shortcut: 'G H' },
  { id: 'search', label: 'Search', Icon: Search, shortcut: '/' },
  { id: 'library', label: 'Library', Icon: Library },
  { id: 'history', label: 'History', Icon: Clock3, shortcut: 'G Y' }
]

export function Sidebar({
  collapsed = false,
  onToggleCollapse,
  activeRoute = 'home', // 'home' | 'search' | 'library' | 'history' | 'liked' | 'custom' | 'collection'
  activeCollectionId = '',
  likesCount = 0,
  playlists = [],
  onNavigateRoute,
  onOpenLiked,
  onOpenPlaylist,
  onCreatePlaylist
}) {
  const [filterText, setFilterText] = useState('')

  const filteredPlaylists = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    if (!q) return playlists
    return playlists.filter((pl) => (pl.name || '').toLowerCase().includes(q))
  }, [playlists, filterText])

  return (
    <>
      <aside
        className={`shell-sidebar ${collapsed ? 'is-collapsed' : ''}`}
        aria-label="Primary sidebar"
      >
        <div className="sidebar-brand-row">
          <button
            type="button"
            className="sidebar-brand-btn"
            onClick={() => onNavigateRoute?.('home')}
            title="Home"
            aria-label="music home"
          >
            <span className="brand-badge">
              <Music2 size={17} />
            </span>
            {!collapsed && <span className="brand-wordmark">music</span>}
          </button>

          <button
            type="button"
            className="sidebar-toggle-btn"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        <nav className="sidebar-primary-nav" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ id, label, Icon, shortcut }) => {
            const isActive =
              activeRoute === id ||
              (id === 'library' && (activeRoute === 'liked' || activeRoute === 'custom'))
            return (
              <button
                key={id}
                type="button"
                className={`sidebar-nav-link ${isActive ? 'is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onNavigateRoute?.(id)}
                title={collapsed ? label : shortcut ? `${label} (${shortcut})` : label}
              >
                <Icon size={19} strokeWidth={1.85} />
                {!collapsed && <span className="sidebar-nav-label">{label}</span>}
              </button>
            )
          })}
        </nav>

        <div className="sidebar-divider" role="separator" />

        <section className="sidebar-library-section" aria-label="Your Library">
          <div className="sidebar-library-head">
            {!collapsed && <span className="sidebar-section-label">Your Library</span>}
            <button
              type="button"
              className="sidebar-icon-action"
              onClick={() => onCreatePlaylist?.()}
              aria-label="Create playlist"
              title="Create playlist"
            >
              <Plus size={16} />
            </button>
          </div>

          {!collapsed && playlists.length > 3 && (
            <div className="sidebar-filter-wrap">
              <input
                type="search"
                className="sidebar-filter-input"
                placeholder="Filter playlists"
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                aria-label="Filter playlists"
              />
            </div>
          )}

          <div className="sidebar-library-scroll">
            <button
              type="button"
              className={`sidebar-library-item ${activeRoute === 'liked' ? 'is-active' : ''}`}
              aria-current={activeRoute === 'liked' ? 'page' : undefined}
              onClick={() => onOpenLiked?.()}
              title={`Liked Songs (${likesCount})`}
            >
              <span className="sidebar-item-thumb is-liked">
                <Heart size={15} fill="currentColor" />
              </span>
              {!collapsed && (
                <span className="sidebar-item-meta">
                  <strong>Liked Songs</strong>
                  <span>{likesCount} {likesCount === 1 ? 'song' : 'songs'}</span>
                </span>
              )}
            </button>

            {filteredPlaylists.map((pl) => {
              const isActive = activeRoute === 'custom' && activeCollectionId === pl.id
              return (
                <button
                  key={pl.id}
                  type="button"
                  className={`sidebar-library-item ${isActive ? 'is-active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => onOpenPlaylist?.(pl.id)}
                  title={pl.name}
                >
                  <span className="sidebar-item-thumb">
                    {pl.cover ? (
                      <img src={pl.cover || FALLBACK_COVER} alt="" loading="lazy" decoding="async" onError={handleImageError} />
                    ) : (
                      <ListMusic size={15} />
                    )}
                  </span>
                  {!collapsed && (
                    <span className="sidebar-item-meta">
                      <strong>{pl.name}</strong>
                      <span>{pl.trackCount || 0} {pl.trackCount === 1 ? 'track' : 'tracks'}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </section>
      </aside>

      <nav className="mobile-tab-bar" aria-label="Bottom navigation">
        {NAV_ITEMS.filter(({ id }) => id !== 'search').map(({ id, label, Icon }) => {
          const isActive =
            activeRoute === id ||
            (id === 'library' && (activeRoute === 'liked' || activeRoute === 'custom'))
          return (
            <button
              key={id}
              type="button"
              className={`mobile-tab-btn ${isActive ? 'is-active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onNavigateRoute?.(id)}
            >
              <Icon size={20} strokeWidth={1.85} />
              <span>{label}</span>
            </button>
          )
        })}
      </nav>
    </>
  )
}
