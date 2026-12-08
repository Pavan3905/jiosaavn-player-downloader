import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RefreshCw } from 'lucide-react'
import { LanguageChips } from '../components/home/LanguageChips.jsx'
import { HeroFeatured } from '../components/home/HeroFeatured.jsx'
import { QuickAccessCard } from '../components/home/QuickAccessCard.jsx'
import { Shelf } from '../components/home/Shelf.jsx'
import { HOME_LANGS, useRouterContext } from '../state/RouterContext.jsx'
import { usePlaybackContext } from '../state/PlaybackContext.jsx'
import { useHistoryContext } from '../state/HistoryContext.jsx'
import { useLibraryContext } from '../state/LibraryContext.jsx'
import {
  HOME_CLIENT_TTL_MS,
  LANG_CACHE_TTL_MS,
  peekQueryCache,
  readPersistedHomeCache,
  requestHomeShelves,
  writePersistedHomeCache,
  writeQueryCache
} from '../lib/queryCache.js'
import { apiUrl, coverUrl, decodeHtmlEntities, dedupeMediaItems, FALLBACK_COVER, getMediaDedupeKey, handleImageError } from '../utils/helpers.js'
import '../styles/home.css'

let sharedHomeCache = readPersistedHomeCache()

function HomeSkeleton() {
  return (
    <div className="skeletons">
      {[1, 2].map((row) => (
        <section key={row} className="sk-shelf">
          <div className="sk sk-title" />
          <div className="sk-rail">
            {[1, 2, 3, 4, 5].map((cell) => (
              <div key={cell} className="sk-card">
                <div className="sk sk-box" />
                <div className="sk sk-line" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function HomePage() {
  const { homeLang, selectHomeLang, openCollection, navigateRoute, setSearchInput, setSearchType, setSearchQuery } = useRouterContext()
  const { library, showToast } = useLibraryContext()
  const {
    startQueue,
    togglePlayback,
    playCollectionQuick,
    enqueueCollection,
    playbackContext,
    displayTrack,
    displayPlaying,
    playbackSync,
    player
  } = usePlaybackContext()
  const { history, pinnedIdSet, playHistoryEntry } = useHistoryContext()

  const homeCacheRef = useRef(sharedHomeCache)
  const abortRef = useRef(null)
  const pullStartRef = useRef(null)
  const pullDistanceRef = useRef(0)

  const [homeShelves, setHomeShelves] = useState(() => homeCacheRef.current?.shelves || [])
  const [langFeed, setLangFeed] = useState(null)
  const [isLoading, setIsLoading] = useState(() => !(homeCacheRef.current?.shelves?.length))
  const [isLoadingLang, setIsLoadingLang] = useState(false)
  const [isRefreshingHome, setIsRefreshingHome] = useState(false)
  const [pullDistance, setPullDistance] = useState(0)
  const [loadError, setLoadError] = useState('')

  const fetchHome = useCallback(async (forceRefresh = false) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    if (forceRefresh) {
      setIsRefreshingHome(true)
    } else if (!homeCacheRef.current) {
      setIsLoading(true)
    }
    setLoadError('')

    const cached = homeCacheRef.current || readPersistedHomeCache()
    if (!forceRefresh && cached?.shelves?.length) {
      homeCacheRef.current = cached
      sharedHomeCache = cached
      setHomeShelves(cached.shelves)
      setIsLoading(false)
      if (Date.now() - cached.ts < HOME_CLIENT_TTL_MS) return
    }

    try {
      const rawShelves = await requestHomeShelves(forceRefresh, ctrl.signal)
      const newRelShelf = rawShelves.find((s) => s.key === 'new-releases')
      const newRelIds = new Set((newRelShelf?.items || []).map((x) => x.id))
      const newRelKeys = new Set((newRelShelf?.items || []).map((x) => getMediaDedupeKey(x)).filter(Boolean))
      const leadNewKey = getMediaDedupeKey(newRelShelf?.items?.[0])
      const shelves = rawShelves.map((s) => {
        if (s.key !== 'trending-now' || !newRelIds.size) return s
        const distinct = s.items.filter((x) => !newRelIds.has(x.id) && !newRelKeys.has(getMediaDedupeKey(x)))
        if (distinct.length >= 6) return { ...s, items: distinct }
        const withoutLead = dedupeMediaItems([
          ...distinct,
          ...s.items.filter((x) => x.id !== newRelShelf?.items?.[0]?.id && (!leadNewKey || getMediaDedupeKey(x) !== leadNewKey))
        ], s.id)
        return { ...s, items: withoutLead.length ? withoutLead : s.items }
      })

      if (ctrl.signal.aborted || abortRef.current !== ctrl) return
      if (!shelves.length) throw new Error('Music feed is temporarily unavailable')
      homeCacheRef.current = { shelves, ts: Date.now() }
      sharedHomeCache = homeCacheRef.current
      writePersistedHomeCache(sharedHomeCache)
      setHomeShelves(shelves)
      if (forceRefresh) showToast('Updated just now')
    } catch (err) {
      if (!ctrl.signal.aborted && abortRef.current === ctrl && err.name !== 'AbortError') {
        const message = err.name === 'TypeError'
          ? 'Can’t connect to the music service. Check your connection and try again.'
          : err.message || 'Could not load music feed. Please try again.'
        setLoadError(message)
      }
    } finally {
      if (abortRef.current === ctrl) {
        setIsLoading(false)
        setIsRefreshingHome(false)
      }
    }
  }, [showToast])

  useEffect(() => {
    fetchHome(false)
    return () => abortRef.current?.abort()
  }, [fetchHome])

  useEffect(() => {
    if (homeLang === 'All') {
      setLangFeed(null)
      setIsLoadingLang(false)
      return undefined
    }
    const cacheKey = `lang:${homeLang.toLowerCase()}`
    const cached = !isRefreshingHome ? peekQueryCache(cacheKey, LANG_CACHE_TTL_MS) : null
    if (cached) {
      setLangFeed(cached)
      setIsLoadingLang(false)
      return undefined
    }

    const langLower = homeLang.toLowerCase()
    const langSongShelves = homeShelves.filter((s) => s.language?.toLowerCase() === langLower)
    if (langSongShelves.length) {
      setLangFeed({ playlists: [], albums: [], shelves: langSongShelves })
    }

    const ctrl = new AbortController()
    setIsLoadingLang(true)
    const year = new Date().getFullYear()

    Promise.all([
      fetch(apiUrl(`/api/search/playlists?query=${encodeURIComponent(`${homeLang} trending hits`)}&page=0&limit=14`), { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null)),
      fetch(apiUrl(`/api/search/albums?query=${encodeURIComponent(`${homeLang} latest ${year}`)}&page=0&limit=14`), { signal: ctrl.signal }).then((r) => (r.ok ? r.json() : null))
    ])
      .then(([plJson, alJson]) => {
        if (ctrl.signal.aborted) return
        const playlists = dedupeMediaItems((plJson?.data?.results || []).map((item) => ({ ...item, cardType: 'playlists', language: homeLang })), 'playlists')
        const albums = dedupeMediaItems((alJson?.data?.results || []).map((item) => ({ ...item, cardType: 'albums', language: homeLang })), 'albums')
        const builtShelves = []
        if (playlists.length) builtShelves.push({ key: `lang-playlists-${langLower}`, id: 'playlists', language: homeLang, title: `${homeLang} Playlists`, items: playlists })
        if (albums.length) builtShelves.push({ key: `lang-albums-${langLower}`, id: 'albums', language: homeLang, title: `New ${homeLang} Albums`, items: albums })
        builtShelves.push(...langSongShelves)
        const nextFeed = { playlists, albums, shelves: builtShelves }
        writeQueryCache(cacheKey, nextFeed)
        setLangFeed(nextFeed)
      })
      .catch(() => {})
      .finally(() => { if (!ctrl.signal.aborted) setIsLoadingLang(false) })

    return () => ctrl.abort()
  }, [homeLang, homeShelves, isRefreshingHome])

  const handleTouchStart = (event) => {
    if (!window.matchMedia('(max-width: 960px)').matches || isRefreshingHome) return
    if (event.touches.length !== 1 || event.target.closest('button, input, a, .lang-chips-rail')) return
    if ((document.scrollingElement?.scrollTop ?? window.scrollY) > 0) return
    pullStartRef.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
  }

  const handleTouchMove = (event) => {
    const start = pullStartRef.current
    if (!start || event.touches.length !== 1) return
    const dx = event.touches[0].clientX - start.x
    const dy = event.touches[0].clientY - start.y
    if (Math.abs(dx) > Math.abs(dy) || dy <= 0) {
      pullDistanceRef.current = 0
      setPullDistance(0)
      return
    }
    const nextDistance = Math.min(72, Math.round(dy * 0.48))
    pullDistanceRef.current = nextDistance
    setPullDistance((curr) => (Math.abs(curr - nextDistance) >= 3 ? nextDistance : curr))
  }

  const handleTouchEnd = () => {
    const shouldRefresh = pullDistanceRef.current >= 58
    pullStartRef.current = null
    pullDistanceRef.current = 0
    if (shouldRefresh) fetchHome(true)
    else setPullDistance(0)
  }

  const handleHomeCard = useCallback((id, type, item) => {
    if (type !== 'songs') return openCollection(id, type)
    const currentId = playbackSync.remoteActive ? playbackSync.session?.currentTrack?.id : player.stateRef.current.currentTrack?.id
    if (currentId === id) {
      if (playbackSync.remoteActive) playbackSync.sendCommand('toggle')
      else player.togglePlayPause()
      return
    }
    if (item) startQueue([item], 0, { type: 'songs', id: item.id, name: 'Discover' })
  }, [openCollection, playbackSync, player, startQueue])

  const handleShareTile = useCallback(async (ent) => {
    const name = ent?.name || 'Music'
    const url = new URL(window.location.origin)
    url.searchParams.set('q', name)
    url.searchParams.set('type', ent?.kind || 'playlists')
    try {
      if (navigator.share) await navigator.share({ title: name, url: url.toString() })
      else {
        await navigator.clipboard?.writeText(url.toString())
        showToast('Link copied')
      }
    } catch {}
  }, [showToast])

  const activeLangPlaylists = useMemo(() => {
    if (homeLang === 'All') {
      const latest = homeShelves.find((s) => s.key === 'latest-playlists')?.items || []
      const charts = homeShelves.find((s) => s.key === 'top-charts')?.items || []
      return dedupeMediaItems([...latest, ...charts], 'playlists')
    }
    return langFeed?.playlists || []
  }, [homeLang, homeShelves, langFeed])

  const featuredSlides = useMemo(() => {
    if (homeLang === 'All') {
      if (activeLangPlaylists.length) return activeLangPlaylists.slice(0, 5)
      return homeShelves[0]?.items?.slice(0, 5) || []
    }
    if (activeLangPlaylists.length) return activeLangPlaylists.slice(0, 5)
    return langFeed?.albums?.slice(0, 5) || langFeed?.shelves?.[0]?.items?.slice(0, 5) || []
  }, [activeLangPlaylists, homeLang, homeShelves, langFeed])

  const quickAccessItems = useMemo(() => {
    const heroLeadId = featuredSlides[0]?.id || ''
    const out = []
    const seen = new Set()
    const pushCandidate = (cand) => {
      if (!cand?.id) return
      const key = `${cand.kind}:${cand.id}`
      if (seen.has(key)) return
      seen.add(key)
      out.push(cand)
    }

    history.pinnedContexts.forEach(pushCandidate)
    history.recentContexts.forEach(pushCandidate)
    library.playlists.slice(0, 2).forEach((pl) => {
      pushCandidate({ key: `custom:${pl.id}`, kind: 'custom', id: pl.id, name: pl.name, image: pl.cover || '', sub: `${pl.trackCount || 0} tracks` })
    })

    const sourceShelves = homeLang === 'All' ? homeShelves : (langFeed?.shelves || [])
    for (const shelf of sourceShelves) {
      for (const item of shelf.items || []) {
        if (out.length >= 6) break
        const t = item.cardType || shelf.id
        if (t === 'artists' || item.id === heroLeadId) continue
        const img = (Array.isArray(item.image) && item.image.at(-1)?.url) || (typeof item.image === 'string' ? item.image : '') || ''
        pushCandidate({
          key: `${t}:${item.id}`,
          kind: t,
          id: item.id,
          item,
          name: decodeHtmlEntities(item.name || item.title || ''),
          image: img,
          sub: item.songCount ? `${item.songCount} tracks` : decodeHtmlEntities(item.subtitle || item.artist || (t === 'albums' ? 'Album' : 'Playlist'))
        })
      }
      if (out.length >= 6) break
    }
    return out.slice(0, history.hasUnfinishedTrack ? 7 : 8)
  }, [featuredSlides, history.hasUnfinishedTrack, history.pinnedContexts, history.recentContexts, homeLang, homeShelves, langFeed?.shelves, library.playlists])

  const visibleHomeShelves = useMemo(() => {
    const qaIds = new Set(quickAccessItems.map((x) => x.id))
    const raw = homeLang === 'All' ? homeShelves : (langFeed?.shelves || [])
    return raw
      .map((shelf) => {
        if (shelf.key === 'latest-playlists' || shelf.key?.startsWith('lang-playlists')) {
          const items = shelf.items.filter((i) => !qaIds.has(i.id))
          return items.length ? { ...shelf, items } : null
        }
        return shelf
      })
      .filter((s) => s && s.items?.length > 0)
  }, [homeLang, homeShelves, langFeed?.shelves, quickAccessItems])

  const leadRecent = history.recentlyPlayed[0] || null
  const resumePct = leadRecent && history.hasUnfinishedTrack && leadRecent.duration > 0 && leadRecent.lastPositionSeconds > 0
    ? Math.max(5, Math.min(96, (leadRecent.lastPositionSeconds / leadRecent.duration) * 100))
    : 0
  const isLeadPlaying = Boolean(leadRecent && displayTrack?.id === leadRecent.trackId && displayPlaying)

  return (
    <div
      className="home-canvas"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={() => { pullStartRef.current = null; pullDistanceRef.current = 0; setPullDistance(0) }}
    >
      {(pullDistance > 0 || isRefreshingHome) && (
        <div className="home-pull-indicator" style={{ height: isRefreshingHome ? 40 : pullDistance }} role="status" aria-live="polite">
          <RefreshCw size={15} className={isRefreshingHome ? 'spin' : ''} />
          <span>{isRefreshingHome ? 'Refreshing' : pullDistance >= 58 ? 'Release to refresh' : 'Pull to refresh'}</span>
        </div>
      )}

      <div className="home-top-strip">
        <div className="home-filter-row">
          <LanguageChips languages={HOME_LANGS} selected={homeLang} onSelect={selectHomeLang} />
          <button
            type="button"
            className="home-refresh-pill"
            onClick={() => fetchHome(true)}
            disabled={isRefreshingHome}
            aria-label="Refresh home shelves"
            title="Refresh feed"
          >
            <RefreshCw size={15} className={isRefreshingHome ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {(isLoading || (homeLang !== 'All' && isLoadingLang && visibleHomeShelves.length === 0)) ? (
        <HomeSkeleton />
      ) : loadError && !homeShelves.length ? (
        <div className="empty-state">
          <h3>{loadError}</h3>
          <button type="button" className="empty-action-btn" onClick={() => fetchHome(true)}>
            Try again
          </button>
        </div>
      ) : (
        <div key={homeLang} className="home-sections-flow">
          <HeroFeatured
            items={featuredSlides}
            activeContextId={playbackContext?.id}
            isPlaying={displayPlaying}
            pinnedIds={pinnedIdSet}
            onPlayItem={(item, t) => {
              if (t === 'songs') handleHomeCard(item.id, 'songs', item)
              else playCollectionQuick(item.id, t)
            }}
            onShuffleItem={(item, t) => {
              if (t === 'songs') handleHomeCard(item.id, 'songs', item)
              else playCollectionQuick(item.id, t, { shufflePlay: true })
            }}
            onOpenItem={openCollection}
            onToggleSave={(item, t) => {
              const img = (Array.isArray(item.image) && item.image.at(-1)?.url) || item.image || ''
              history.togglePinContext({
                key: `${t}:${item.id}`,
                kind: t,
                id: item.id,
                item,
                name: decodeHtmlEntities(item.name || item.title || 'Featured'),
                image: img,
                sub: item.songCount ? `${item.songCount} tracks` : 'Playlist'
              })
            }}
          />

          {(leadRecent || quickAccessItems.length > 0) && (
            <section className="jump-section" aria-labelledby="jump-heading">
              <div className="sec-head">
                <h2 id="jump-heading">Jump back in</h2>
                {history.recentlyPlayed.length > 0 && (
                  <button type="button" className="see-all-btn" onClick={() => navigateRoute('history')}>
                    History
                  </button>
                )}
              </div>

              <div className="jump-grid">
                {leadRecent && (
                  <div className={`jump-tile ${isLeadPlaying ? 'is-playing' : ''}`}>
                    <button
                      type="button"
                      className="jump-tile-open"
                      onClick={() => {
                        if (displayTrack?.id === leadRecent.trackId && !resumePct) togglePlayback()
                        else playHistoryEntry(leadRecent, history.recentlyPlayed, resumePct > 0)
                      }}
                    >
                      <span className="jump-thumb">
                        <img src={coverUrl(leadRecent.artworkUrl, 150) || FALLBACK_COVER} alt="" width="58" height="58" onError={handleImageError} />
                        {resumePct > 0 && (
                          <span className="jump-resume-bar" aria-hidden="true">
                            <span className="jump-resume-fill" style={{ width: `${resumePct}%` }} />
                          </span>
                        )}
                      </span>
                      <span className="jump-meta">
                        <strong>{leadRecent.title}</strong>
                        <span>{resumePct > 0 ? 'Continue listening' : leadRecent.artist}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="jump-play-fab"
                      onClick={() => {
                        if (displayTrack?.id === leadRecent.trackId && !resumePct) togglePlayback()
                        else playHistoryEntry(leadRecent, history.recentlyPlayed, resumePct > 0)
                      }}
                      aria-label={isLeadPlaying ? `Pause ${leadRecent.title}` : `Play ${leadRecent.title}`}
                    >
                      {isLeadPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
                    </button>
                  </div>
                )}

                {quickAccessItems.map((entry) => (
                  <QuickAccessCard
                    key={entry.key}
                    entry={entry}
                    isPlayingContext={Boolean(playbackContext?.id && playbackContext.id === entry.id && displayPlaying)}
                    isPinned={pinnedIdSet.has(`${entry.kind}:${entry.id}`)}
                    onOpen={(ent) => {
                      if (ent.kind === 'liked') openCollection('liked', 'liked')
                      else if (ent.kind === 'custom') openCollection(ent.id, 'custom')
                      else handleHomeCard(ent.id, ent.kind, ent.item)
                    }}
                    onQuickPlay={(ent) => {
                      if (ent.kind === 'songs') handleHomeCard(ent.id, 'songs', ent.item)
                      else playCollectionQuick(ent.id, ent.kind)
                    }}
                    onAddToQueue={(ent) => enqueueCollection(ent.id, ent.kind)}
                    onTogglePin={(ent) => history.togglePinContext(ent)}
                    onShare={handleShareTile}
                  />
                ))}
              </div>
            </section>
          )}

          {visibleHomeShelves.map((shelf, shelfIdx) => (
            <Shelf
              key={shelf.key || shelf.title}
              shelf={shelf}
              isFirst={shelfIdx === 0}
              onCardClick={handleHomeCard}
              onQuickPlay={playCollectionQuick}
              onSeeAll={
                homeLang === 'All' && shelf.language
                  ? () => {
                      if (HOME_LANGS.includes(shelf.language)) selectHomeLang(shelf.language)
                      else {
                        setSearchInput(shelf.title)
                        setSearchQuery(shelf.title)
                        setSearchType('playlists')
                        navigateRoute('search')
                      }
                    }
                  : undefined
              }
              currentTrackId={displayTrack?.id}
              isPlaying={displayPlaying}
            />
          ))}
        </div>
      )}
    </div>
  )
}
