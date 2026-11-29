import React, { useMemo, useState } from 'react'
import { Search, Sun, Moon, X, Loader2, User, Menu, ChevronLeft, Clock3, Trash2 } from 'lucide-react'

export function Header({
  searchInputValue,
  onSearchChange,
  onSearchSubmit,
  onSelectRecent,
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
  const [recentSearches, setRecentSearches] = useState([])
  const [recentOpen, setRecentOpen] = useState(false)
  const [activeRecentIndex, setActiveRecentIndex] = useState(-1)
  const filteredRecentSearches = useMemo(() => {
    const query = searchInputValue.trim().toLocaleLowerCase()
    return recentSearches.filter((item) => !query || item.toLocaleLowerCase().includes(query))
  }, [recentSearches, searchInputValue])
  const showRecentSearches = recentOpen && filteredRecentSearches.length > 0

  const rememberSearch = (value = searchInputValue) => {
    const query = value.trim()
    if (!query) return
    setRecentSearches((previous) => [
      query,
      ...previous.filter((item) => item.toLocaleLowerCase() !== query.toLocaleLowerCase())
    ].slice(0, 5))
  }

  const selectRecentSearch = (query) => {
    rememberSearch(query)
    setRecentOpen(false)
    setActiveRecentIndex(-1)
    onSelectRecent?.(query)
  }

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
              rememberSearch()
              setRecentOpen(false)
              setActiveRecentIndex(-1)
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
              placeholder="Search music"
              aria-label="Search songs, albums, artists, or playlists"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={showRecentSearches}
              aria-controls={showRecentSearches ? 'search-recent-options' : undefined}
              aria-activedescendant={
                showRecentSearches && activeRecentIndex >= 0
                  ? `search-recent-${activeRecentIndex}`
                  : undefined
              }
              value={searchInputValue}
              onFocus={() => setRecentOpen(true)}
              onBlur={() => {
                rememberSearch()
                setRecentOpen(false)
                setActiveRecentIndex(-1)
              }}
              onChange={(e) => {
                onSearchChange(e.target.value)
                setActiveRecentIndex(-1)
                setRecentOpen(true)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' && filteredRecentSearches.length) {
                  e.preventDefault()
                  setRecentOpen(true)
                  setActiveRecentIndex((index) => (index + 1) % filteredRecentSearches.length)
                } else if (e.key === 'ArrowUp' && filteredRecentSearches.length) {
                  e.preventDefault()
                  setRecentOpen(true)
                  setActiveRecentIndex((index) => (
                    index <= 0 ? filteredRecentSearches.length - 1 : index - 1
                  ))
                } else if (e.key === 'Enter' && activeRecentIndex >= 0 && filteredRecentSearches[activeRecentIndex]) {
                  e.preventDefault()
                  selectRecentSearch(filteredRecentSearches[activeRecentIndex])
                } else if (e.key === 'Escape') {
                  if (recentOpen) {
                    setRecentOpen(false)
                    setActiveRecentIndex(-1)
                  } else {
                    searchInputRef.current?.blur()
                  }
                }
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
            {showRecentSearches && (
              <div className="search-recent-popover">
                <div className="search-recent-heading">
                  <span>Recent searches</span>
                  <button
                    type="button"
                    className="search-recent-clear"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setRecentSearches([])
                      setActiveRecentIndex(-1)
                    }}
                    aria-label="Clear recent searches"
                  >
                    <Trash2 size={13} />
                    <span>Clear</span>
                  </button>
                </div>
                <div id="search-recent-options" role="listbox" aria-label="Recent searches">
                  {filteredRecentSearches.map((query, index) => (
                    <button
                      key={query}
                      id={`search-recent-${index}`}
                      type="button"
                      role="option"
                      aria-selected={index === activeRecentIndex}
                      className={`search-recent-option ${index === activeRecentIndex ? 'active' : ''}`}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveRecentIndex(index)}
                      onClick={() => selectRecentSearch(query)}
                    >
                      <Clock3 size={14} />
                      <span>{query}</span>
                    </button>
                  ))}
                </div>
              </div>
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
