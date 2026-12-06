import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Clock3, Disc3, Loader2, Play, Search, User, X } from 'lucide-react'
import { apiUrl, decodeHtmlEntities, FALLBACK_COVER, handleImageError, normalizeTrack } from '../../utils/helpers.js'

const RECENT_SEARCH_KEY = 'music:recent-searches'
const MAX_RECENT = 6

function loadRecentSearches() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((s) => typeof s === 'string' && s.trim()).slice(0, MAX_RECENT) : []
  } catch {
    return []
  }
}

export function GlobalSearch({
  value,
  onChange,
  onSubmitFullSearch,
  onSelectSong,
  onOpenCollection,
  onClear,
  isSearching = false,
  inputRef
}) {
  const wrapRef = useRef(null)
  const [recentSearches, setRecentSearches] = useState(loadRecentSearches)
  const [isOpen, setIsOpen] = useState(false)
  const [focused, setFocused] = useState(false)
  const [suggestions, setSuggestions] = useState(null)
  const [suggestLoading, setSuggestLoading] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const trimmed = (value || '').trim()

  const persistRecent = (nextList) => {
    setRecentSearches(nextList)
    try {
      localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(nextList))
    } catch {}
  }

  const rememberQuery = (q) => {
    const clean = (q || '').trim()
    if (!clean) return
    const next = [clean, ...recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT)
    persistRecent(next)
  }

  const removeRecentQuery = (q, e) => {
    e.stopPropagation()
    e.preventDefault()
    persistRecent(recentSearches.filter((x) => x !== q))
  }

  useEffect(() => {
    if (!trimmed) {
      setSuggestions(null)
      setSuggestLoading(false)
      return undefined
    }
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      setSuggestLoading(true)
      try {
        const res = await fetch(
          apiUrl(`/api/search/overview?query=${encodeURIComponent(trimmed)}&sort=smart`),
          { signal: ctrl.signal }
        )
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json()
        const d = json.data || {}
        setSuggestions({
          songs: (d.songs || []).map(normalizeTrack).filter(Boolean).slice(0, 3),
          artists: (d.artists || []).slice(0, 2),
          playlists: (d.playlists || []).slice(0, 2)
        })
      } catch (err) {
        if (err.name !== 'AbortError') setSuggestions({ songs: [], artists: [], playlists: [] })
      } finally {
        if (!ctrl.signal.aborted) setSuggestLoading(false)
      }
    }, 250)

    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [trimmed])

  useEffect(() => {
    if (!isOpen) return undefined
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setIsOpen(false)
        setActiveIndex(-1)
      }
    }
    document.addEventListener('pointerdown', onOutside)
    return () => document.removeEventListener('pointerdown', onOutside)
  }, [isOpen])

  const dropdownItems = useMemo(() => {
    if (!trimmed) {
      return recentSearches.map((q) => ({ kind: 'recent', id: q, label: q }))
    }
    if (!suggestions) return []
    return [
      ...suggestions.songs.map((track) => ({ kind: 'songs', id: track.id, track, label: track.name })),
      ...suggestions.artists.map((artist) => ({ kind: 'artists', id: artist.id, item: artist, label: decodeHtmlEntities(artist.name || artist.title) })),
      ...suggestions.playlists.map((pl) => ({ kind: 'playlists', id: pl.id, item: pl, label: decodeHtmlEntities(pl.name || pl.title) }))
    ]
  }, [trimmed, recentSearches, suggestions])

  const showPopover = isOpen && (
    (!trimmed && recentSearches.length > 0) ||
    (Boolean(trimmed) && (suggestLoading || dropdownItems.length > 0 || suggestions !== null))
  )

  const handleSelectOption = (opt) => {
    if (!opt) return
    setIsOpen(false)
    setActiveIndex(-1)
    if (opt.kind === 'recent') {
      rememberQuery(opt.label)
      onChange?.(opt.label)
      onSubmitFullSearch?.(opt.label)
    } else if (opt.kind === 'songs') {
      rememberQuery(opt.label)
      onSelectSong?.(opt.track)
    } else {
      rememberQuery(opt.label)
      onOpenCollection?.(opt.id, opt.kind)
    }
  }

  return (
    <div ref={wrapRef} className="global-search-wrap">
      <form
        className="search-field"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          if (activeIndex >= 0 && dropdownItems[activeIndex]) {
            handleSelectOption(dropdownItems[activeIndex])
            return
          }
          rememberQuery(trimmed)
          setIsOpen(false)
          setActiveIndex(-1)
          onSubmitFullSearch?.(trimmed)
        }}
      >
        {isSearching || suggestLoading ? (
          <Loader2 size={16} className="search-ico spin" />
        ) : (
          <Search size={16} className="search-ico" />
        )}

        <input
          ref={inputRef}
          id="global-search-input"
          type="search"
          className="search-input"
          placeholder="Search songs, artists, playlists"
          aria-label="Search songs, artists, playlists"
          role="combobox"
          aria-expanded={showPopover}
          aria-autocomplete="list"
          aria-controls={showPopover ? 'global-search-listbox' : undefined}
          value={value}
          onFocus={() => {
            setFocused(true)
            setIsOpen(true)
          }}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            onChange?.(e.target.value)
            setActiveIndex(-1)
            setIsOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && dropdownItems.length) {
              e.preventDefault()
              setIsOpen(true)
              setActiveIndex((i) => (i + 1) % dropdownItems.length)
            } else if (e.key === 'ArrowUp' && dropdownItems.length) {
              e.preventDefault()
              setIsOpen(true)
              setActiveIndex((i) => (i <= 0 ? dropdownItems.length - 1 : i - 1))
            } else if (e.key === 'Escape') {
              if (value) {
                onClear?.()
              } else {
                setIsOpen(false)
                inputRef?.current?.blur()
              }
            }
          }}
          autoComplete="off"
        />

        {value ? (
          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => {
              onClear?.()
              inputRef?.current?.focus()
            }}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        ) : !focused ? (
          <kbd className="kbd-hint" aria-hidden="true">/</kbd>
        ) : null}
      </form>

      {showPopover && (
        <div id="global-search-listbox" className="search-dropdown" role="listbox" aria-label="Search suggestions">
          {!trimmed ? (
            <>
              <div className="search-dropdown-head">
                <span>Recent searches</span>
                <button
                  type="button"
                  className="search-clear-all"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => persistRecent([])}
                >
                  Clear all
                </button>
              </div>
              {dropdownItems.map((opt, idx) => (
                <div
                  key={opt.id}
                  className={`search-suggest-row ${idx === activeIndex ? 'is-active' : ''}`}
                  role="option"
                  aria-selected={idx === activeIndex}
                >
                  <button
                    type="button"
                    className="search-suggest-main"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectOption(opt)}
                  >
                    <Clock3 size={15} />
                    <span>{opt.label}</span>
                  </button>
                  <button
                    type="button"
                    className="search-recent-remove"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => removeRecentQuery(opt.label, e)}
                    aria-label={`Remove ${opt.label} from recent searches`}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </>
          ) : suggestLoading && !suggestions ? (
            <div className="search-suggest-empty">
              <Loader2 size={15} className="spin" /> Searching...
            </div>
          ) : dropdownItems.length === 0 ? (
            <div className="search-suggest-empty">No suggestions for “{trimmed}”</div>
          ) : (
            <>
              {suggestions?.songs?.length > 0 && (
                <div className="search-suggest-group">
                  <div className="search-dropdown-head"><span>Songs</span></div>
                  {suggestions.songs.map((track) => {
                    const optionIdx = dropdownItems.findIndex((o) => o.kind === 'songs' && o.id === track.id)
                    return (
                      <button
                        key={track.id}
                        type="button"
                        role="option"
                        aria-selected={optionIdx === activeIndex}
                        className={`search-suggest-row is-media ${optionIdx === activeIndex ? 'is-active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectOption(dropdownItems[optionIdx])}
                      >
                        <img src={track.image || FALLBACK_COVER} alt="" className="search-suggest-thumb" onError={handleImageError} />
                        <span className="search-suggest-meta">
                          <strong>{track.name}</strong>
                          <span>{track.artist}</span>
                        </span>
                        <Play size={14} className="search-suggest-play" fill="currentColor" />
                      </button>
                    )
                  })}
                </div>
              )}

              {suggestions?.artists?.length > 0 && (
                <div className="search-suggest-group">
                  <div className="search-dropdown-head"><span>Artists</span></div>
                  {suggestions.artists.map((artist) => {
                    const optionIdx = dropdownItems.findIndex((o) => o.kind === 'artists' && o.id === artist.id)
                    const img = (Array.isArray(artist.image) && artist.image.at(-1)?.url) || artist.image || ''
                    return (
                      <button
                        key={artist.id}
                        type="button"
                        role="option"
                        aria-selected={optionIdx === activeIndex}
                        className={`search-suggest-row is-media ${optionIdx === activeIndex ? 'is-active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectOption(dropdownItems[optionIdx])}
                      >
                        {img ? (
                          <img src={img} alt="" className="search-suggest-thumb is-round" onError={handleImageError} />
                        ) : (
                          <span className="search-suggest-fallback is-round"><User size={15} /></span>
                        )}
                        <span className="search-suggest-meta">
                          <strong>{decodeHtmlEntities(artist.name || artist.title)}</strong>
                          <span>Artist</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {suggestions?.playlists?.length > 0 && (
                <div className="search-suggest-group">
                  <div className="search-dropdown-head"><span>Playlists</span></div>
                  {suggestions.playlists.map((pl) => {
                    const optionIdx = dropdownItems.findIndex((o) => o.kind === 'playlists' && o.id === pl.id)
                    const img = (Array.isArray(pl.image) && pl.image.at(-1)?.url) || pl.image || ''
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        role="option"
                        aria-selected={optionIdx === activeIndex}
                        className={`search-suggest-row is-media ${optionIdx === activeIndex ? 'is-active' : ''}`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectOption(dropdownItems[optionIdx])}
                      >
                        {img ? (
                          <img src={img} alt="" className="search-suggest-thumb" onError={handleImageError} />
                        ) : (
                          <span className="search-suggest-fallback"><Disc3 size={15} /></span>
                        )}
                        <span className="search-suggest-meta">
                          <strong>{decodeHtmlEntities(pl.name || pl.title)}</strong>
                          <span>Playlist</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              <button
                type="button"
                className="search-view-all-btn"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  rememberQuery(trimmed)
                  setIsOpen(false)
                  onSubmitFullSearch?.(trimmed)
                }}
              >
                See all results for “{trimmed}”
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
