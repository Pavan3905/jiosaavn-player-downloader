import React from 'react'
import { Music2, Search, Sun, Moon, X, Loader2 } from 'lucide-react'

export function Header({
  searchInputValue,
  onSearchChange,
  onSearchSubmit,
  onSearchClear,
  isSearching = false,
  theme,
  onToggleTheme,
  searchInputRef
}) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button type="button" className="brand" onClick={onSearchClear} aria-label="serein home">
          <span className="brand-dot"><Music2 size={16} /></span>
          <span className="brand-text">serein</span>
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

        <button
          type="button"
          className="theme-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </div>
    </header>
  )
}
