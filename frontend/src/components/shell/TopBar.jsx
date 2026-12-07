import React from 'react'
import { ChevronLeft, Music2, Search } from 'lucide-react'
import { GlobalSearch } from './GlobalSearch.jsx'
import { ProfileMenu } from './ProfileMenu.jsx'

export function TopBar({
  isScrolled = false,
  pageTitle = 'Home',
  canGoBack = false,
  onGoBack,
  onOpenMobileSearch,
  mobileSearchActive = false,
  mobileSearchLabel = 'Search music',
  searchInputValue,
  onSearchChange,
  onSearchSubmit,
  onSelectSongSuggestion,
  onOpenCollection,
  onSearchClear,
  isSearching = false,
  searchInputRef,
  user = null,
  themePreference = 'system',
  onSelectTheme,
  likesCount = 0,
  playlistsCount = 0,
  historyCount = 0,
  onOpenShortcuts,
  onSignOut
}) {
  return (
    <header className={`shell-topbar ${isScrolled ? 'is-scrolled' : ''}`}>
      <div className="topbar-inner">
        <div className="topbar-left">
          {canGoBack && onGoBack ? (
            <button
              type="button"
              className="topbar-icon-btn"
              onClick={onGoBack}
              aria-label="Back"
              title="Back"
            >
              <ChevronLeft size={19} />
            </button>
          ) : null}

          <div className="topbar-mobile-brand">
            <span className="brand-badge is-sm"><Music2 size={14} /></span>
            <span className="topbar-mobile-title">{pageTitle}</span>
          </div>
        </div>

        <div className="topbar-desktop-search">
          <GlobalSearch
            value={searchInputValue}
            onChange={onSearchChange}
            onSubmitFullSearch={onSearchSubmit}
            onSelectSong={onSelectSongSuggestion}
            onOpenCollection={onOpenCollection}
            onClear={onSearchClear}
            isSearching={isSearching}
            inputRef={searchInputRef}
          />
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className={`topbar-mobile-search-btn ${mobileSearchActive ? 'is-active' : ''}`}
            onClick={onOpenMobileSearch}
            aria-label={mobileSearchLabel}
            aria-pressed={mobileSearchLabel !== 'Search music' ? mobileSearchActive : undefined}
            title={mobileSearchLabel}
          >
            <Search size={20} />
          </button>
          <ProfileMenu
            user={user}
            themePreference={themePreference}
            onSelectTheme={onSelectTheme}
            likesCount={likesCount}
            playlistsCount={playlistsCount}
            historyCount={historyCount}
            onOpenShortcuts={onOpenShortcuts}
            onSignOut={onSignOut}
          />
        </div>
      </div>
    </header>
  )
}
