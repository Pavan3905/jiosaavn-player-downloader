import React from 'react'
import {
  Music2,
  Home,
  Search,
  Heart,
  Plus,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
  X
} from 'lucide-react'
import { FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export function Sidebar({
  collapsed = false,
  mobileOpen = false,
  onCloseMobile,
  onToggleCollapse,
  activeView = 'home', // 'home' | 'search' | 'liked' | 'custom' | 'collection'
  activeCollectionId = '',
  likesCount = 0,
  playlists = [],
  onGoHome,
  onFocusSearch,
  onOpenLiked,
  onOpenPlaylist,
  onCreatePlaylist
}) {
  const handleAction = (fn) => {
    fn?.()
    onCloseMobile?.()
  }

  return (
    <>
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`web-sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`}
        aria-label="Primary navigation"
      >
        <div className="sidebar-top">
          <button
            type="button"
            className="sidebar-brand"
            onClick={() => handleAction(onGoHome)}
            title="music home"
          >
            <span className="brand-dot"><Music2 size={16} /></span>
            {!collapsed && <span className="brand-text-always">music</span>}
          </button>

          <button
            type="button"
            className="sidebar-collapse-btn hide-on-mobile-nav"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>

          {mobileOpen && (
            <button
              type="button"
              className="sidebar-collapse-btn show-on-mobile-nav"
              onClick={onCloseMobile}
              aria-label="Close navigation"
            >
              <X size={17} />
            </button>
          )}
        </div>

        <nav className="sidebar-nav" aria-label="Main sections">
          <button
            type="button"
            className={`sidebar-nav-item ${activeView === 'home' ? 'active' : ''}`}
            onClick={() => handleAction(onGoHome)}
            title="Home"
          >
            <Home size={18} />
            {!collapsed && <span>Home</span>}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeView === 'search' ? 'active' : ''}`}
            onClick={() => handleAction(onFocusSearch)}
            title="Search (/)"
          >
            <Search size={18} />
            {!collapsed && <span>Search</span>}
          </button>
        </nav>

        <div className="sidebar-library">
          <div className="sidebar-lib-head">
            {!collapsed && <span className="sidebar-lib-title">Your Library</span>}
            <button
              type="button"
              className="sidebar-add-btn"
              onClick={() => handleAction(onCreatePlaylist)}
              title="New playlist"
              aria-label="Create new playlist"
            >
              <Plus size={16} />
            </button>
          </div>

          <div className="sidebar-lib-list">
            <button
              type="button"
              className={`sidebar-lib-row ${activeView === 'liked' ? 'active' : ''}`}
              onClick={() => handleAction(onOpenLiked)}
              title={`Liked Songs (${likesCount})`}
            >
              <span className="sidebar-lib-thumb is-liked">
                <Heart size={15} fill="currentColor" />
              </span>
              {!collapsed && (
                <span className="sidebar-lib-meta">
                  <strong>Liked Songs</strong>
                  <span>{likesCount} {likesCount === 1 ? 'song' : 'songs'}</span>
                </span>
              )}
            </button>

            {playlists.map((pl) => {
              const isActive = activeView === 'custom' && activeCollectionId === pl.id
              return (
                <button
                  key={pl.id}
                  type="button"
                  className={`sidebar-lib-row ${isActive ? 'active' : ''}`}
                  onClick={() => handleAction(() => onOpenPlaylist(pl.id))}
                  title={pl.name}
                >
                  <span className="sidebar-lib-thumb">
                    {pl.cover ? (
                      <img src={pl.cover || FALLBACK_COVER} alt="" onError={handleImageError} />
                    ) : (
                      <ListMusic size={15} />
                    )}
                  </span>
                  {!collapsed && (
                    <span className="sidebar-lib-meta">
                      <strong>{pl.name}</strong>
                      <span>Playlist · {pl.trackCount || 0}</span>
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </aside>

      <nav className="mobile-bottom-nav" aria-label="Quick navigation">
        <button type="button" className={`mobile-nav-item ${activeView === 'home' ? 'active' : ''}`} onClick={() => handleAction(onGoHome)}>
          <Home size={19} /><span>Home</span>
        </button>
        <button type="button" className={`mobile-nav-item ${activeView === 'search' ? 'active' : ''}`} onClick={() => handleAction(onFocusSearch)}>
          <Search size={19} /><span>Search</span>
        </button>
        <button type="button" className={`mobile-nav-item ${activeView === 'liked' ? 'active' : ''}`} onClick={() => handleAction(onOpenLiked)}>
          <Heart size={19} /><span>Liked</span>
        </button>
      </nav>
    </>
  )
}
