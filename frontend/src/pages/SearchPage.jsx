import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Clock3, Loader2, Search, X } from 'lucide-react'
import { PlaylistCard } from '../components/home/PlaylistCard.jsx'
import { TrackRow } from '../components/TrackRow.jsx'
import { HOME_LANGS, useRouterContext } from '../state/RouterContext.jsx'
import { useLibraryContext } from '../state/LibraryContext.jsx'
import { usePlaybackContext } from '../state/PlaybackContext.jsx'
import { useVirtualList } from '../hooks/useVirtualList.js'
import { peekQueryCache, writeQueryCache } from '../lib/queryCache.js'
import { apiUrl, decodeHtmlEntities, dedupeMediaItems, FALLBACK_COVER, handleImageError, normalizeTrack } from '../utils/helpers.js'
import '../styles/search.css'

const RECENT_SEARCH_KEY = 'music:recent-searches'
const SEARCH_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' }
]
const QUICK_TOPICS = [...HOME_LANGS.filter((l) => l !== 'All'), 'Workout', 'Acoustic', '90s Hits']

function readRecentQueries() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter((s) => typeof s === 'string' && s.trim()).slice(0, 6) : []
  } catch {
    return []
  }
}

export function SearchPage() {
  const {
    searchInput,
    setSearchInput,
    searchQuery,
    setSearchQuery,
    searchType,
    setSearchType,
    songSort,
    setSongSort,
    mobileSearchInputRef,
    openCollection,
    syncUrl
  } = useRouterContext()
  const { library, openPlaylistPicker, downloadingIds, downloadedIds, handleDownload } = useLibraryContext()
  const {
    displayTrack,
    displayPlaying,
    player,
    startQueue,
    togglePlayback,
    addToPlaybackQueue,
    playNextInPlaybackQueue,
    playCollectionQuick
  } = usePlaybackContext()

  const abortRef = useRef(null)
  const loadingMoreRef = useRef(false)
  const sentinelRef = useRef(null)
  const songListRef = useRef(null)
  const lastSearchSigRef = useRef('')

  const [recentQueries, setRecentQueries] = useState(readRecentQueries)
  const [overview, setOverview] = useState(null)
  const [tracks, setTracks] = useState([])
  const [cards, setCards] = useState([])
  const [page, setPage] = useState(0)
  const [totalResults, setTotalResults] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isSearching, setIsSearching] = useState(false)
  const [loadError, setLoadError] = useState('')

  const saveRecent = useCallback((q) => {
    const clean = (q || '').trim()
    if (!clean) return
    setRecentQueries((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6)
      try { localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next)) } catch {}
      return next
    })
  }, [])

  const runSearch = useCallback(async (query, pageNum = 0, append = false, category = searchType, sortMode = songSort) => {
    const trimmed = (query || '').trim()
    if (!trimmed) {
      setOverview(null)
      setTracks([])
      setCards([])
      setTotalResults(0)
      setHasMore(false)
      setLoadError('')
      setIsLoading(false)
      setIsSearching(false)
      syncUrl({ nextRoute: 'search', q: '', type: category })
      return
    }
    syncUrl({ nextRoute: 'search', q: trimmed, type: category })
    setLoadError('')

    const cacheKey = `search:${category}:${sortMode}:${trimmed.toLowerCase()}:p${pageNum}`
    if (!append) {
      const cached = peekQueryCache(cacheKey)
      if (cached) {
        if (category === 'all') {
          setOverview(cached)
          setTracks([])
          setCards([])
          setHasMore(false)
        } else {
          setOverview(null)
          setPage(0)
          setTotalResults(cached.total)
          setHasMore(cached.hasMore)
          if (category === 'songs') { setCards([]); setTracks(cached.items) }
          else { setTracks([]); setCards(cached.items) }
        }
        setIsLoading(false)
        setIsSearching(false)
        return
      }
      abortRef.current?.abort()
      abortRef.current = new AbortController()
      setIsSearching(true)
      setIsLoading(true)
      setOverview(null)
      setTracks([])
      setCards([])
      setTotalResults(0)
      setHasMore(false)
    } else {
      loadingMoreRef.current = true
    }

    const ctrl = abortRef.current
    try {
      if (category === 'all') {
        const res = await fetch(apiUrl(`/api/search/overview?query=${encodeURIComponent(trimmed)}&sort=${sortMode}`), { signal: ctrl?.signal })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json()
        if (ctrl?.signal.aborted) return
        const d = json.data || {}
        const top = d.topResult
          ? (d.topResult._kind === 'songs' ? { ...(normalizeTrack(d.topResult) || d.topResult), _kind: 'songs' } : d.topResult)
          : null
        const packed = {
          topResult: top,
          songs: dedupeMediaItems((d.songs || []).map(normalizeTrack).filter(Boolean), 'songs'),
          albums: dedupeMediaItems(d.albums || [], 'albums'),
          artists: dedupeMediaItems(d.artists || [], 'artists'),
          playlists: dedupeMediaItems(d.playlists || [], 'playlists'),
          totals: d.totals || {}
        }
        writeQueryCache(cacheKey, packed)
        setOverview(packed)
        setTracks([])
        setCards([])
        setHasMore(false)
        return
      }

      const sortParam = category === 'songs' ? `&sort=${sortMode}` : ''
      const res = await fetch(
        apiUrl(`/api/search/${category}?query=${encodeURIComponent(trimmed)}&page=${pageNum}&limit=25${sortParam}`),
        { signal: ctrl?.signal }
      )
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      const raw = json.data?.results || []
      const normalized = category === 'songs' ? raw.map(normalizeTrack).filter(Boolean) : raw
      const total = Number(json.data?.total) || 0
      if (ctrl?.signal.aborted) return
      const more = normalized.length > 0 && (total > (pageNum + 1) * 25 || normalized.length === 25)
      if (!append) writeQueryCache(cacheKey, { items: dedupeMediaItems(normalized, category), total, hasMore: more })

      setOverview(null)
      setPage(pageNum)
      setTotalResults(total)
      setHasMore(more)
      if (category === 'songs') {
        setCards([])
        setTracks((prev) => (append ? dedupeMediaItems([...prev, ...normalized], 'songs') : dedupeMediaItems(normalized, 'songs')))
      } else {
        setTracks([])
        setCards((prev) => (append ? dedupeMediaItems([...prev, ...normalized], category) : dedupeMediaItems(normalized, category)))
      }
    } catch (err) {
      if (err.name !== 'AbortError' && !append) setLoadError('Could not load search results.')
    } finally {
      if (abortRef.current === ctrl) {
        setIsLoading(false)
        setIsSearching(false)
      }
      loadingMoreRef.current = false
    }
  }, [searchType, songSort, syncUrl])

  useEffect(() => {
    const cleanQ = searchQuery.trim()
    const sig = `${cleanQ}|${searchType}|${songSort}`
    if (sig === lastSearchSigRef.current) return undefined
    lastSearchSigRef.current = sig
    if (cleanQ) runSearch(cleanQ, 0, false, searchType, songSort)
    return undefined
  }, [searchQuery, searchType, songSort, runSearch])

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === searchQuery.trim()) return undefined
    const timer = setTimeout(() => {
      const nextSig = `${trimmed}|${searchType}|${songSort}`
      lastSearchSigRef.current = nextSig
      setSearchQuery(trimmed)
      runSearch(trimmed, 0, false, searchType, songSort)
    }, trimmed ? 250 : 0)
    return () => clearTimeout(timer)
  }, [searchInput, searchQuery, searchType, songSort, runSearch, setSearchQuery])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return undefined
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isLoading && !loadingMoreRef.current && hasMore && searchType !== 'all') {
          runSearch(searchQuery, page + 1, true, searchType, songSort)
        }
      },
      { rootMargin: '450px' }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasMore, isLoading, page, runSearch, searchQuery, searchType, songSort])

  const songWindow = useVirtualList({
    items: tracks,
    itemHeight: 60,
    threshold: 60,
    mode: 'window',
    containerRef: songListRef
  })

  const topResult = overview?.topResult || null
  const overviewEmpty = overview && !overview.topResult && !overview.songs.length && !overview.albums.length && !overview.artists.length && !overview.playlists.length

  const pickQuickTerm = (term, cat = 'all') => {
    saveRecent(term)
    setSearchInput(term)
    setSearchQuery(term)
    setSearchType(cat)
    runSearch(term, 0, false, cat, songSort)
  }

  return (
    <section className="search-page" aria-label="Search music">
      <form
        className="mobile-search-entry"
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          const q = searchInput.trim()
          if (q) {
            saveRecent(q)
            setSearchQuery(q)
            runSearch(q, 0, false, searchType, songSort)
          }
        }}
      >
        <Search size={17} aria-hidden="true" />
        <input
          ref={mobileSearchInputRef}
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Search songs, artists, playlists"
          aria-label="Search songs, artists, playlists"
          enterKeyHint="search"
        />
        {isSearching ? (
          <Loader2 size={16} className="spin" aria-label="Searching" />
        ) : searchInput ? (
          <button
            type="button"
            className="icon-btn-sm"
            onClick={() => {
              setSearchInput('')
              setSearchQuery('')
              runSearch('', 0, false, searchType, songSort)
            }}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        ) : null}
      </form>

      {Boolean(searchQuery.trim()) ? (
        <div className="search-controls-row">
          <nav className="cat-tabs" role="tablist" aria-label="Search filter">
            {SEARCH_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={searchType === c.id}
                className={`cat-tab ${searchType === c.id ? 'active' : ''}`}
                onClick={() => {
                  setSearchType(c.id)
                  runSearch(searchQuery, 0, false, c.id, songSort)
                }}
              >
                {c.label}
              </button>
            ))}
          </nav>

          {(searchType === 'all' || searchType === 'songs') && (
            <div className="sort-pills" role="group" aria-label="Sort songs">
              {[{ id: 'smart', label: 'Best' }, { id: 'latest', label: 'Latest' }].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`sort-pill ${songSort === opt.id ? 'active' : ''}`}
                  onClick={() => {
                    setSongSort(opt.id)
                    runSearch(searchQuery, 0, false, searchType, opt.id)
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="search-browse-empty">
          {recentQueries.length > 0 && (
            <div className="search-browse-group">
              <div className="search-browse-head">
                <h2>Recent searches</h2>
                <button
                  type="button"
                  className="search-clear-all"
                  onClick={() => {
                    setRecentQueries([])
                    try { localStorage.removeItem(RECENT_SEARCH_KEY) } catch {}
                  }}
                >
                  Clear
                </button>
              </div>
              <div className="search-pill-cloud">
                {recentQueries.map((q) => (
                  <button key={q} type="button" className="search-quick-chip" onClick={() => pickQuickTerm(q)}>
                    <Clock3 size={13} aria-hidden="true" />
                    <span>{q}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="search-browse-group">
            <div className="search-browse-head">
              <h2>Explore by language &amp; mood</h2>
            </div>
            <div className="search-pill-cloud">
              {QUICK_TOPICS.map((topic) => (
                <button key={topic} type="button" className="search-quick-chip" onClick={() => pickQuickTerm(topic, 'playlists')}>
                  {topic}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {Boolean(searchQuery.trim()) && overview && searchType === 'all' && !overviewEmpty && (
        <div className="search-overview">
          <div className="overview-top">
            {topResult && (
              <section className="top-result-sec">
                <h2>Top result</h2>
                <div
                  className="top-result-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (topResult._kind === 'songs') startQueue([topResult], 0, { type: 'search', id: searchQuery.trim(), name: `Search · ${searchQuery.trim()}` })
                    else openCollection(topResult.id, topResult._kind)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      if (topResult._kind === 'songs') startQueue([topResult], 0, { type: 'search', id: searchQuery.trim(), name: `Search · ${searchQuery.trim()}` })
                      else openCollection(topResult.id, topResult._kind)
                    }
                  }}
                >
                  <img
                    src={(Array.isArray(topResult.image) && topResult.image.at(-1)?.url) || topResult.image || FALLBACK_COVER}
                    alt=""
                    className={`top-result-img ${topResult._kind === 'artists' ? 'round' : ''}`}
                    onError={handleImageError}
                  />
                  <div className="top-result-title">{decodeHtmlEntities(topResult.name || topResult.title)}</div>
                  <div className="top-result-sub">
                    <span>{decodeHtmlEntities(topResult.artist || topResult.subtitle || '')}</span>
                    <span className="top-result-badge">{topResult._kind.slice(0, -1)}</span>
                  </div>
                </div>
              </section>
            )}

            {overview.songs.length > 0 && (
              <section className="top-songs-sec">
                <div className="sec-head">
                  <h2>Songs</h2>
                  <button type="button" className="see-all-btn" onClick={() => { setSearchType('songs'); runSearch(searchQuery, 0, false, 'songs', songSort) }}>
                    See all
                  </button>
                </div>
                <div className="track-list compact">
                  {overview.songs.map((track, idx) => (
                    <TrackRow
                      key={track.id}
                      track={track}
                      index={idx}
                      hideAlbum
                      isCurrent={displayTrack?.id === track.id}
                      isPlaying={displayPlaying}
                      isBuffering={player.isBuffering}
                      onPlay={(t) => {
                        if (displayTrack?.id === t.id) togglePlayback()
                        else startQueue([t], 0, { type: 'search', id: searchQuery.trim(), name: `Search · ${searchQuery.trim()}` })
                      }}
                      onAddToQueue={addToPlaybackQueue}
                      onPlayNextInQueue={playNextInPlaybackQueue}
                      onDownload={handleDownload}
                      onAlbumClick={(id) => openCollection(id, 'albums')}
                      isDownloading={downloadingIds.has(track.id)}
                      isDownloaded={downloadedIds.has(track.id)}
                      isLiked={library.likedIds.has(track.id)}
                      onToggleLike={library.toggleLike}
                      onAddToPlaylist={openPlaylistPicker}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>

          {overview.albums.length > 0 && (
            <section className="overview-shelf">
              <div className="sec-head">
                <h2>Albums</h2>
                <button type="button" className="see-all-btn" onClick={() => { setSearchType('albums'); runSearch(searchQuery, 0, false, 'albums', songSort) }}>See all</button>
              </div>
              <div className="home-shelf-rail">
                {overview.albums.map((item) => <PlaylistCard key={item.id} item={item} type="albums" onClick={openCollection} onQuickPlay={playCollectionQuick} />)}
              </div>
            </section>
          )}

          {overview.artists.length > 0 && (
            <section className="overview-shelf">
              <div className="sec-head">
                <h2>Artists</h2>
                <button type="button" className="see-all-btn" onClick={() => { setSearchType('artists'); runSearch(searchQuery, 0, false, 'artists', songSort) }}>See all</button>
              </div>
              <div className="home-shelf-rail">
                {overview.artists.map((item) => <PlaylistCard key={item.id} item={item} type="artists" onClick={openCollection} />)}
              </div>
            </section>
          )}

          {overview.playlists.length > 0 && (
            <section className="overview-shelf">
              <div className="sec-head">
                <h2>Playlists</h2>
                <button type="button" className="see-all-btn" onClick={() => { setSearchType('playlists'); runSearch(searchQuery, 0, false, 'playlists', songSort) }}>See all</button>
              </div>
              <div className="home-shelf-rail">
                {overview.playlists.map((item) => <PlaylistCard key={item.id} item={item} type="playlists" onClick={openCollection} onQuickPlay={playCollectionQuick} />)}
              </div>
            </section>
          )}
        </div>
      )}

      {searchQuery.trim() && searchType !== 'all' && (
        <div className="results-head">
          <h2>“{searchQuery.trim()}”</h2>
          {!isLoading && totalResults > 0 && <span>{totalResults.toLocaleString()} results</span>}
        </div>
      )}

      {searchQuery.trim() && searchType === 'songs' && tracks.length > 0 && (
        <div ref={songListRef} className="track-list">
          {songWindow.offsetTop > 0 && <div style={{ height: songWindow.offsetTop }} aria-hidden="true" />}
          {songWindow.visibleItems.map((track, localIdx) => {
            const idx = songWindow.startIndex + localIdx
            return (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                isCurrent={displayTrack?.id === track.id}
                isPlaying={displayPlaying}
                isBuffering={player.isBuffering}
                onPlay={(t) => {
                  if (displayTrack?.id === t.id) togglePlayback()
                  else startQueue([t], 0, { type: 'search', id: searchQuery.trim(), name: `Search · ${searchQuery.trim()}` })
                }}
                onAddToQueue={addToPlaybackQueue}
                onPlayNextInQueue={playNextInPlaybackQueue}
                onDownload={handleDownload}
                onAlbumClick={(id) => openCollection(id, 'albums')}
                isDownloading={downloadingIds.has(track.id)}
                isDownloaded={downloadedIds.has(track.id)}
                isLiked={library.likedIds.has(track.id)}
                onToggleLike={library.toggleLike}
                onAddToPlaylist={openPlaylistPicker}
              />
            )
          })}
          {songWindow.virtualized && (
            <div style={{ height: Math.max(0, songWindow.totalHeight - songWindow.endIndex * 60) }} aria-hidden="true" />
          )}
        </div>
      )}

      {cards.length > 0 && searchQuery.trim() && searchType !== 'songs' && searchType !== 'all' && (
        <div className="card-grid">
          {cards.map((item) => (
            <PlaylistCard key={item.id} item={item} type={searchType} onClick={openCollection} onQuickPlay={playCollectionQuick} />
          ))}
        </div>
      )}

      {hasMore && searchQuery.trim() && searchType !== 'all' && (
        <div ref={sentinelRef} className="load-more">
          <Loader2 size={16} className="spin" />
          <span>Loading more {searchType}...</span>
        </div>
      )}

      {!isLoading && searchQuery.trim() && (overviewEmpty || (searchType !== 'all' && !tracks.length && !cards.length)) && !loadError && (
        <div className="empty-state">
          <h3>No matches for “{searchQuery}”</h3>
          <p>Check spelling or try searching a broader term.</p>
        </div>
      )}

      {loadError && (
        <div className="empty-state">
          <h3>{loadError}</h3>
          <button type="button" className="empty-action-btn" onClick={() => runSearch(searchQuery, 0, false, searchType, songSort)}>
            Try again
          </button>
        </div>
      )}
    </section>
  )
}
