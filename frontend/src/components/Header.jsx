import React from 'react'
import { Search, Sun, Moon, X, Loader2, User, Menu, ChevronLeft } from 'lucide-react'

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
  onOpenAccount,
  onOpenMobileNav,
  canGoBack = false,
  onGoBack
}) {
  const firstName = (user?.displayName || user?.email?.split('@')[0] || 'Account').trim().split(/\s+/)[0]

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <div className="topbar-left">
          {onOpenMobileNav && (
            <button
              type="button"
              className="topbar-icon-btn show-mobile-nav"
              onClick={onOpenMobileNav}
              aria-label="Open navigation menu"
              title="Menu"
            >
              <Menu size={18} />
            </button>
          )}

          {canGoBack && onGoBack && (
            <button
              type="button"
              className="topbar-icon-btn"
              onClick={onGoBack}
              aria-label="Back"
              title="Back"
            >
              <ChevronLeft size={18} />
            </button>
          )}

          <form
            className="search-field"
            onSubmit={(e) => {
              e.preventDefault()
              onSearchSubmit()
            }}
          >
            {isSearching ? (
              <Loader2 size={15} className="search-ico spin" />
            ) : (
              <Search size={15} className="search-ico" />
            )}
            <input
              ref={searchInputRef}
              id="search-query"
              name="q"
              type="search"
              className="search-input"
              placeholder="What do you want to listen to?"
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
                <X size={14} />
              </button>
            ) : (
              <kbd className="kbd-hint">/</kbd>
            )}
          </form>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="theme-btn"
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {onOpenAccount && (
            <button
              type="button"
              className={`profile-pill ${user ? 'is-signed-in' : ''}`}
              onClick={onOpenAccount}
              title={user ? (user.displayName || user.email || 'Account') : 'Account'}
              aria-label="Open account"
            >
              <span className="profile-pill-avatar">
                {user?.photoURL ? (
                  <img src={user.photoURL} alt="" />
                ) : user ? (
                  <span>{(user.displayName || user.email || 'U').trim().charAt(0).toUpperCase()}</span>
                ) : (
                  <User size={15} />
                )}
              </span>
              {user && <span className="profile-pill-name">{firstName}</span>}
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
