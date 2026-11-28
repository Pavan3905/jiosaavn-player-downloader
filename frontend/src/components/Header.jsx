import React from 'react'
import { Music2, Search, Sun, Moon, X, Loader2, User } from 'lucide-react'

export function Header({
  searchInputValue,
  onSearchChange,
  onSearchSubmit,
  onSearchClear,
  isSearching = false,
  theme,
  onToggleTheme,
  searchInputRef,
  user = null,
  onOpenAccount
}) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button type="button" className="brand" onClick={onSearchClear} aria-label="music home">
          <span className="brand-dot"><Music2 size={16} /></span>
          <span className="brand-text">music</span>
        </button>

        <form
          className="search-field"
          onSubmit={(e) => {
            e.preventDefault()
            onSearchSubmit()
          }}
        >
          {isSearching ? (
            <Loader2 size={16} className="search-ico spin" />
          ) : (
            <Search size={16} className="search-ico" />
          )}
          <input
            ref={searchInputRef}
            id="search-query"
            name="q"
            type="search"
            className="search-input"
            placeholder="Search songs, albums, artists, playlists..."
            aria-label="Search songs, albums, artists, or playlists"
            value={searchInputValue}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') searchInputRef.current?.blur()
            }}
            autoComplete="off"
          />
          {searchInputValue ? (
            <button type="button" className="icon-btn-sm" onClick={onSearchClear} aria-label="Clear search">
              <X size={15} />
            </button>
          ) : (
            <kbd className="kbd-hint">/</kbd>
          )}
        </form>

        <div className="topbar-actions">
          <button
            type="button"
            className="theme-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          {onOpenAccount && (
            <button
              type="button"
              className={`account-btn ${user ? 'is-signed-in' : ''}`}
              onClick={onOpenAccount}
              title={user ? (user.displayName || user.email || 'Account') : 'Sign in'}
              aria-label={user ? 'Open account' : 'Sign in'}
            >
              {user?.photoURL ? (
                <img src={user.photoURL} alt={user.displayName || 'Account'} className="account-btn-avatar" />
              ) : user ? (
                <span className="account-btn-initial">
                  {(user.displayName || user.email || 'U').trim().charAt(0).toUpperCase()}
                </span>
              ) : (
                <User size={16} />
              )}
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
