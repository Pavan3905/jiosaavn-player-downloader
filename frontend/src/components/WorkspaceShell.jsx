import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, RefreshCw, Search, X } from 'lucide-react'
import { Sidebar } from './shell/Sidebar.jsx'
import { TopBar } from './shell/TopBar.jsx'
import { PlayerBar } from './shell/PlayerBar.jsx'
import { LanguageChips } from './home/LanguageChips.jsx'
import { HeroFeatured } from './home/HeroFeatured.jsx'
import { RecentlyPlayedShelf } from './home/RecentlyPlayedShelf.jsx'
import { QuickAccessCard } from './home/QuickAccessCard.jsx'
import { Shelf } from './home/Shelf.jsx'
import { PlaylistCard } from './home/PlaylistCard.jsx'
import { TrackRow } from './TrackRow.jsx'
import { CollectionHero } from './CollectionHero.jsx'
import { usePlayer } from '../hooks/usePlayer.js'
import { useAuthLibrary } from '../hooks/useAuthLibrary.js'
import { useHistory } from '../hooks/useHistory.js'
import { toPlaybackTrack, usePlaybackSync } from '../hooks/usePlaybackSync.js'
import {
  apiUrl,
  decodeHtmlEntities,
  dedupeMediaItems,
  FALLBACK_COVER,
  fetchCollectionCached,
  getMediaDedupeKey,
  handleImageError,
  normalizeTrack,
  peekCollectionCached
} from '../utils/helpers.js'

const loadFullScreenPlayer = () => import('./FullScreenPlayer.jsx')
const loadDevicePicker = () => import('./DevicePicker.jsx')
const loadPlaylistModal = () => import('./PlaylistModal.jsx')
const loadShortcutsModal = () => import('./now-playing/ShortcutsModal.jsx')
const loadLibraryPage = () => import('./library/LibraryPage.jsx')
const loadHistoryPage = () => import('./history/HistoryPage.jsx')

const LazyFullScreenPlayer = lazy(() =>
  loadFullScreenPlayer().then((m) => ({ default: m.FullScreenPlayer }))
)
const LazyDevicePicker = lazy(() =>
  loadDevicePicker().then((m) => ({ default: m.DevicePicker }))
)
const LazyPlaylistModal = lazy(() =>
  loadPlaylistModal().then((m) => ({ default: m.PlaylistModal }))
)
const LazyShortcutsModal = lazy(() =>
  loadShortcutsModal().then((m) => ({ default: m.ShortcutsModal }))
)
const LazyLibraryPage = lazy(() =>
  loadLibraryPage().then((m) => ({ default: m.LibraryPage }))
)
const LazyHistoryPage = lazy(() =>
  loadHistoryPage().then((m) => ({ default: m.HistoryPage }))
)

const VALID_TYPES = new Set(['all', 'songs', 'albums', 'artists', 'playlists'])
const VALID_ROUTES = new Set(['home', 'search', 'library', 'history'])
const SEARCH_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' }
]
const HOME_LANGS = ['All', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Punjabi']
const HOME_CLIENT_TTL_MS = 2 * 60 * 1000
const LANG_CACHE_TTL_MS = 5 * 60 * 1000
const SIDEBAR_STORAGE_KEY = 'music:sidebar-collapsed'
const LANG_STORAGE_KEY = 'music:home-lang'
const HOME_PERSIST_KEY = 'music:home-cache:v1'
const MEDIA_ORIGINS = ['https://c.saavncdn.com', 'https://aac.saavncdn.com']

function readPersistedHomeCache() {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(HOME_PERSIST_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed?.shelves) || !parsed.shelves.length) return null
    return { shelves: parsed.shelves, ts: Number(parsed.ts) || 0 }
  } catch {
    return null
  }
}

function writePersistedHomeCache(cache) {
  if (typeof window === 'undefined' || !Array.isArray(cache?.shelves)) return
  try {
    window.localStorage.setItem(HOME_PERSIST_KEY, JSON.stringify({
      ts: cache.ts || Date.now(),
      shelves: cache.shelves.slice(0, 12).map((s) => ({
        ...s,
        items: Array.isArray(s.items) ? s.items.slice(0, 14) : []
      }))
    }))
  } catch {}
}

let sharedHomeCache = readPersistedHomeCache()

function resolveInitialLang(params) {
  const urlLang = (params.get('lang') || '').trim().toLowerCase()
  const matchedUrl = HOME_LANGS.find((l) => l.toLowerCase() === urlLang)
  if (matchedUrl) return matchedUrl
  try {
    const saved = localStorage.getItem(LANG_STORAGE_KEY) || ''
    const matchedSaved = HOME_LANGS.find((l) => l.toLowerCase() === saved.toLowerCase())
    if (matchedSaved) return matchedSaved
  } catch {}
  return 'All'
}

function parseRouteFromPath(pathname, params) {
  const clean = (pathname || '/').replace(/\/+$/, '') || '/'
  if (clean === '/history') return 'history'
  if (clean === '/library') return 'library'
  if (clean === '/search' || params.get('q')) return 'search'
  return 'home'
}

function readInitialSidebarCollapsed() {
  if (typeof window === 'undefined') return false
  try {
    const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY)
    if (saved === 'true' || saved === 'false') return saved === 'true'
  } catch {}
  return window.innerWidth >= 1024 && window.innerWidth < 1280
}

function entryToPlayableTrack(entry) {
  if (!entry) return null
  if (entry.trackSnapshot && entry.trackSnapshot.id) {
    return {
      ...entry.trackSnapshot,
      id: entry.trackSnapshot.id,
      name: entry.trackSnapshot.name || entry.title,
      artist: entry.trackSnapshot.artist || entry.artist,
      duration: entry.trackSnapshot.duration || entry.duration,
      image: entry.trackSnapshot.image || entry.artworkUrl,
      coverImage: entry.trackSnapshot.coverImage || entry.artworkUrl
    }
  }
  return {
    id: entry.trackId,
    name: entry.title || 'Untitled',
    artist: entry.artist || 'Various Artists',
    album: { id: entry.albumId || null, name: entry.album || 'Single', url: '' },
    duration: entry.duration || 0,
    image: entry.artworkUrl || '',
    coverImage: entry.artworkUrl || '',
    downloadUrl: [],
    detailsLoaded: false
  }
}

function PageFallbackSkeleton() {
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

export default function WorkspaceShell({
  user,
  themePreference = 'system',
  onSelectTheme,
  showToast,
  onRequireAuth
}) {
  const searchInputRef = useRef(null)
  const mobileSearchInputRef = useRef(null)
  const abortRef = useRef(null)
  const homeCacheRef = useRef(sharedHomeCache)
  const langCacheRef = useRef(new Map())
  const loadingMoreRef = useRef(false)
  const sentinelRef = useRef(null)
  const collectionReqRef = useRef(0)
  const batchAbortRef = useRef(null)
  const bootedForUidRef = useRef('')
  const gSequenceRef = useRef(0)
  const pullStartRef = useRef(null)
  const pullDistanceRef = useRef(0)

  const initialParams = new URLSearchParams(window.location.search)
  const initQ = initialParams.get('q') || ''
  const initType = VALID_TYPES.has(initialParams.get('type')) ? initialParams.get('type') : 'all'
  const initRoute = parseRouteFromPath(window.location.pathname, initialParams)

  const [route, setRoute] = useState(initRoute) // 'home' | 'search' | 'library' | 'history'
  const [historySearchOpen, setHistorySearchOpen] = useState(false)
  const [librarySearchOpen, setLibrarySearchOpen] = useState(false)
  const [searchInput, setSearchInput] = useState(initQ)
  const [searchQuery, setSearchQuery] = useState(initQ)
  const [searchType, setSearchType] = useState(initType)
  const [songSort, setSongSort] = useState('smart')
  const [homeShelves, setHomeShelves] = useState(() => homeCacheRef.current?.shelves || [])
  const [homeLang, setHomeLang] = useState(() => resolveInitialLang(initialParams))
  const [langFeed, setLangFeed] = useState(null)
  const [isLoadingLang, setIsLoadingLang] = useState(false)
  const [isRefreshingHome, setIsRefreshingHome] = useState(false)
  const [pullDistance, setPullDistance] = useState(0)
  const [isScrolled, setIsScrolled] = useState(false)
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)

  const [overview, setOverview] = useState(null)
  const [tracks, setTracks] = useState([])
  const [cards, setCards] = useState([])
  const [cachedCards, setCachedCards] = useState([])
  const [activeCollection, setActiveCollection] = useState(null)
  const [page, setPage] = useState(0)
  const [totalResults, setTotalResults] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoading, setIsLoading] = useState(() => !(homeCacheRef.current?.shelves?.length))
  const [isSearching, setIsSearching] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [downloadingIds, setDownloadingIds] = useState(() => new Set())
  const [downloadedIds, setDownloadedIds] = useState(() => new Set())
  const [isDownloadingAll, setIsDownloadingAll] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed)
  const [collectionFilter, setCollectionFilter] = useState('')
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [playerMounted, setPlayerMounted] = useState(false)
  const [fsTab, setFsTab] = useState('artwork')
  const [playbackContext, setPlaybackContext] = useState({ type: 'queue', id: '', name: '' })
  const [playlistModal, setPlaylistModal] = useState({ open: false, track: null })
  const [globalShortcutsOpen, setGlobalShortcutsOpen] = useState(false)

  const preloadNowPlaying = useCallback(() => {
    loadFullScreenPlayer().catch(() => {})
  }, [])

  const openFullPlayer = useCallback((tab = 'artwork') => {
    setPlayerMounted(true)
    setFsTab(tab)
    setIsFullScreen(true)
    if (!window.history.state?.fullPlayer) {
      window.history.pushState({ ...window.history.state, fullPlayer: true }, '', window.location.href)
    }
  }, [])

  const closeFullPlayer = useCallback(() => {
    setIsFullScreen(false)
    if (window.history.state?.fullPlayer) {
      window.history.back()
    }
  }, [])

  const library = useAuthLibrary({
    user,
    showToast,
    onRequireAuth
  })

  const player = usePlayer({
    showToast,
    persistKey: library.user?.uid ? `music:player:${library.user.uid}` : ''
  })

  const playbackSync = usePlaybackSync({ user: library.user, player, showToast })

  const history = useHistory({
    scopeKey: library.user?.uid || 'guest',
    audioRef: player.audioRef,
    currentTrack: player.currentTrack,
    playbackContext,
    showToast
  })

  useEffect(() => {
    MEDIA_ORIGINS.forEach((origin) => {
      if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) return
      const link = document.createElement('link')
      link.rel = 'preconnect'
      link.href = origin
      link.crossOrigin = 'anonymous'
      document.head.appendChild(link)
    })

    const warmChunks = () => {
      loadLibraryPage().catch(() => {})
      loadHistoryPage().catch(() => {})
      loadDevicePicker().catch(() => {})
      loadPlaylistModal().catch(() => {})
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warmChunks, { timeout: 2500 })
      return () => window.cancelIdleCallback(id)
    }
    const timer = setTimeout(warmChunks, 1200)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return undefined
    const syncKeyboardState = () => {
      const keyboardVisible = window.innerWidth <= 767 && window.innerHeight - viewport.height > 120
      setIsKeyboardOpen(keyboardVisible)
    }
    viewport.addEventListener('resize', syncKeyboardState)
    viewport.addEventListener('scroll', syncKeyboardState)
    window.addEventListener('resize', syncKeyboardState)
    syncKeyboardState()
    return () => {
      viewport.removeEventListener('resize', syncKeyboardState)
      viewport.removeEventListener('scroll', syncKeyboardState)
      window.removeEventListener('resize', syncKeyboardState)
    }
  }, [])

  useEffect(() => {
    const overlayOpen = isFullScreen || playlistModal.open || globalShortcutsOpen
    document.body.style.overflow = overlayOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [isFullScreen, playlistModal.open, globalShortcutsOpen])

  useEffect(() => {
    setCollectionFilter('')
    batchAbortRef.current?.abort()
  }, [activeCollection?.id])

  useEffect(() => () => {
    batchAbortRef.current?.abort()
    abortRef.current?.abort()
    player.audioRef.current?.pause()
  }, [player.audioRef])

  const syncUrl = useCallback(({
    nextRoute = route,
    q = searchQuery,
    type = searchType,
    lang = homeLang,
    push = false
  } = {}) => {
    const safeRoute = VALID_ROUTES.has(nextRoute) ? nextRoute : 'home'
    const targetPath = safeRoute === 'home' ? '/' : `/${safeRoute}`
    const url = new URL(window.location.href)
    url.pathname = targetPath

    if (lang && lang !== 'All') url.searchParams.set('lang', lang.toLowerCase())
    else url.searchParams.delete('lang')

    if (safeRoute === 'search' && (q || '').trim()) {
      url.searchParams.set('q', q.trim())
      url.searchParams.set('type', type || 'all')
    } else {
      url.searchParams.delete('q')
      url.searchParams.delete('type')
    }

    const nextState = {
      ...window.history.state,
      appRoute: safeRoute,
      appQuery: q,
      appType: type,
      appLang: lang
    }
    delete nextState.appCollection
    delete nextState.fullPlayer
    if (push) window.history.pushState(nextState, '', url.toString())
    else window.history.replaceState(nextState, '', url.toString())
  }, [route, searchQuery, searchType, homeLang])

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next))
      } catch {}
      return next
    })
  }, [])

  const startQueue = useCallback((list, startIndex = 0, ctx = { type: 'queue', id: '', name: '' }, resumeSeconds = 0) => {
    if (!Array.isArray(list) || !list.length) return
    setPlaybackContext(ctx || { type: 'queue', id: '', name: '' })
    if (playbackSync.remoteActive) {
      playbackSync.sendCommand('playQueue', {
        queue: list.slice(0, 40).map(toPlaybackTrack).filter(Boolean),
        currentIndex: Math.max(0, Math.min(39, startIndex)),
        position: Math.max(0, resumeSeconds),
        isPlaying: true
      })
      return
    }
    player.playQueue(list, startIndex, resumeSeconds)
  }, [playbackSync, player])

  const addToPlaybackQueue = useCallback((track) => {
    if (!track?.id) return
    if (!playbackSync.remoteActive) return player.addToQueue(track)
    const base = playbackSync.session?.queue || []
    if (!playbackSync.session?.currentTrack && !base.length) {
      return startQueue([track])
    }
    playbackSync.sendCommand('setQueue', {
      queue: [...base, track].slice(0, 40).map(toPlaybackTrack).filter(Boolean),
      currentIndex: Math.max(0, playbackSync.session?.currentIndex ?? 0)
    })
  }, [playbackSync, player, startQueue])

  const playNextInPlaybackQueue = useCallback((track) => {
    if (!track?.id) return
    if (!playbackSync.remoteActive) return player.playNextInQueue(track)
    const base = playbackSync.session?.queue || []
    if (!playbackSync.session?.currentTrack && !base.length) return startQueue([track])
    const currentIndex = Math.max(0, playbackSync.session?.currentIndex ?? 0)
    const next = [...base]
    next.splice(currentIndex + 1, 0, track)
    playbackSync.sendCommand('setQueue', {
      queue: next.slice(0, 40).map(toPlaybackTrack).filter(Boolean),
      currentIndex
    })
  }, [playbackSync, player, startQueue])

  const fetchHome = useCallback(async (forceRefresh = false) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    if (forceRefresh) {
      setIsRefreshingHome(true)
      langCacheRef.current.clear()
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
      let res
      let requestError
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          if (attempt > 0) {
            await new Promise((resolve, reject) => {
              const onAbort = () => {
                clearTimeout(timer)
                reject(new DOMException('Aborted', 'AbortError'))
              }
              const timer = setTimeout(() => {
                ctrl.signal.removeEventListener('abort', onAbort)
                resolve()
              }, 650)
              ctrl.signal.addEventListener('abort', onAbort, { once: true })
            })
          }
          res = await fetch(apiUrl(attempt === 0 && forceRefresh ? '/api/home?refresh=1' : '/api/home'), { signal: ctrl.signal })
          if (!res.ok) {
            let message = ''
            try { message = (await res.clone().json())?.message || '' } catch {}
            throw new Error(message || `Music feed request failed (${res.status})`)
          }
          requestError = null
          break
        } catch (err) {
          requestError = err
          if (ctrl.signal.aborted || err.name === 'AbortError' || attempt === 1) throw err
        }
      }
      if (requestError || !res) throw requestError || new Error('Home request failed')
      const json = await res.json()
      const rawShelves = (json.data?.shelves || [])
        .map((s) => {
          const mapped = (s.items || []).map((item) => (
            item.cardType === 'songs' || item.type === 'song'
              ? { ...(normalizeTrack(item) || item), cardType: 'songs' }
              : item
          ))
          return { ...s, items: dedupeMediaItems(mapped, s.id) }
        })
        .filter((s) => s.items.length > 0)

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

  const handleHomeTouchStart = useCallback((event) => {
    if (route !== 'home' || !window.matchMedia('(max-width: 767px)').matches || isRefreshingHome) return
    if (event.touches.length !== 1 || event.target.closest('button, input, textarea, select, a, [role="button"], .lang-chips-rail')) return
    const scrollTop = document.scrollingElement?.scrollTop ?? window.scrollY
    if (scrollTop > 0) return
    pullStartRef.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }
  }, [isRefreshingHome, route])

  const handleHomeTouchMove = useCallback((event) => {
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
    setPullDistance((current) => Math.abs(current - nextDistance) >= 3 ? nextDistance : current)
  }, [])

  const handleHomeTouchEnd = useCallback(() => {
    const shouldRefresh = pullDistanceRef.current >= 58
    pullStartRef.current = null
    pullDistanceRef.current = 0
    if (shouldRefresh) fetchHome(true)
    else setPullDistance(0)
  }, [fetchHome])

  useEffect(() => {
    if (!isRefreshingHome && pullDistance > 0) setPullDistance(0)
  }, [isRefreshingHome, pullDistance])

  useEffect(() => {
    if (homeLang === 'All') {
      setLangFeed(null)
      setIsLoadingLang(false)
      return undefined
    }

    const cacheKey = homeLang.toLowerCase()
    const cached = langCacheRef.current.get(cacheKey)
    if (cached && Date.now() - cached.ts < LANG_CACHE_TTL_MS && !isRefreshingHome) {
      setLangFeed(cached.feed)
      setIsLoadingLang(false)
      return undefined
    }

    const langSongShelves = homeShelves.filter(
      (s) => s.language?.toLowerCase() === cacheKey
    )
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
        const playlists = dedupeMediaItems(
          (plJson?.data?.results || []).map((item) => ({ ...item, cardType: 'playlists', language: homeLang })),
          'playlists'
        )
        const albums = dedupeMediaItems(
          (alJson?.data?.results || []).map((item) => ({ ...item, cardType: 'albums', language: homeLang })),
          'albums'
        )
        const langSongShelves = homeShelves.filter(
          (s) => s.language?.toLowerCase() === cacheKey
        )
        const builtShelves = []
        if (playlists.length) {
          builtShelves.push({
            key: `lang-playlists-${cacheKey}`,
            id: 'playlists',
            language: homeLang,
            title: `${homeLang} Playlists`,
            items: playlists
          })
        }
        if (albums.length) {
          builtShelves.push({
            key: `lang-albums-${cacheKey}`,
            id: 'albums',
            language: homeLang,
            title: `New ${homeLang} Albums`,
            items: albums
          })
        }
        builtShelves.push(...langSongShelves)
        const nextFeed = { playlists, albums, shelves: builtShelves }
        langCacheRef.current.set(cacheKey, { ts: Date.now(), feed: nextFeed })
        setLangFeed(nextFeed)
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setIsLoadingLang(false)
      })

    return () => ctrl.abort()
  }, [homeLang, homeShelves, isRefreshingHome])

  const handleSelectLanguage = useCallback((lang) => {
    setHomeLang(lang)
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang)
    } catch {}
    syncUrl({ nextRoute: route, lang, push: false })
  }, [route, syncUrl])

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

    if (!append) {
      abortRef.current?.abort()
      abortRef.current = new AbortController()
      setActiveCollection(null)
      setRoute('search')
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
        const res = await fetch(
          apiUrl(`/api/search/overview?query=${encodeURIComponent(trimmed)}&sort=${sortMode}`),
          { signal: ctrl?.signal }
        )
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const json = await res.json()
        if (ctrl?.signal.aborted) return
        const d = json.data || {}
        const top = d.topResult
          ? (d.topResult._kind === 'songs'
              ? { ...(normalizeTrack(d.topResult) || d.topResult), _kind: 'songs' }
              : d.topResult)
          : null
        setOverview({
          topResult: top,
          songs: dedupeMediaItems((d.songs || []).map(normalizeTrack).filter(Boolean), 'songs'),
          albums: dedupeMediaItems(d.albums || [], 'albums'),
          artists: dedupeMediaItems(d.artists || [], 'artists'),
          playlists: dedupeMediaItems(d.playlists || [], 'playlists'),
          totals: d.totals || {}
        })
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

      setOverview(null)
      setPage(pageNum)
      setTotalResults(total)
      setHasMore(normalized.length > 0 && (total > (pageNum + 1) * 25 || normalized.length === 25))

      if (category === 'songs') {
        setCards([])
        setTracks((prev) => (append ? dedupeMediaItems([...prev, ...normalized], 'songs') : dedupeMediaItems(normalized, 'songs')))
      } else {
        setTracks([])
        setCards((prev) => (append ? dedupeMediaItems([...prev, ...normalized], category) : dedupeMediaItems(normalized, category)))
      }
    } catch (err) {
      if (err.name !== 'AbortError' && !append) {
        setLoadError('Could not load search results.')
      }
    } finally {
      if (abortRef.current === ctrl) {
        setIsLoading(false)
        setIsSearching(false)
      }
      loadingMoreRef.current = false
    }
  }, [searchType, songSort, syncUrl])

  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === searchQuery.trim()) return undefined
    const timer = setTimeout(() => {
      setSearchQuery(trimmed)
      if (trimmed) runSearch(trimmed, 0, false, searchType)
      else if (route === 'search') runSearch('', 0, false, searchType)
    }, trimmed ? 250 : 0)
    return () => clearTimeout(timer)
  }, [searchInput, searchQuery, searchType, route, runSearch])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return undefined
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !isLoading && !loadingMoreRef.current && hasMore && !activeCollection && searchType !== 'all') {
          runSearch(searchQuery, page + 1, true, searchType)
        }
      },
      { rootMargin: '450px' }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [isLoading, hasMore, activeCollection, searchQuery, page, searchType, runSearch])

  const openCollection = useCallback(async (id, type = 'playlists', { fromHistory = false } = {}) => {
    const reqId = ++collectionReqRef.current
    window.scrollTo({ top: 0, behavior: 'instant' })
    setLoadError('')
    if (cards.length > 0) setCachedCards(cards)

    if (type === 'liked') {
      if (!library.user) {
        library.ensureSignedIn()
        return
      }
      if (!fromHistory) {
        window.history.replaceState({ ...window.history.state, appScrollY: window.scrollY }, '', window.location.href)
        window.history.pushState({ ...window.history.state, appRoute: 'library', appCollection: { id: 'liked', type: 'liked' } }, '', '/library')
      }
      setRoute('library')
      setActiveCollection({
        id: 'liked',
        type: 'liked',
        name: 'Liked Songs',
        artist: library.user.displayName || library.user.email || 'Your Library',
        songCount: library.likes.length,
        image: library.likes[0]?.image || ''
      })
      setTracks(library.likes)
      setHasMore(false)
      setIsLoading(false)
      return
    }

    if (type === 'custom') {
      if (!library.user) {
        library.ensureSignedIn()
        return
      }
      setIsLoading(true)
      try {
        const data = await library.fetchCustomPlaylist(id)
        if (collectionReqRef.current !== reqId) return
        if (!fromHistory) {
          window.history.replaceState({ ...window.history.state, appScrollY: window.scrollY }, '', window.location.href)
          window.history.pushState({ ...window.history.state, appRoute: 'library', appCollection: { id: data.id || id, type: 'custom' } }, '', '/library')
        }
        setRoute('library')
        setActiveCollection({
          id: data.id || id,
          type: 'custom',
          isCustom: true,
          name: data.name || 'Playlist',
          artist: library.user.displayName || library.user.email || 'Your Playlist',
          songCount: data.songs.length,
          image: data.cover || data.songs[0]?.image || ''
        })
        setTracks(data.songs)
        setHasMore(false)
        window.scrollTo({ top: 0, behavior: 'instant' })
      } catch (err) {
        if (collectionReqRef.current === reqId) showToast(err.message || 'Could not load playlist', true)
      } finally {
        if (collectionReqRef.current === reqId) setIsLoading(false)
      }
      return
    }

    const applyFetchedCollection = (data) => {
      const list = (type === 'artists' ? data.topSongs : data.songs) || []
      const normalized = list.map(normalizeTrack).filter(Boolean)
      const imgUrl = (Array.isArray(data.image) && data.image.at(-1)?.url) || (typeof data.image === 'string' ? data.image : '') || ''
      const artistNames = data.artists?.primary?.map((a) => a.name).join(', ') || data.artist || ''

      if (!fromHistory) {
        window.history.replaceState({ ...window.history.state, appScrollY: window.scrollY }, '', window.location.href)
        window.history.pushState({ ...window.history.state, appRoute: route, appCollection: { id: data.id || id, type } }, '', window.location.href)
      }

      setActiveCollection({
        id: data.id || id,
        type,
        name: decodeHtmlEntities(data.name || data.title || 'Collection'),
        image: imgUrl,
        year: data.year || '',
        artist: artistNames,
        songCount: normalized.length,
        description: decodeHtmlEntities(data.description || '')
      })
      setTracks(normalized)
      setHasMore(false)
      setIsLoading(false)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }

    const cachedData = peekCollectionCached(id, type)
    if (cachedData) {
      applyFetchedCollection(cachedData)
      return
    }

    setIsLoading(true)
    try {
      const data = await fetchCollectionCached(id, type)
      if (collectionReqRef.current !== reqId) return
      applyFetchedCollection(data)
    } catch (err) {
      if (collectionReqRef.current === reqId) showToast(err.message || 'Could not load collection', true)
    } finally {
      if (collectionReqRef.current === reqId) setIsLoading(false)
    }
  }, [cards, library, route, showToast])

  useEffect(() => {
    if (activeCollection?.type !== 'liked') return
    setTracks(library.likes)
    setActiveCollection((prev) => (prev ? { ...prev, songCount: library.likes.length, image: library.likes[0]?.image || '' } : prev))
  }, [activeCollection?.type, library.likes])

  useEffect(() => {
    if (!activeCollection?.isCustom) return
    const updated = library.playlists.find((p) => p.id === activeCollection.id)
    if (updated) {
      setActiveCollection((prev) => (prev ? { ...prev, name: updated.name, songCount: updated.trackCount } : prev))
    }
  }, [activeCollection?.id, activeCollection?.isCustom, library.playlists])

  const openPlaylistPicker = useCallback((track = null) => {
    if (!library.ensureSignedIn()) return
    setPlaylistModal({ open: true, track })
  }, [library])

  const handleRemoveFromCustomPlaylist = useCallback(async (track) => {
    if (!activeCollection?.isCustom || !track?.id) return
    const updated = await library.removeTrackFromPlaylist(activeCollection.id, track.id)
    if (updated) setTracks((prev) => prev.filter((t) => t.id !== track.id))
  }, [activeCollection, library])

  const handleRenameCustomPlaylist = useCallback(async (playlistId, name) => {
    const updated = await library.renamePlaylist(playlistId, name)
    if (updated) {
      setActiveCollection((prev) => (prev && prev.id === playlistId ? { ...prev, name: updated.name } : prev))
    }
    return Boolean(updated)
  }, [library])

  const handleDeleteCustomPlaylist = useCallback(async (playlistId) => {
    const ok = await library.deletePlaylist(playlistId)
    if (!ok) return
    setActiveCollection(null)
    setTracks([])
    setRoute('library')
    syncUrl({ nextRoute: 'library', push: false })
  }, [library, syncUrl])

  const playCollectionQuick = useCallback(async (id, type = 'playlists', { shufflePlay = false } = {}) => {
    if (!playbackSync.remoteActive && playbackContext?.id === id && player.stateRef.current.queue.length > 0 && !shufflePlay) {
      player.togglePlayPause()
      return
    }
    try {
      let list = []
      let sourceTitle = 'Collection'
      if (type === 'liked') {
        list = library.likes
        sourceTitle = 'Liked Songs'
      } else if (type === 'custom') {
        const d = await library.fetchCustomPlaylist(id)
        list = d.songs || []
        sourceTitle = d.name || 'Playlist'
      } else {
        const data = await fetchCollectionCached(id, type)
        list = ((type === 'artists' ? data.topSongs : data.songs) || []).map(normalizeTrack).filter(Boolean)
        sourceTitle = decodeHtmlEntities(data.name || data.title || 'Collection')
      }
      if (!list.length) return showToast('No playable tracks found', true)
      const shuffleEnabled = playbackSync.remoteActive
        ? Boolean(playbackSync.session?.shuffle)
        : player.stateRef.current.shuffle
      if (shufflePlay && !shuffleEnabled) {
        if (playbackSync.remoteActive) playbackSync.sendCommand('shuffle', { enabled: true })
        else player.toggleShuffle()
      }
      const idx = shufflePlay ? Math.floor(Math.random() * list.length) : 0
      startQueue(list, idx, { type, id, name: sourceTitle })
      showToast(`Playing “${sourceTitle}”`)
    } catch {
      showToast('Could not start playback', true)
    }
  }, [library, playbackContext?.id, playbackSync, player, showToast, startQueue])

  const enqueueCollection = useCallback(async (id, type = 'playlists') => {
    try {
      const data = type === 'custom'
        ? await library.fetchCustomPlaylist(id)
        : await fetchCollectionCached(id, type)
      const list = ((type === 'custom' ? data.songs : type === 'artists' ? data.topSongs : data.songs) || [])
        .map(normalizeTrack)
        .filter(Boolean)
      if (!list.length) return showToast('No playable tracks found', true)
      const sourceTitle = decodeHtmlEntities(data.name || data.title || 'Collection')
      if (playbackSync.remoteActive) {
        const base = playbackSync.session?.queue || []
        if (!playbackSync.session?.currentTrack && !base.length) {
          startQueue(list.slice(0, 20), 0, { type, id, name: sourceTitle })
        } else {
          playbackSync.sendCommand('setQueue', {
            queue: [...base, ...list.slice(0, 20)].slice(0, 40).map(toPlaybackTrack).filter(Boolean),
            currentIndex: Math.max(0, playbackSync.session?.currentIndex ?? 0)
          })
        }
      } else {
        list.slice(0, 20).forEach((t) => player.addToQueue(t))
      }
      showToast(`Added ${Math.min(20, list.length)} tracks to queue`)
    } catch {
      showToast('Could not add to queue', true)
    }
  }, [library, playbackSync, player, showToast, startQueue])

  useEffect(() => {
    const onPop = (e) => {
      const state = e.state || {}
      setIsFullScreen(Boolean(state.fullPlayer))
      collectionReqRef.current += 1
      abortRef.current?.abort()
      const col = state.appCollection
      if (col && (activeCollection?.id !== col.id || activeCollection?.type !== col.type)) {
        openCollection(col.id, col.type, { fromHistory: true })
        return
      }

      const params = new URLSearchParams(window.location.search)
      const nextRoute = parseRouteFromPath(window.location.pathname, params)
      const query = nextRoute === 'search' ? params.get('q') || '' : ''
      const type = VALID_TYPES.has(params.get('type')) ? params.get('type') : 'all'
      const lang = HOME_LANGS.find((item) =>
        item.toLowerCase() === String(state.appLang || params.get('lang') || '').toLowerCase()
      ) || resolveInitialLang(params)

      if (!col) {
        setActiveCollection(null)
        setTracks([])
        setCards([])
      }
      setRoute(nextRoute)
      setSearchInput(query)
      setSearchQuery(query)
      setSearchType(type)
      setHomeLang(lang)
      setIsLoading(false)
      if (query) {
        runSearch(query, 0, false, type)
      } else if (!col) {
        setOverview(null)
        setTotalResults(0)
        setHasMore(false)
        setIsSearching(false)
        setLoadError('')
      }
      requestAnimationFrame(() => window.scrollTo(0, Number(state.appScrollY) || 0))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [activeCollection, openCollection, runSearch])

  useEffect(() => {
    if (route === 'home') fetchHome(false)
  }, [fetchHome, route])

  const navigateRoute = useCallback((nextRoute, { focusSearch = false } = {}) => {
    const currentRoute = parseRouteFromPath(
      window.location.pathname,
      new URLSearchParams(window.location.search)
    )
    const hasCollection = Boolean(window.history.state?.appCollection)
    if (currentRoute === nextRoute && !hasCollection) {
      if (nextRoute === 'home') window.scrollTo({ top: 0, behavior: 'smooth' })
      if (nextRoute === 'search' && focusSearch) {
        requestAnimationFrame(() => {
          const input = window.matchMedia('(max-width: 767px)').matches
            ? mobileSearchInputRef.current
            : searchInputRef.current
          input?.focus()
        })
      }
      return
    }

    const push = currentRoute !== nextRoute || hasCollection
    setHistorySearchOpen(false)
    setLibrarySearchOpen(false)
    setActiveCollection(null)
    setTracks([])
    setCards([])
    if (nextRoute === 'home') {
      abortRef.current?.abort()
      setSearchInput('')
      setSearchQuery('')
      setOverview(null)
      setRoute('home')
      syncUrl({ nextRoute: 'home', q: '', push })
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    if (nextRoute === 'search') {
      setRoute('search')
      syncUrl({ nextRoute: 'search', push })
      if (focusSearch) {
        requestAnimationFrame(() => {
          const input = window.matchMedia('(max-width: 767px)').matches
            ? mobileSearchInputRef.current
            : searchInputRef.current
          input?.focus()
        })
      }
      return
    }
    if (nextRoute === 'library' || nextRoute === 'history') {
      setRoute(nextRoute)
      syncUrl({ nextRoute, push })
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [syncUrl])

  const handleDownload = useCallback(async (track) => {
    if (!track?.id || downloadingIds.has(track.id)) return
    setDownloadingIds((p) => new Set(p).add(track.id))
    showToast(`Downloading “${track.name}”...`)
    try {
      const { downloadTrackWithMetadata } = await import('../utils/audioTagger.js')
      const result = await downloadTrackWithMetadata(
        track,
        'embed',
        (stage) => showToast(`${track.name}: ${stage}`),
        '320kbps'
      )
      setDownloadedIds((p) => new Set(p).add(track.id))
      showToast(
        result.metadataEmbedded ? `Saved “${track.name}”` : `Saved “${track.name}” without metadata`,
        !result.metadataEmbedded
      )
    } catch (err) {
      showToast(err.message || 'Download failed', true)
    } finally {
      setDownloadingIds((p) => { const n = new Set(p); n.delete(track.id); return n })
    }
  }, [downloadingIds, showToast])

  const handleDownloadAll = async () => {
    if (!tracks.length || isDownloadingAll) return
    batchAbortRef.current?.abort()
    const ctrl = new AbortController()
    batchAbortRef.current = ctrl
    setIsDownloadingAll(true)
    let ok = 0
    let done = 0
    let idx = 0
    try {
      const { downloadTrackWithMetadata } = await import('../utils/audioTagger.js')
      const worker = async () => {
        while (idx < tracks.length && !ctrl.signal.aborted) {
          const track = tracks[idx++]
          setDownloadingIds((p) => new Set(p).add(track.id))
          try {
            await downloadTrackWithMetadata(track, 'embed', () => {}, '320kbps', ctrl.signal)
            if (!ctrl.signal.aborted) {
              setDownloadedIds((p) => new Set(p).add(track.id))
              ok++
            }
          } catch (err) {
            if (err?.name === 'AbortError') break
          } finally {
            if (!ctrl.signal.aborted) {
              done++
              showToast(`Saved ${done}/${tracks.length} tracks`)
            }
            setDownloadingIds((p) => { const n = new Set(p); n.delete(track.id); return n })
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(2, tracks.length) }, worker))
      if (!ctrl.signal.aborted) showToast(`Finished ${ok}/${tracks.length} tracks`)
    } finally {
      if (batchAbortRef.current === ctrl) {
        batchAbortRef.current = null
        setIsDownloadingAll(false)
      }
    }
  }

  const handleHomeCard = useCallback((id, type, item) => {
    if (type !== 'songs') return openCollection(id, type)
    const currentId = playbackSync.remoteActive
      ? playbackSync.session?.currentTrack?.id
      : player.stateRef.current.currentTrack?.id
    if (currentId === id) {
      if (playbackSync.remoteActive) playbackSync.sendCommand('toggle')
      else player.togglePlayPause()
      return
    }
    if (item) startQueue([item], 0, { type: 'songs', id: item.id, name: 'Discover' })
  }, [openCollection, playbackSync, player, startQueue])

  const handleGoToArtist = useCallback((artistName) => {
    const query = (artistName || '').trim()
    if (!query) return
    setActiveCollection(null)
    setRoute('search')
    setSearchType('artists')
    setSearchInput(query)
    setSearchQuery(query)
    runSearch(query, 0, false, 'artists')
  }, [runSearch])

  const handleGoToAlbum = useCallback((album) => {
    if (album?.id) {
      openCollection(album.id, 'albums')
    } else if (album?.name && album.name !== 'Single') {
      setActiveCollection(null)
      setRoute('search')
      setSearchType('albums')
      setSearchInput(album.name)
      setSearchQuery(album.name)
      runSearch(album.name, 0, false, 'albums')
    }
  }, [openCollection, runSearch])

  const handleShareTrack = useCallback(async (track) => {
    if (!track) return
    const name = track.name || track.title || 'Music'
    const url = new URL(window.location.origin)
    url.searchParams.set('q', name)
    url.searchParams.set('type', track.cardType || 'songs')
    const shareUrl = url.toString()
    try {
      if (navigator.share) {
        await navigator.share({ title: name, url: shareUrl })
        return
      }
      await navigator.clipboard?.writeText(shareUrl)
      showToast('Link copied')
    } catch (err) {
      if (err?.name !== 'AbortError') showToast('Could not share link', true)
    }
  }, [showToast])

  const handleCopyLyrics = useCallback(async (lyricsData) => {
    const text = lyricsData?.lines?.map((l) => l.text).filter(Boolean).join('\n') || ''
    if (!text) return
    try {
      await navigator.clipboard?.writeText(text)
      showToast('Lyrics copied')
    } catch {
      showToast('Could not copy lyrics', true)
    }
  }, [showToast])

  const bootActionsRef = useRef({ runSearch, initQ, initType })
  bootActionsRef.current = { runSearch, initQ, initType }

  useEffect(() => {
    const uid = library.user?.uid || ''
    if (!uid || bootedForUidRef.current === uid) return
    bootedForUidRef.current = uid
    if (bootActionsRef.current.initQ.trim()) {
      bootActionsRef.current.runSearch(bootActionsRef.current.initQ, 0, false, bootActionsRef.current.initType)
    }
  }, [library.user?.uid])

  // Global keyboard shortcuts (when Now Playing modal is closed)
  useEffect(() => {
    const onKey = (e) => {
      if (isFullScreen) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        navigateRoute('search', { focusSearch: true })
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.closest('button, a, [role="button"], [role="menuitem"], [role="slider"], [role="tab"], [role="radio"]'))
      ) return

      const now = Date.now()
      const lower = e.key.toLowerCase()
      if (lower === 'g') {
        gSequenceRef.current = now
        return
      }
      if (now - gSequenceRef.current < 900) {
        if (lower === 'h') {
          e.preventDefault()
          gSequenceRef.current = 0
          navigateRoute('home')
          return
        }
        if (lower === 'y') {
          e.preventDefault()
          gSequenceRef.current = 0
          navigateRoute('history')
          return
        }
      }

      if (e.code === 'Space') {
        e.preventDefault()
        player.togglePlayPause()
      } else if (e.key === '/') {
        e.preventDefault()
        navigateRoute('search', { focusSearch: true })
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault()
        player.playNext()
      } else if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault()
        player.playPrev()
      } else if (e.key === 'ArrowRight') {
        player.seek(player.audioRef.current.currentTime + 5)
      } else if (e.key === 'ArrowLeft') {
        player.seek(player.audioRef.current.currentTime - 5)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        player.changeVolume(player.stateRef.current.volume + 0.05)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        player.changeVolume(player.stateRef.current.volume - 0.05)
      } else if (lower === 'm') {
        player.changeVolume(player.stateRef.current.volume > 0 ? 0 : 0.8)
      } else if (lower === 'f' && player.stateRef.current.currentTrack) {
        openFullPlayer('artwork')
      } else if (lower === 'l' && player.stateRef.current.currentTrack) {
        library.toggleLike(player.stateRef.current.currentTrack)
      } else if (lower === 's') {
        player.toggleShuffle()
      } else if (lower === 'r') {
        player.toggleRepeat()
      } else if (e.key === '?') {
        if (window.matchMedia('(max-width: 767px)').matches) return
        e.preventDefault()
        setGlobalShortcutsOpen((v) => !v)
      } else if (e.key === 'Escape') {
        setGlobalShortcutsOpen(false)
        setPlaylistModal({ open: false, track: null })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isFullScreen, library, navigateRoute, openFullPlayer, player])

  // Home data composition by language filter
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

  const pinnedIdSet = useMemo(() => {
    const set = new Set()
    history.pinnedContexts.forEach((p) => {
      if (p?.key) set.add(p.key)
      if (p?.id) set.add(`${p.kind}:${p.id}`)
    })
    return set
  }, [history.pinnedContexts])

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

    // 1. Pinned & recently played contexts from Listening History first (no duplicate Liked Songs unless played)
    history.pinnedContexts.forEach(pushCandidate)
    history.recentContexts.forEach(pushCandidate)

    // 2. User playlists (if not already placed)
    library.playlists.slice(0, 2).forEach((pl) => {
      pushCandidate({
        key: `custom:${pl.id}`,
        kind: 'custom',
        id: pl.id,
        name: pl.name,
        image: pl.cover || '',
        sub: `${pl.trackCount || 0} tracks`
      })
    })

    // 3. Language-aware defaults from shelves (skip Hero lead & artists)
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
          sub: item.songCount
            ? `${item.songCount} tracks`
            : decodeHtmlEntities(item.subtitle || item.artist || (t === 'albums' ? 'Album' : 'Playlist'))
        })
      }
      if (out.length >= 6) break
    }
    return out.slice(0, 6)
  }, [featuredSlides, history.pinnedContexts, history.recentContexts, homeLang, homeShelves, langFeed?.shelves, library.playlists])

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

  const filteredEntries = useMemo(() => {
    const entries = tracks.map((track, idx) => ({ track, idx }))
    if (!activeCollection || !collectionFilter.trim()) return entries
    const q = collectionFilter.trim().toLowerCase()
    return entries.filter(({ track }) =>
      (track.name || '').toLowerCase().includes(q) || (track.artist || '').toLowerCase().includes(q)
    )
  }, [activeCollection, collectionFilter, tracks])

  const topResult = overview?.topResult || null
  const overviewEmpty = overview && !overview.topResult && !overview.songs.length && !overview.albums.length && !overview.artists.length && !overview.playlists.length

  const activeNavKey = activeCollection?.type === 'liked'
    ? 'liked'
    : activeCollection?.type === 'custom'
      ? 'custom'
      : activeCollection
        ? 'collection'
        : route

  const mobilePageTitle = activeCollection
    ? activeCollection.name
    : route === 'history'
      ? 'History'
      : route === 'library'
        ? 'Library'
        : route === 'search'
          ? 'Search'
          : 'Home'

  const handlePlayHistoryEntry = useCallback((entry, entryList = [], useResume = false) => {
    const playableList = (entryList.length ? entryList : [entry])
      .filter((e) => !e.unavailable)
      .map(entryToPlayableTrack)
      .filter(Boolean)
    if (!playableList.length) return
    const idx = Math.max(0, playableList.findIndex((t) => t.id === entry.trackId))
    const resumeAt = useResume && entry.lastPositionSeconds > 10 ? entry.lastPositionSeconds : 0
    startQueue(
      playableList,
      idx,
      { type: entry.contextType || 'queue', id: entry.contextId || '', name: entry.contextName || 'History' },
      resumeAt
    )
  }, [startQueue])

  const remotePlayback = playbackSync.remoteActive
  const displayTrack = remotePlayback ? playbackSync.session?.currentTrack : player.currentTrack
  const displayQueue = remotePlayback ? (playbackSync.session?.queue || []) : player.queue
  const displayIndex = remotePlayback ? (playbackSync.session?.currentIndex ?? -1) : player.currentIndex
  const displayPlaying = remotePlayback ? Boolean(playbackSync.session?.isPlaying) : player.isPlaying
  const displayShuffle = remotePlayback ? Boolean(playbackSync.session?.shuffle) : player.shuffle
  const displayRepeat = remotePlayback ? (playbackSync.session?.repeat || 'none') : player.repeat
  const displayVolume = remotePlayback ? (Number(playbackSync.session?.volume) || 0) : player.volume
  const displayPosition = remotePlayback
    ? playbackSync.remotePosition
    : (Number.isFinite(player.restoredPosition) ? player.restoredPosition : undefined)
  const displayDuration = remotePlayback
    ? Number(playbackSync.session?.duration) || Number(displayTrack?.duration) || 0
    : (Number.isFinite(player.restoredPosition) ? (Number(displayTrack?.duration) || undefined) : undefined)
  const togglePlayback = () => remotePlayback ? playbackSync.sendCommand('toggle') : player.togglePlayPause()
  const playNext = () => remotePlayback ? playbackSync.sendCommand('next') : player.playNext()
  const playPrevious = () => remotePlayback ? playbackSync.sendCommand('previous') : player.playPrev()
  const seekPlayback = (seconds) => remotePlayback
    ? playbackSync.sendCommand('seek', { seconds: Math.max(0, seconds) })
    : player.seek(seconds)
  const toggleShuffle = () => remotePlayback
    ? playbackSync.sendCommand('shuffle', { enabled: !displayShuffle })
    : player.toggleShuffle()
  const toggleRepeat = () => {
    const next = displayRepeat === 'none' ? 'all' : displayRepeat === 'all' ? 'one' : 'none'
    return remotePlayback ? playbackSync.sendCommand('repeat', { repeat: next }) : player.toggleRepeat()
  }
  const changeVolume = (volume) => remotePlayback
    ? playbackSync.sendCommand('volume', { volume: Math.max(0, Math.min(1, volume)) })
    : player.changeVolume(volume)
  const selectQueueTrack = (index) => {
    if (remotePlayback) {
      playbackSync.sendCommand('playQueue', {
        queue: displayQueue.slice(0, 40).map(toPlaybackTrack).filter(Boolean),
        currentIndex: index,
        position: 0,
        isPlaying: true
      })
    } else if (index === player.currentIndex) player.togglePlayPause()
    else player.playAtIndex(index)
  }
  const replacePlaybackQueue = (queue, currentIndex = displayIndex) => {
    if (!remotePlayback) return player.replaceQueue(queue, currentIndex)
    playbackSync.sendCommand('setQueue', {
      queue: queue.slice(0, 40).map(toPlaybackTrack).filter(Boolean),
      currentIndex: Math.max(0, currentIndex)
    })
  }
  const removePlaybackQueueItem = (index) => {
    if (!remotePlayback) return player.removeFromQueue(index)
    if (index === displayIndex || index < 0 || index >= displayQueue.length) return
    const queue = displayQueue.filter((_, queueIndex) => queueIndex !== index)
    replacePlaybackQueue(queue, index < displayIndex ? displayIndex - 1 : displayIndex)
  }
  const clearPlaybackQueueUpcoming = () => {
    if (!remotePlayback) return player.clearUpcoming()
    replacePlaybackQueue(displayQueue.slice(0, displayIndex + 1), displayIndex)
  }
  const reorderPlaybackQueue = (fromIndex, toIndex) => {
    if (!remotePlayback) return player.reorderQueue(fromIndex, toIndex)
    if (fromIndex === toIndex || fromIndex === displayIndex || toIndex === displayIndex) return
    const queue = [...displayQueue]
    const [moved] = queue.splice(fromIndex, 1)
    queue.splice(toIndex, 0, moved)
    const nextIndex = fromIndex < displayIndex && toIndex >= displayIndex
      ? displayIndex - 1
      : fromIndex > displayIndex && toIndex <= displayIndex
        ? displayIndex + 1
        : displayIndex
    replacePlaybackQueue(queue, nextIndex)
  }

  const isHomeView = !activeCollection && route === 'home'

  return (
    <div className={`shell-root ${displayTrack ? 'has-player' : ''} ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''} ${isKeyboardOpen ? 'is-keyboard-open' : ''}`}>
      <a href="#main-content" className="skip-to-content">Skip to content</a>

      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        activeRoute={activeNavKey}
        activeCollectionId={activeCollection?.id || ''}
        likesCount={library.likes.length}
        playlists={library.playlists}
        onNavigateRoute={(nextRoute) => navigateRoute(nextRoute, { focusSearch: nextRoute === 'search' })}
        onOpenLiked={() => openCollection('liked', 'liked')}
        onOpenPlaylist={(id) => openCollection(id, 'custom')}
        onCreatePlaylist={() => openPlaylistPicker(null)}
      />

      <div className="shell-main-pane">
        <TopBar
          isScrolled={isScrolled}
          pageTitle={mobilePageTitle}
          canGoBack={Boolean(activeCollection)}
          mobileSearchActive={
            !activeCollection &&
            ((route === 'history' && historySearchOpen) || (route === 'library' && librarySearchOpen))
          }
          mobileSearchLabel={
            !activeCollection && route === 'history'
              ? 'Search history'
              : !activeCollection && route === 'library'
                ? 'Filter library'
                : 'Search music'
          }
          onOpenMobileSearch={() => {
            if (!activeCollection && route === 'history') {
              setHistorySearchOpen((v) => !v)
            } else if (!activeCollection && route === 'library') {
              setLibrarySearchOpen((v) => !v)
            } else {
              navigateRoute('search', { focusSearch: true })
            }
          }}
          onGoBack={() => {
            if (activeCollection) {
              if (window.history.state?.appCollection?.id === activeCollection.id) return window.history.back()
              setActiveCollection(null)
              setTracks([])
              if (cachedCards.length) setCards(cachedCards)
            }
          }}
          searchInputValue={searchInput}
          onSearchChange={(val) => {
            setSearchInput(val)
            if (val.trim() && route !== 'search') {
              setActiveCollection(null)
              setRoute('search')
            }
          }}
          onSearchSubmit={(q) => {
            const clean = (q || searchInput).trim()
            setActiveCollection(null)
            setRoute('search')
            setSearchQuery(clean)
            runSearch(clean, 0, false, searchType)
          }}
          onSelectSongSuggestion={(track) => {
            if (track?.id) startQueue([track], 0, { type: 'songs', id: track.id, name: 'Search' })
          }}
          onOpenCollection={openCollection}
          onSearchClear={() => {
            setSearchInput('')
            setSearchQuery('')
            setOverview(null)
            setTracks([])
            setCards([])
            syncUrl({ nextRoute: 'search', q: '', push: false })
          }}
          isSearching={isSearching}
          searchInputRef={searchInputRef}
          user={library.user}
          themePreference={themePreference}
          onSelectTheme={onSelectTheme}
          likesCount={library.likes.length}
          playlistsCount={library.playlists.length}
          historyCount={history.entries.length}
          onOpenShortcuts={() => setGlobalShortcutsOpen(true)}
          onSignOut={library.signOutUser}
        />

        <main
          id="main-content"
          className="container"
          onTouchStart={handleHomeTouchStart}
          onTouchMove={handleHomeTouchMove}
          onTouchEnd={handleHomeTouchEnd}
          onTouchCancel={() => { pullStartRef.current = null; pullDistanceRef.current = 0; setPullDistance(0) }}
        >
          {isHomeView && (pullDistance > 0 || isRefreshingHome) && (
            <div
              className="home-pull-indicator"
              style={{ height: isRefreshingHome ? 42 : pullDistance }}
              role="status"
              aria-live="polite"
            >
              <RefreshCw size={16} className={isRefreshingHome ? 'spin' : ''} />
              <span>{isRefreshingHome ? 'Refreshing' : pullDistance >= 58 ? 'Release to refresh' : 'Pull to refresh'}</span>
            </div>
          )}
          {isHomeView && (
            <div className="home-canvas">
              <div className="home-top-strip">
                <div className="home-filter-row">
                  <LanguageChips
                    languages={HOME_LANGS}
                    selected={homeLang}
                    onSelect={handleSelectLanguage}
                  />
                  <button
                    type="button"
                    className="home-refresh-pill"
                    onClick={() => fetchHome(true)}
                    disabled={isRefreshingHome}
                    aria-label="Refresh home shelves"
                    title="Refresh feed"
                  >
                    <RefreshCw size={16} className={isRefreshingHome ? 'spin' : ''} />
                  </button>
                </div>
              </div>

              {(isLoading || (homeLang !== 'All' && isLoadingLang && visibleHomeShelves.length === 0)) ? (
                <PageFallbackSkeleton />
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

                  <RecentlyPlayedShelf
                    entries={history.recentlyPlayed}
                    hasUnfinished={history.hasUnfinishedTrack}
                    currentTrackId={displayTrack?.id || ''}
                    isPlaying={displayPlaying}
                    onPlayEntry={(entry, useResume) => {
                      if (displayTrack?.id === entry.trackId && !useResume) {
                        togglePlayback()
                        return
                      }
                      handlePlayHistoryEntry(entry, history.recentlyPlayed, useResume)
                    }}
                    onSeeAll={() => navigateRoute('history')}
                  />

                  {quickAccessItems.length > 0 && (
                    <section className="qa-section" aria-labelledby="quick-access-heading">
                      <h2 id="quick-access-heading" className="section-heading">Quick access</h2>
                      <div className="qa-grid">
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
                            onShare={(ent) => handleShareTrack({ name: ent.name, cardType: ent.kind })}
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
                              if (HOME_LANGS.includes(shelf.language)) handleSelectLanguage(shelf.language)
                              else {
                                setSearchInput(shelf.title)
                                setSearchType('playlists')
                                runSearch(shelf.title, 0, false, 'playlists')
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
          )}

          {!activeCollection && route === 'library' && (
            <Suspense fallback={<PageFallbackSkeleton />}>
              <LazyLibraryPage
                likes={library.likes}
                playlists={library.playlists}
                loading={library.libraryLoading}
                mobileSearchOpen={librarySearchOpen}
                onCloseMobileSearch={() => setLibrarySearchOpen(false)}
                onOpenLiked={() => openCollection('liked', 'liked')}
                onPlayLiked={() => {
                  if (library.likes.length) startQueue(library.likes, 0, { type: 'liked', id: 'liked', name: 'Liked Songs' })
                }}
                onOpenPlaylist={(id) => openCollection(id, 'custom')}
                onPlayPlaylist={(pl) => playCollectionQuick(pl.id, 'custom')}
                onCreatePlaylist={() => openPlaylistPicker(null)}
              />
            </Suspense>
          )}

          {!activeCollection && route === 'history' && (
            <Suspense fallback={<PageFallbackSkeleton />}>
              <LazyHistoryPage
                entries={history.entries}
                isPaused={history.isPaused}
                currentTrackId={displayTrack?.id || ''}
                isPlaying={displayPlaying}
                likedIds={library.likedIds}
                mobileSearchOpen={historySearchOpen}
                onCloseMobileSearch={() => setHistorySearchOpen(false)}
                onTogglePaused={history.togglePaused}
                onClearAll={history.clearAllHistory}
                onRemoveEntry={history.removeEntryWithUndo}
                onRemoveMany={history.removeManyEntries}
                onPlayEntry={(entry, filteredList) => handlePlayHistoryEntry(entry, filteredList, false)}
                onPlayNext={(entry) => {
                  const t = entryToPlayableTrack(entry)
                  if (t) playNextInPlaybackQueue(t)
                }}
                onAddToQueue={(entry) => {
                  const t = entryToPlayableTrack(entry)
                  if (t) addToPlaybackQueue(t)
                }}
                onAddToPlaylist={(entry) => {
                  const t = entryToPlayableTrack(entry)
                  if (t) openPlaylistPicker(t)
                }}
                onToggleLike={(entry) => {
                  const t = entryToPlayableTrack(entry)
                  if (t) library.toggleLike(t)
                }}
                onGoToArtist={handleGoToArtist}
                onBrowseTrending={() => navigateRoute('home')}
              />
            </Suspense>
          )}

          {!activeCollection && route === 'search' && (
            <>
              <form
                className="mobile-search-entry"
                role="search"
                onSubmit={(event) => {
                  event.preventDefault()
                  const query = searchInput.trim()
                  if (query) {
                    setSearchQuery(query)
                    runSearch(query, 0, false, searchType)
                  }
                }}
              >
                <Search size={18} aria-hidden="true" />
                <input
                  ref={mobileSearchInputRef}
                  type="search"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                  placeholder="Search songs, artists, playlists"
                  aria-label="Search songs, artists, playlists"
                  enterKeyHint="search"
                />
                {isSearching && <Loader2 size={17} className="spin" aria-label="Searching" />}
              </form>
              {Boolean(searchQuery.trim()) ? (
                <div className="search-controls-row">
                  <nav className="cat-tabs search-cat-bar" role="tablist" aria-label="Search filter">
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
                <div className="empty-state">
                  <Search size={30} strokeWidth={1.5} />
                  <h2>Search songs, artists, and playlists</h2>
                  <p>Enter a song, artist, or playlist to search.</p>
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
                          <button type="button" className="see-all-btn" onClick={() => { setSearchType('songs'); runSearch(searchQuery, 0, false, 'songs') }}>
                            See all
                          </button>
                        </div>
                        <div className="track-list compact">
                          {overview.songs.map((track, idx) => (
                            <TrackRow
                              key={track.id}
                              track={track}
                              index={idx}
                              compact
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
                        <button type="button" className="see-all-btn" onClick={() => { setSearchType('albums'); runSearch(searchQuery, 0, false, 'albums') }}>See all</button>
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
                        <button type="button" className="see-all-btn" onClick={() => { setSearchType('artists'); runSearch(searchQuery, 0, false, 'artists') }}>See all</button>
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
                        <button type="button" className="see-all-btn" onClick={() => { setSearchType('playlists'); runSearch(searchQuery, 0, false, 'playlists') }}>See all</button>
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
                <div className="track-list">
                  {tracks.map((track, idx) => (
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
                  ))}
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

              {isLoading && searchQuery.trim() && tracks.length === 0 && cards.length === 0 && !overview && (
                <PageFallbackSkeleton />
              )}
            </>
          )}

          {activeCollection && (
            <>
              <CollectionHero
                collection={activeCollection}
                onPlayAll={() => {
                  if (!tracks.length) return
                  startQueue(tracks, 0, { type: activeCollection.type, id: activeCollection.id, name: activeCollection.name || '' })
                }}
                onShuffleAll={() => {
                  if (!tracks.length) return
                  if (!displayShuffle) toggleShuffle()
                  startQueue(
                    tracks,
                    Math.floor(Math.random() * tracks.length),
                    { type: activeCollection.type, id: activeCollection.id, name: activeCollection.name || '' }
                  )
                }}
                onDownloadAll={handleDownloadAll}
                isDownloadingAll={isDownloadingAll}
                onRenameCollection={handleRenameCustomPlaylist}
                onDeleteCollection={handleDeleteCustomPlaylist}
              />

              {tracks.length > 0 && (
                <div className="track-table-bar">
                  <div className="track-table-cols" aria-hidden="true">
                    <span>#</span>
                    <span>Title</span>
                    <span>Duration</span>
                  </div>
                  <div className="collection-filter">
                    <Search size={13} />
                    <input
                      type="search"
                      placeholder="Filter in playlist"
                      value={collectionFilter}
                      onChange={(e) => setCollectionFilter(e.target.value)}
                      aria-label="Filter tracks"
                    />
                    {collectionFilter && (
                      <button type="button" onClick={() => setCollectionFilter('')} aria-label="Clear filter">
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
              )}

              {filteredEntries.length > 0 && (
                <div className="track-list">
                  {filteredEntries.map(({ track, idx }) => (
                    <TrackRow
                      key={`${track.id}-${idx}`}
                      track={track}
                      index={idx}
                      isCurrent={displayTrack?.id === track.id}
                      isPlaying={displayPlaying}
                      isBuffering={player.isBuffering}
                      hideAlbum
                      onPlay={(t, realIdx) => {
                        if (displayTrack?.id === t.id) togglePlayback()
                        else startQueue(tracks, realIdx, { type: activeCollection.type, id: activeCollection.id, name: activeCollection.name || '' })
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
                      onRemoveFromPlaylist={activeCollection.isCustom ? handleRemoveFromCustomPlaylist : undefined}
                    />
                  ))}
                </div>
              )}

              {!isLoading && tracks.length === 0 && (
                <div className="empty-state">
                  <h3>{activeCollection.type === 'liked' ? 'No liked songs yet' : 'This playlist is empty'}</h3>
                  <p>
                    {activeCollection.type === 'liked'
                      ? 'Tap the heart on any song to save it here.'
                      : 'Search for tracks and add them to this playlist.'}
                  </p>
                  <button type="button" className="empty-action-btn" onClick={() => navigateRoute('search', { focusSearch: true })}>
                    <Search size={14} />
                    <span>Search music</span>
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {displayTrack && (
        <PlayerBar
          audioRef={player.audioRef}
          currentTrack={displayTrack}
          isPlaying={displayPlaying}
          isBuffering={player.isBuffering}
          shuffle={displayShuffle}
          repeat={displayRepeat}
          volume={displayVolume}
          queueCount={Math.max(0, displayQueue.length - displayIndex - 1)}
          isLiked={Boolean(displayTrack?.id && library.likedIds.has(displayTrack.id))}
          currentTimeOverride={displayPosition}
          durationOverride={displayDuration}
          onTogglePlayPause={togglePlayback}
          onPlayPrev={playPrevious}
          onPlayNext={playNext}
          onToggleShuffle={toggleShuffle}
          onToggleRepeat={toggleRepeat}
          onSeek={seekPlayback}
          onVolumeChange={changeVolume}
          onToggleLike={(track) => library.toggleLike(track)}
          onOpenNowPlaying={() => openFullPlayer('artwork')}
          onOpenLyrics={() => openFullPlayer('lyrics')}
          onOpenQueue={() => openFullPlayer('queue')}
          onGoToArtist={handleGoToArtist}
          onPreloadNowPlaying={preloadNowPlaying}
        />
      )}

      {(playerMounted || isFullScreen) && (
        <Suspense fallback={null}>
          <LazyFullScreenPlayer
            isOpen={isFullScreen}
            onClose={closeFullPlayer}
            onOpenDevices={playbackSync.openDevicePicker}
            audioRef={player.audioRef}
            currentTrack={displayTrack}
            currentTimeOverride={displayPosition}
            durationOverride={displayDuration}
            playingFrom={remotePlayback ? `Playing on ${playbackSync.activeDevice?.name || 'another device'}` : playbackContext?.name || ''}
            isPlaying={displayPlaying}
            isBuffering={player.isBuffering}
            shuffle={displayShuffle}
            repeat={displayRepeat}
            volume={displayVolume}
            playbackRate={player.playbackRate}
            initialTab={fsTab}
            queue={displayQueue}
            currentIndex={displayIndex}
            onSelectTrack={selectQueueTrack}
            onTogglePlayPause={togglePlayback}
            onPlayPrev={playPrevious}
            onPlayNext={playNext}
            onToggleShuffle={toggleShuffle}
            onToggleRepeat={toggleRepeat}
            onSeek={seekPlayback}
            onVolumeChange={changeVolume}
            onPlaybackRateChange={player.changePlaybackRate}
            onRemoveFromQueue={removePlaybackQueueItem}
            onClearUpcoming={clearPlaybackQueueUpcoming}
            onReorderQueue={reorderPlaybackQueue}
            onPlayNextInQueue={playNextInPlaybackQueue}
            onDownload={handleDownload}
            onCopyLyrics={handleCopyLyrics}
            onShareTrack={handleShareTrack}
            onGoToAlbum={handleGoToAlbum}
            onGoToArtist={handleGoToArtist}
            sleepTimerMode={player.sleepTimerMode}
            sleepRemainingSec={player.sleepRemainingSec}
            onSetSleepTimer={player.setSleepTimer}
            isDownloading={downloadingIds.has(displayTrack?.id)}
            isDownloaded={downloadedIds.has(displayTrack?.id)}
            isLiked={Boolean(displayTrack?.id && library.likedIds.has(displayTrack.id))}
            onToggleLike={library.toggleLike}
            onAddToPlaylist={openPlaylistPicker}
          />
        </Suspense>
      )}

      {playbackSync.isDevicePickerOpen && (
        <Suspense fallback={null}>
          <LazyDevicePicker
            isOpen={playbackSync.isDevicePickerOpen}
            onClose={playbackSync.closeDevicePicker}
            deviceId={playbackSync.deviceId}
            devices={playbackSync.devices}
            activeDeviceId={playbackSync.session?.activeDeviceId || ''}
            transferringTo={playbackSync.transferringTo}
            hasPlayback={Boolean(playbackSync.session?.currentTrack || player.currentTrack)}
            onTransfer={async (targetDeviceId) => {
              const ok = await playbackSync.transferTo(targetDeviceId)
              if (ok) playbackSync.closeDevicePicker()
            }}
          />
        </Suspense>
      )}

      {globalShortcutsOpen && (
        <Suspense fallback={null}>
          <LazyShortcutsModal isOpen={globalShortcutsOpen} onClose={() => setGlobalShortcutsOpen(false)} />
        </Suspense>
      )}

      {playlistModal.open && (
        <Suspense fallback={null}>
          <LazyPlaylistModal
            isOpen={playlistModal.open}
            onClose={() => setPlaylistModal({ open: false, track: null })}
            track={playlistModal.track}
            playlists={library.playlists}
            onAddToPlaylist={library.addTrackToPlaylist}
            onCreatePlaylist={library.createPlaylist}
          />
        </Suspense>
      )}
    </div>
  )
}
