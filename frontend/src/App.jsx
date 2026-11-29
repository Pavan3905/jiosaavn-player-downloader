import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Play, RefreshCw, ArrowUpRight, Heart, ListMusic, Music2, Search, X } from 'lucide-react'
import { Header } from './components/Header.jsx'
import { Sidebar } from './components/Sidebar.jsx'
import { TrackRow } from './components/TrackRow.jsx'
import { MusicCard } from './components/MusicCard.jsx'
import { HomeShelf } from './components/HomeShelf.jsx'
import { Player } from './components/Player.jsx'
import { FullScreenPlayer } from './components/FullScreenPlayer.jsx'
import { CollectionHero } from './components/CollectionHero.jsx'
import { QueueDrawer } from './components/QueueDrawer.jsx'
import { AccountModal } from './components/AccountModal.jsx'
import { PlaylistModal } from './components/PlaylistModal.jsx'
import { LandingPage } from './components/LandingPage.jsx'
import { AuthView } from './components/AuthView.jsx'
import { Toast } from './components/Toast.jsx'
import { usePlayer } from './hooks/usePlayer.js'
import { useAuthLibrary } from './hooks/useAuthLibrary.js'
import {
  apiUrl,
  decodeHtmlEntities,
  fetchCollectionCached,
  normalizeTrack,
  FALLBACK_COVER,
  handleImageError
} from './utils/helpers.js'
import { downloadTrackWithMetadata } from './utils/audioTagger.js'

const VALID_TYPES = new Set(['all', 'songs', 'albums', 'artists', 'playlists'])
const SEARCH_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' }
]
const HOME_LANGS = ['All', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Punjabi']
const HOME_CLIENT_TTL_MS = 2 * 60 * 1000
const QUEUE_DOCK_MIN_WIDTH = 1280
const MOBILE_NAV_MAX_WIDTH = 960

export default function App() {
  const searchInputRef = useRef(null)
  const abortRef = useRef(null)
  const homeCacheRef = useRef(null)
  const loadingMoreRef = useRef(false)
  const sentinelRef = useRef(null)
  const collectionReqRef = useRef(0)
  const batchAbortRef = useRef(null)

  const [theme, setTheme] = useState(() => (
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  ))

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#111210' : '#f0efea')
  }, [theme])

  const [toast, setToast] = useState({ message: '', isError: false, isVisible: false })
  const toastTimerRef = useRef(null)
  const showToast = useCallback((message, isError = false) => {
    clearTimeout(toastTimerRef.current)
    setToast({ message, isError, isVisible: true })
    toastTimerRef.current = setTimeout(() => setToast((p) => ({ ...p, isVisible: false })), 2600)
  }, [])

  const initialParams = new URLSearchParams(window.location.search)
  const initQ = initialParams.get('q') || ''
  const initType = VALID_TYPES.has(initialParams.get('type')) ? initialParams.get('type') : 'all'

  const [searchInput, setSearchInput] = useState(initQ)
  const [searchQuery, setSearchQuery] = useState(initQ)
  const [searchType, setSearchType] = useState(initType)
  const [songSort, setSongSort] = useState('smart')
  const [homeShelves, setHomeShelves] = useState([])
  const [homeLang, setHomeLang] = useState('All')
  const [isRefreshingHome, setIsRefreshingHome] = useState(false)

  const [overview, setOverview] = useState(null)
  const [tracks, setTracks] = useState([])
  const [cards, setCards] = useState([])
  const [cachedCards, setCachedCards] = useState([])
  const [activeCollection, setActiveCollection] = useState(null)
  const [page, setPage] = useState(0)
  const [totalResults, setTotalResults] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isSearching, setIsSearching] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [downloadingIds, setDownloadingIds] = useState(() => new Set())
  const [downloadedIds, setDownloadedIds] = useState(() => new Set())
  const [isDownloadingAll, setIsDownloadingAll] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [collectionFilter, setCollectionFilter] = useState('')
  const [isQueueDocked, setIsQueueDocked] = useState(() => (
    typeof window !== 'undefined' ? window.innerWidth >= QUEUE_DOCK_MIN_WIDTH : true
  ))
  const [isFullScreen, setIsFullScreen] = useState(false)
  const [fsTab, setFsTab] = useState('artwork')
  const [isQueueOpen, setIsQueueOpen] = useState(false)
  const [isAccountOpen, setIsAccountOpen] = useState(false)
  const [playlistModal, setPlaylistModal] = useState({ open: false, track: null })
  const [authScreen, setAuthScreen] = useState(null)
  const bootedForUidRef = useRef('')

  const library = useAuthLibrary({
    showToast,
    onRequireAuth: () => setAuthScreen('signin')
  })

  const player = usePlayer({
    showToast,
    persistKey: library.user?.uid ? `music:player:${library.user.uid}` : ''
  })

  useEffect(() => {
    const onResize = () => {
      const width = window.innerWidth
      setIsQueueDocked(width >= QUEUE_DOCK_MIN_WIDTH)
      if (width <= MOBILE_NAV_MAX_WIDTH) setSidebarCollapsed(false)
      else setMobileNavOpen(false)
    }
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    const overlayOpen = isFullScreen || (isQueueOpen && !isQueueDocked) || isAccountOpen || playlistModal.open || mobileNavOpen
    document.body.style.overflow = overlayOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [isFullScreen, isQueueOpen, isQueueDocked, isAccountOpen, playlistModal.open, mobileNavOpen])

  useEffect(() => {
    setCollectionFilter('')
    batchAbortRef.current?.abort()
  }, [activeCollection?.id])

  useEffect(() => () => {
    batchAbortRef.current?.abort()
  }, [])

  const syncUrl = useCallback((q, type) => {
    const url = new URL(window.location.href)
    if (q) { url.searchParams.set('q', q); url.searchParams.set('type', type) }
    else { url.searchParams.delete('q'); url.searchParams.delete('type') }
    window.history.replaceState({ ...window.history.state, appQuery: q, appType: type }, '', url.toString())
  }, [])

  const fetchHome = useCallback(async (forceRefresh = false) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    if (forceRefresh) setIsRefreshingHome(true)
    else setIsLoading(true)
    setLoadError('')
    setActiveCollection(null)
    setOverview(null)
    setTracks([])
    setCards([])
    setHasMore(false)

    const cached = homeCacheRef.current
    if (!forceRefresh && cached && Date.now() - cached.ts < HOME_CLIENT_TTL_MS) {
      setHomeShelves(cached.shelves)
      setIsLoading(false)
      return
    }

    try {
      const res = await fetch(apiUrl(forceRefresh ? '/api/home?refresh=1' : '/api/home'), { signal: ctrl.signal })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      const shelves = (json.data?.shelves || [])
        .map((s) => ({
          ...s,
          items: (s.items || []).map((item) => (
            item.cardType === 'songs' || item.type === 'song'
              ? { ...(normalizeTrack(item) || item), cardType: 'songs' }
              : item
          ))
        }))
        .filter((s) => s.items.length > 0)

      if (ctrl.signal.aborted || abortRef.current !== ctrl) return
      if (!shelves.length) throw new Error('Empty feed')
      homeCacheRef.current = { shelves, ts: Date.now() }
      setHomeShelves(shelves)
      if (forceRefresh) showToast('Feed refreshed')
    } catch (err) {
      if (!ctrl.signal.aborted && abortRef.current === ctrl && err.name !== 'AbortError') {
        setLoadError('Could not load music feed. Please try again.')
      }
    } finally {
      if (abortRef.current === ctrl) {
        setIsLoading(false)
        setIsRefreshingHome(false)
      }
    }
  }, [showToast])

  const runSearch = useCallback(async (query, pageNum = 0, append = false, category = searchType, sortMode = songSort) => {
    const trimmed = (query || '').trim()
    if (!trimmed) {
      syncUrl('', category)
      fetchHome(false)
      return
    }
    syncUrl(trimmed, category)
    setLoadError('')

    if (!append) {
      abortRef.current?.abort()
      abortRef.current = new AbortController()
      setActiveCollection(null)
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
          songs: (d.songs || []).map(normalizeTrack).filter(Boolean),
          albums: d.albums || [],
          artists: d.artists || [],
          playlists: d.playlists || [],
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
        if (append) {
          setTracks((prev) => {
            const seen = new Set(prev.map((t) => t.id))
            return [...prev, ...normalized.filter((t) => !seen.has(t.id))]
          })
        } else {
          setTracks(normalized)
        }
      } else {
        setTracks([])
        setCards((prev) => {
          if (!append) return normalized
          const seen = new Set(prev.map((c) => c.id))
          return [...prev, ...normalized.filter((c) => !seen.has(c.id))]
        })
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
  }, [fetchHome, player, searchType, songSort, syncUrl])

  // Live Spotify-style search-as-you-type
  useEffect(() => {
    const trimmed = searchInput.trim()
    if (trimmed === searchQuery.trim()) return
    const timer = setTimeout(() => {
      setSearchQuery(trimmed)
      runSearch(trimmed, 0, false, searchType)
    }, trimmed ? 260 : 0)
    return () => clearTimeout(timer)
  }, [searchInput, searchQuery, searchType, runSearch])

  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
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
        window.history.pushState({ ...window.history.state, appCollection: { id: 'liked', type: 'liked' } }, '', window.location.href)
      }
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
          window.history.pushState({ ...window.history.state, appCollection: { id: data.id || id, type: 'custom' } }, '', window.location.href)
        }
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
        if (collectionReqRef.current === reqId) {
          showToast(err.message || 'Could not load playlist', true)
        }
      } finally {
        if (collectionReqRef.current === reqId) setIsLoading(false)
      }
      return
    }

    setIsLoading(true)

    try {
      const data = await fetchCollectionCached(id, type)
      if (collectionReqRef.current !== reqId) return
      const list = (type === 'artists' ? data.topSongs : data.songs) || []
      const normalized = list.map(normalizeTrack).filter(Boolean)
      const imgUrl = (Array.isArray(data.image) && data.image.at(-1)?.url) || (typeof data.image === 'string' ? data.image : '') || ''
      const artistNames = data.artists?.primary?.map((a) => a.name).join(', ') || data.artist || ''

      if (!fromHistory) {
        window.history.replaceState({ ...window.history.state, appScrollY: window.scrollY }, '', window.location.href)
        window.history.pushState({ ...window.history.state, appCollection: { id: data.id || id, type } }, '', window.location.href)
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
      window.scrollTo({ top: 0, behavior: 'instant' })
    } catch (err) {
      if (collectionReqRef.current === reqId) {
        showToast(err.message || 'Could not load collection', true)
      }
    } finally {
      if (collectionReqRef.current === reqId) {
        setIsLoading(false)
      }
    }
  }, [cards, library, showToast])

  useEffect(() => {
    if (activeCollection?.type !== 'liked') return
    setTracks(library.likes)
    setActiveCollection((prev) => (prev && prev.type === 'liked'
      ? { ...prev, songCount: library.likes.length, image: library.likes[0]?.image || '' }
      : prev))
  }, [activeCollection?.type, library.likes])

  const openPlaylistPicker = useCallback((track = null) => {
    if (!library.ensureSignedIn()) return
    setPlaylistModal({ open: true, track })
  }, [library])

  const handleRemoveFromCustomPlaylist = useCallback(async (track) => {
    if (!activeCollection?.isCustom || !track?.id) return
    const updated = await library.removeTrackFromPlaylist(activeCollection.id, track.id)
    if (!updated) return
    setTracks((prev) => prev.filter((item) => item.id !== track.id))
    setActiveCollection((prev) => (prev && prev.id === activeCollection.id
      ? { ...prev, songCount: Math.max(0, (prev.songCount || 1) - 1), image: updated.cover || '' }
      : prev))
  }, [activeCollection, library])

  const handleRenameCustomPlaylist = useCallback(async (playlistId, name) => {
    const updated = await library.renamePlaylist(playlistId, name)
    if (!updated) return false
    setActiveCollection((prev) => (prev && prev.id === playlistId ? { ...prev, name: updated.name } : prev))
    return true
  }, [library])

  const handleDeleteCustomPlaylist = useCallback(async (playlistId) => {
    const ok = await library.deletePlaylist(playlistId)
    if (!ok) return
    if (window.history.state?.appCollection?.id === playlistId) {
      window.history.back()
      return
    }
    setActiveCollection(null)
    setTracks([])
    fetchHome(false)
  }, [fetchHome, library])

  const playCollectionQuick = useCallback(async (id, type = 'playlists') => {
    try {
      const data = await fetchCollectionCached(id, type)
      const list = ((type === 'artists' ? data.topSongs : data.songs) || []).map(normalizeTrack).filter(Boolean)
      if (!list.length) return showToast('No playable tracks found', true)
      player.playQueue(list, 0)
      showToast(`Playing “${decodeHtmlEntities(data.name || data.title || 'Collection')}”`)
    } catch {
      showToast('Could not start playback', true)
    }
  }, [player, showToast])

  useEffect(() => {
    const onPop = (e) => {
      collectionReqRef.current += 1
      const col = e.state?.appCollection
      if (col) return openCollection(col.id, col.type, { fromHistory: true })
      setActiveCollection(null)
      setTracks([])
      setIsLoading(false)
      requestAnimationFrame(() => window.scrollTo(0, Number(e.state?.appScrollY) || 0))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [openCollection])

  const handleDownload = useCallback(async (track) => {
    if (!track?.id || downloadingIds.has(track.id)) return
    setDownloadingIds((p) => new Set(p).add(track.id))
    showToast(`Downloading “${track.name}”...`)
    try {
      const result = await downloadTrackWithMetadata(
        track,
        'embed',
        (stage) => showToast(`${track.name}: ${stage}`),
        '320kbps'
      )
      setDownloadedIds((p) => new Set(p).add(track.id))
      showToast(
        result.metadataEmbedded
          ? `✓ Saved “${track.name}”`
          : `Saved “${track.name}” without metadata`,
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
    let untagged = 0
    let done = 0
    let idx = 0
    const worker = async () => {
      while (idx < tracks.length && !ctrl.signal.aborted) {
        const track = tracks[idx++]
        setDownloadingIds((p) => new Set(p).add(track.id))
        try {
          const result = await downloadTrackWithMetadata(track, 'embed', () => {}, '320kbps', ctrl.signal)
          if (!ctrl.signal.aborted) {
            setDownloadedIds((p) => new Set(p).add(track.id))
            ok++
            if (!result.metadataEmbedded) untagged++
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
    try {
      await Promise.all(Array.from({ length: Math.min(2, tracks.length) }, worker))
      if (!ctrl.signal.aborted) {
        showToast(
          untagged
            ? `Finished ${ok}/${tracks.length}; ${untagged} saved without metadata`
            : `✓ Finished ${ok}/${tracks.length} tracks`,
          untagged > 0
        )
      }
    } finally {
      if (batchAbortRef.current === ctrl) {
        batchAbortRef.current = null
        setIsDownloadingAll(false)
      }
    }
  }

  const handleHomeCard = useCallback((id, type, item) => {
    if (type !== 'songs') return openCollection(id, type)
    if (player.stateRef.current.currentTrack?.id === id) return player.togglePlayPause()
    if (item) player.playQueue([item], 0)
  }, [openCollection, player])

  const handleClearSearch = () => {
    abortRef.current?.abort()
    setSearchInput('')
    setSearchQuery('')
    setOverview(null)
    setActiveCollection(null)
    setTotalResults(0)
    setLoadError('')
    syncUrl('', searchType)
    fetchHome(false)
  }

  const bootActionsRef = useRef({ runSearch, fetchHome, initQ, initType })
  bootActionsRef.current = { runSearch, fetchHome, initQ, initType }

  useEffect(() => {
    if (!library.authReady) return
    const uid = library.user?.uid || ''
    if (!uid) {
      if (bootedForUidRef.current) {
        bootedForUidRef.current = ''
        batchAbortRef.current?.abort()
        abortRef.current?.abort()
        player.audioRef.current?.pause()
        setIsFullScreen(false)
        setIsQueueOpen(false)
        setIsAccountOpen(false)
        setPlaylistModal((p) => (p.open || p.track ? { open: false, track: null } : p))
        setActiveCollection(null)
        setSearchInput('')
        setSearchQuery('')
        setOverview(null)
        setTracks([])
        setCards([])
        syncUrl('', 'all')
      }
      return
    }
    setAuthScreen((s) => (s ? null : s))
    if (bootedForUidRef.current === uid) return
    bootedForUidRef.current = uid
    if (bootActionsRef.current.initQ.trim()) {
      bootActionsRef.current.runSearch(bootActionsRef.current.initQ, 0, false, bootActionsRef.current.initType)
    } else {
      bootActionsRef.current.fetchHome(false)
    }
  }, [library.authReady, library.user?.uid])

  useEffect(() => {
    const onKey = (e) => {
      if (!library.user) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        searchInputRef.current?.focus()
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.closest('button, a, [role="button"], [role="menuitem"], [role="slider"], [role="tab"]'))
      ) return
      if (e.code === 'Space') { e.preventDefault(); player.togglePlayPause() }
      else if (e.key === '/') { e.preventDefault(); searchInputRef.current?.focus() }
      else if (e.key === 'ArrowRight') player.seek(player.audioRef.current.currentTime + 5)
      else if (e.key === 'ArrowLeft') player.seek(player.audioRef.current.currentTime - 5)
      else if (e.key === 'ArrowUp') { e.preventDefault(); player.changeVolume(player.stateRef.current.volume + 0.05) }
      else if (e.key === 'ArrowDown') { e.preventDefault(); player.changeVolume(player.stateRef.current.volume - 0.05) }
      else if (e.key === 'm' || e.key === 'M') player.changeVolume(player.stateRef.current.volume > 0 ? 0 : 0.8)
      else if ((e.key === 'f' || e.key === 'F') && player.stateRef.current.currentTrack) { setFsTab('artwork'); setIsFullScreen((v) => !v) }
      else if ((e.key === 'l' || e.key === 'L') && player.stateRef.current.currentTrack && !isFullScreen) { setFsTab('lyrics'); setIsFullScreen(true) }
      else if (e.key === 'q' || e.key === 'Q') setIsQueueOpen((v) => !v)
      else if (e.key === 's' || e.key === 'S') player.toggleShuffle()
      else if (e.key === 'r' || e.key === 'R') player.toggleRepeat()
      else if (e.key === 'Escape') {
        setIsFullScreen(false)
        setIsQueueOpen(false)
        setIsAccountOpen(false)
        setPlaylistModal({ open: false, track: null })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isFullScreen, player])

  const isDiscover = !searchQuery.trim() && !activeCollection
  const filteredHomeShelves = homeLang === 'All'
    ? homeShelves
    : homeShelves.filter((s) => s.language?.toLowerCase() === homeLang.toLowerCase() || s.key === 'latest-playlists' || s.key === 'trending-now')

  const spotlight = homeShelves.find((s) => s.key === 'latest-playlists')?.items?.[0]
    || homeShelves[0]?.items?.[0]
    || null

  const handleShareTrack = useCallback(async (track) => {
    if (!track) return
    const url = new URL(window.location.origin)
    url.searchParams.set('q', track.name)
    url.searchParams.set('type', 'songs')
    const shareUrl = url.toString()
    const shareText = `${track.name} — ${track.artist}`
    try {
      if (navigator.share) {
        await navigator.share({ title: track.name, text: shareText, url: shareUrl })
        return
      }
      await navigator.clipboard?.writeText(shareUrl)
      showToast('Track link copied')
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

  const topResult = overview?.topResult || null

  const overviewEmpty = overview && !overview.topResult && !overview.songs.length && !overview.albums.length && !overview.artists.length && !overview.playlists.length

  const filteredEntries = useMemo(() => {
    const entries = tracks.map((track, idx) => ({ track, idx }))
    if (!activeCollection || !collectionFilter.trim()) return entries
    const q = collectionFilter.trim().toLowerCase()
    return entries.filter(({ track }) =>
      (track.name || '').toLowerCase().includes(q) || (track.artist || '').toLowerCase().includes(q)
    )
  }, [activeCollection, collectionFilter, tracks])

  const quickResumeItems = useMemo(() => {
    if (!library.user) return []
    const items = [
      {
        key: 'liked',
        kind: 'liked',
        id: 'liked',
        name: 'Liked Songs',
        image: library.likes[0]?.image || '',
        sub: `${library.likes.length} ${library.likes.length === 1 ? 'song' : 'songs'}`
      },
      ...library.playlists.slice(0, 3).map((pl) => ({
        key: `custom-${pl.id}`,
        kind: 'custom',
        id: pl.id,
        name: pl.name,
        image: pl.cover || '',
        sub: `Playlist · ${pl.trackCount || 0}`
      }))
    ]
    const firstShelfItems = homeShelves.flatMap((s) => s.items || [])
    for (const item of firstShelfItems) {
      if (items.length >= 6) break
      const t = item.cardType || 'playlists'
      if (t === 'artists') continue
      if (items.some((x) => x.id === item.id)) continue
      const img = (Array.isArray(item.image) && item.image.at(-1)?.url) || (typeof item.image === 'string' ? item.image : '') || ''
      items.push({
        key: `home-${t}-${item.id}`,
        kind: t,
        id: item.id,
        item,
        name: decodeHtmlEntities(item.name || item.title || ''),
        image: img,
        sub: decodeHtmlEntities(item.subtitle || item.artist || (t === 'albums' ? 'Album' : 'Playlist'))
      })
    }
    return items.slice(0, 6)
  }, [homeShelves, library.likes, library.playlists, library.user])

  const handleGoBack = useCallback(() => {
    if (activeCollection) {
      if (window.history.state?.appCollection?.id === activeCollection.id) return window.history.back()
      setActiveCollection(null)
      setTracks([])
      if (cachedCards.length) setCards(cachedCards)
      else if (searchQuery.trim()) runSearch(searchQuery, 0, false, searchType)
      else fetchHome(false)
      return
    }
    if (searchQuery.trim()) handleClearSearch()
  }, [activeCollection, cachedCards, fetchHome, runSearch, searchQuery, searchType])

  const sidebarView = activeCollection?.type === 'liked'
    ? 'liked'
    : activeCollection?.type === 'custom'
      ? 'custom'
      : activeCollection
        ? 'collection'
        : searchQuery.trim()
          ? 'search'
          : 'home'

  if (!library.authReady) {
    return (
      <div className="auth-boot" aria-busy="true" aria-label="Loading">
        <div className="auth-boot-orb">
          <Music2 size={24} />
        </div>
        <Toast message={toast.message} isError={toast.isError} isVisible={toast.isVisible} />
      </div>
    )
  }

  if (!library.user) {
    return (
      <>
        {authScreen ? (
          <AuthView
            initialMode={authScreen}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            isConfigured={library.isConfigured}
            onBack={() => setAuthScreen(null)}
            onSignInGoogle={library.signInWithGoogle}
            onSignInEmail={library.signInWithEmail}
            onSignUpEmail={library.signUpWithEmail}
            onResetPassword={library.resetPassword}
          />
        ) : (
          <LandingPage
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            onOpenAuth={(mode) => setAuthScreen(mode)}
          />
        )}
        <Toast message={toast.message} isError={toast.isError} isVisible={toast.isVisible} />
      </>
    )
  }

  return (
    <div className={`web-shell ${player.currentTrack ? 'has-player' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar
        collapsed={sidebarCollapsed}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
        activeView={sidebarView}
        activeCollectionId={activeCollection?.id || ''}
        likesCount={library.likes.length}
        playlists={library.playlists}
        onGoHome={handleClearSearch}
        onFocusSearch={() => {
          setTimeout(() => searchInputRef.current?.focus(), 20)
        }}
        onOpenLiked={() => openCollection('liked', 'liked')}
        onOpenPlaylist={(id) => openCollection(id, 'custom')}
        onCreatePlaylist={() => openPlaylistPicker(null)}
      />

      <div className="web-workspace">
        <div className="web-main-pane">
          <Header
            searchInputValue={searchInput}
            onSearchChange={setSearchInput}
            onSearchSubmit={() => {
              const q = searchInput.trim()
              setSearchQuery(q)
              runSearch(q, 0, false, searchType)
            }}
            onSelectRecent={(query) => {
              setSearchInput(query)
              setSearchQuery(query)
              runSearch(query, 0, false, searchType)
            }}
            onSearchClear={handleClearSearch}
            isSearching={isSearching}
            theme={theme}
            onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            searchInputRef={searchInputRef}
            user={library.user}
            onOpenAccount={() => setIsAccountOpen(true)}
            onOpenMobileNav={() => setMobileNavOpen(true)}
            canGoBack={Boolean(activeCollection || searchQuery.trim())}
            onGoBack={handleGoBack}
          />

          <main className="container">
            {isDiscover && !isLoading && (
              <section className="home-welcome" aria-label="Welcome back">
                <div className="home-welcome-head">
                  <div className="home-heading-copy">
                    <span className="home-eyebrow">YOUR LISTENING SPACE</span>
                    <h1>Discover</h1>
                    <p>Music for wherever the day takes you.</p>
                  </div>
                  <button
                    type="button"
                    className="home-refresh-btn"
                    onClick={() => fetchHome(true)}
                    disabled={isRefreshingHome}
                    title="Refresh discovery feed"
                    aria-label="Refresh discovery feed"
                  >
                    <RefreshCw size={15} className={isRefreshingHome ? 'spin' : ''} />
                  </button>
                </div>

                {spotlight && (
                  <section className="discover-spotlight" aria-label="Featured music">
                    <img
                      className="spotlight-backdrop"
                      src={(Array.isArray(spotlight.image) && spotlight.image.at(-1)?.url) || spotlight.image || FALLBACK_COVER}
                      alt=""
                      aria-hidden="true"
                      onError={handleImageError}
                    />
                    <div className="spotlight-cover-wrap">
                      <img
                        className="spotlight-cover"
                        src={(Array.isArray(spotlight.image) && spotlight.image.at(-1)?.url) || spotlight.image || FALLBACK_COVER}
                        alt=""
                        onError={handleImageError}
                      />
                    </div>
                    <div className="spotlight-copy">
                      <span className="spotlight-kicker">A GOOD PLACE TO START</span>
                      <h2>{decodeHtmlEntities(spotlight.name || spotlight.title || 'A new discovery')}</h2>
                      <p>{decodeHtmlEntities(spotlight.subtitle || spotlight.artist || spotlight.language || 'A handpicked listen for right now')}</p>
                      <button
                        type="button"
                        className="spotlight-play"
                        onClick={() => {
                          const type = spotlight.cardType || 'playlists'
                          if (type === 'songs') handleHomeCard(spotlight.id, type, spotlight)
                          else playCollectionQuick(spotlight.id, type)
                        }}
                      >
                        <Play size={15} fill="currentColor" />
                        <span>Listen now</span>
                      </button>
                    </div>
                  </section>
                )}

                {quickResumeItems.length > 0 && (
                  <section className="quick-access" aria-labelledby="quick-access-title">
                    <h2 className="quick-access-title" id="quick-access-title">Quick access</h2>
                    <div className="quick-resume-grid">
                      {quickResumeItems.map((entry) => {
                        const openEntry = () => {
                          if (entry.kind === 'liked') openCollection('liked', 'liked')
                          else if (entry.kind === 'custom') openCollection(entry.id, 'custom')
                          else handleHomeCard(entry.id, entry.kind, entry.item)
                        }
                        return (
                          <div key={entry.key} className="resume-tile">
                            <button
                              type="button"
                              className="resume-open"
                              onClick={openEntry}
                              aria-label={`Open ${entry.name}`}
                            >
                              <span className={`resume-thumb ${entry.kind === 'liked' ? 'is-liked' : ''}`}>
                                {entry.kind === 'liked' && !entry.image ? (
                                  <Heart size={20} fill="currentColor" />
                                ) : entry.image ? (
                                  <img src={entry.image} alt="" onError={handleImageError} />
                                ) : (
                                  <ListMusic size={20} />
                                )}
                              </span>
                              <span className="resume-meta">
                                <strong>{entry.name}</strong>
                                <span>{entry.sub}</span>
                              </span>
                            </button>
                            {entry.kind !== 'artists' && (
                              <button
                                type="button"
                                className="resume-play-fab"
                                onClick={() => {
                                  if (entry.kind === 'liked') {
                                    if (library.likes.length) player.playQueue(library.likes, 0)
                                    else openCollection('liked', 'liked')
                                  } else if (entry.kind === 'custom') {
                                    library.fetchCustomPlaylist(entry.id).then((d) => {
                                      if (d.songs.length) player.playQueue(d.songs, 0)
                                      else openCollection(entry.id, 'custom')
                                    }).catch(() => openCollection(entry.id, 'custom'))
                                  } else if (entry.kind === 'songs') {
                                    handleHomeCard(entry.id, 'songs', entry.item)
                                  } else {
                                    playCollectionQuick(entry.id, entry.kind)
                                  }
                                }}
                                aria-label={`Play ${entry.name}`}
                              >
                                <Play size={15} fill="currentColor" />
                              </button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </section>
                )}
              </section>
            )}

            {isDiscover && homeShelves.length > 0 && (
              <div className="quick-pills" role="tablist" aria-label="Filter home by language">
                {HOME_LANGS.map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    role="tab"
                    aria-selected={homeLang === lang}
                    className={`quick-pill ${homeLang === lang ? 'active' : ''}`}
                    onClick={() => setHomeLang(lang)}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            )}

        {/* Search Category Bar (Spotify-style) */}
        {Boolean(searchQuery.trim()) && !activeCollection && (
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
                {[
                  { id: 'smart', label: 'Best' },
                  { id: 'latest', label: 'Latest' }
                ].map((opt) => (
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
        )}

        {activeCollection && (
          <>
            <CollectionHero
              collection={activeCollection}
              onPlayAll={() => tracks.length && player.playQueue(tracks, 0)}
              onShuffleAll={() => {
                if (!tracks.length) return
                if (!player.shuffle) player.toggleShuffle()
                player.playQueue(tracks, Math.floor(Math.random() * tracks.length))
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
                <label className="collection-filter-wrap" htmlFor="collection-filter">
                  <Search size={13} className="collection-filter-ico" />
                  <input
                    id="collection-filter"
                    name="collectionFilter"
                    type="search"
                    placeholder="Filter tracks..."
                    value={collectionFilter}
                    onChange={(e) => setCollectionFilter(e.target.value)}
                  />
                </label>
              </div>
            )}
          </>
        )}

        {/* Spotify-style Unified "All" Search Overview */}
        {!isLoading && !activeCollection && searchQuery.trim() && searchType === 'all' && overview && !overviewEmpty && (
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
                      if (topResult._kind === 'songs') player.playQueue([topResult], 0)
                      else openCollection(topResult.id, topResult._kind)
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        if (topResult._kind === 'songs') player.playQueue([topResult], 0)
                        else openCollection(topResult.id, topResult._kind)
                      }
                    }}
                  >
                    <img
                      src={(Array.isArray(topResult.image) && topResult.image.at(-1)?.url) || topResult.image || FALLBACK_COVER}
                      alt={topResult.name}
                      className={`top-result-img ${topResult._kind === 'artists' ? 'round' : ''}`}
                      onError={handleImageError}
                    />
                    <div className="top-result-title">{decodeHtmlEntities(topResult.name || topResult.title)}</div>
                    <div className="top-result-sub">
                      <span>{decodeHtmlEntities(topResult.artist || topResult.subtitle || '')}</span>
                      <span className="top-result-badge">{topResult._kind.slice(0, -1)}</span>
                    </div>
                    <button
                      type="button"
                      className="top-result-fab"
                      onClick={(e) => {
                        e.stopPropagation()
                        if (topResult._kind === 'songs') player.playQueue([topResult], 0)
                        else if (topResult._kind === 'artists') openCollection(topResult.id, 'artists')
                        else playCollectionQuick(topResult.id, topResult._kind)
                      }}
                      aria-label="Play top result"
                    >
                      {topResult._kind === 'artists' ? <ArrowUpRight size={18} /> : <Play size={18} fill="currentColor" />}
                    </button>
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
                    {overview.songs.slice(0, 5).map((track, idx) => (
                      <TrackRow
                        key={track.id}
                        track={track}
                        index={idx}
                        isCurrent={player.currentTrack?.id === track.id}
                        isPlaying={player.isPlaying}
                        isBuffering={player.isBuffering}
                        onPlay={(t) => (player.stateRef.current.currentTrack?.id === t.id ? player.togglePlayPause() : player.playQueue([t], 0))}
                        onAddToQueue={player.addToQueue}
                        onPlayNextInQueue={player.playNextInQueue}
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
                  {overview.albums.map((item) => <MusicCard key={item.id} item={item} type="albums" onClick={openCollection} onQuickPlay={playCollectionQuick} />)}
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
                  {overview.artists.map((item) => <MusicCard key={item.id} item={item} type="artists" onClick={openCollection} />)}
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
                  {overview.playlists.map((item) => <MusicCard key={item.id} item={item} type="playlists" onClick={openCollection} onQuickPlay={playCollectionQuick} />)}
                </div>
              </section>
            )}
          </div>
        )}

        {searchQuery.trim() && !activeCollection && searchType !== 'all' && (
          <div className="results-head">
            <h2>“{searchQuery.trim()}”</h2>
            {!isLoading && totalResults > 0 && <span>{totalResults.toLocaleString()} results</span>}
          </div>
        )}

        {filteredEntries.length > 0 && (activeCollection || (searchQuery.trim() && searchType === 'songs')) && (
          <div className="track-list">
            {filteredEntries.map(({ track, idx }) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                isCurrent={player.currentTrack?.id === track.id}
                isPlaying={player.isPlaying}
                isBuffering={player.isBuffering}
                hideAlbum={Boolean(activeCollection)}
                onPlay={(t, realIdx) => {
                  if (player.stateRef.current.currentTrack?.id === t.id) player.togglePlayPause()
                  else if (activeCollection) player.playQueue(tracks, realIdx)
                  else player.playQueue([t], 0)
                }}
                onAddToQueue={player.addToQueue}
                onPlayNextInQueue={player.playNextInQueue}
                onDownload={handleDownload}
                onAlbumClick={(id) => openCollection(id, 'albums')}
                isDownloading={downloadingIds.has(track.id)}
                isDownloaded={downloadedIds.has(track.id)}
                isLiked={library.likedIds.has(track.id)}
                onToggleLike={library.toggleLike}
                onAddToPlaylist={openPlaylistPicker}
                onRemoveFromPlaylist={activeCollection?.isCustom ? handleRemoveFromCustomPlaylist : undefined}
              />
            ))}
          </div>
        )}

        {activeCollection && !isLoading && tracks.length === 0 && (
          <div className="empty-state">
            <h3>{activeCollection.type === 'liked' ? 'No liked songs yet' : 'This playlist is empty'}</h3>
            <p>
              {activeCollection.type === 'liked'
                ? 'Search for tracks and tap the heart to save them here.'
                : 'Search for tracks and add them to this playlist.'}
            </p>
            <button type="button" className="empty-action-btn" onClick={() => searchInputRef.current?.focus()}>
              <Search size={14} />
              <span>Search music</span>
            </button>
          </div>
        )}

        {activeCollection && tracks.length > 0 && filteredEntries.length === 0 && (
          <div className="empty-state">
            <h3>No tracks match “{collectionFilter.trim()}”</h3>
            <p>Remove the filter to see all tracks in this collection.</p>
            <button type="button" className="empty-action-btn" onClick={() => setCollectionFilter('')}>
              <X size={14} />
              <span>Clear filter</span>
            </button>
          </div>
        )}

        {isDiscover && filteredHomeShelves.map((shelf) => (
          <HomeShelf
            key={shelf.key || shelf.title}
            shelf={shelf}
            onCardClick={handleHomeCard}
            onQuickPlay={playCollectionQuick}
            onQuickDownload={handleDownload}
            currentTrackId={player.currentTrack?.id}
            isPlaying={player.isPlaying}
            downloadingTrackIds={downloadingIds}
          />
        ))}

        {cards.length > 0 && !activeCollection && searchQuery.trim() && searchType !== 'songs' && searchType !== 'all' && (
          <div className="card-grid">
            {cards.map((item) => (
              <MusicCard key={item.id} item={item} type={searchType} onClick={openCollection} onQuickPlay={playCollectionQuick} />
            ))}
          </div>
        )}

        {hasMore && !activeCollection && searchQuery.trim() && searchType !== 'all' && (
          <div ref={sentinelRef} className="load-more">
            <Loader2 size={16} className="spin" />
            <span>Loading more {searchType}...</span>
          </div>
        )}

        {isLoading && tracks.length === 0 && cards.length === 0 && (isDiscover ? homeShelves.length === 0 : !overview) && (
          <div className="skeletons">
            {[1, 2, 3].map((row) => (
              <section key={row} className="sk-shelf">
                <div className="sk sk-title" />
                <div className="sk-rail">
                  {[1, 2, 3, 4, 5, 6].map((c) => (
                    <div key={c} className="sk-card">
                      <div className="sk sk-box" />
                      <div className="sk sk-line" />
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}

        {!isLoading && !activeCollection && (
          (isDiscover && homeShelves.length === 0) ||
          (searchQuery.trim() && searchType === 'all' && overviewEmpty) ||
          (searchQuery.trim() && searchType !== 'all' && tracks.length === 0 && cards.length === 0)
        ) && (
          <div className="empty-state">
            <h3>
              {loadError
                ? 'Could not load content'
                : searchQuery.trim()
                  ? `No results for “${searchQuery.trim()}”`
                  : 'Nothing here yet'}
            </h3>
            <p>
              {loadError || (searchQuery.trim()
                ? 'Try another title, artist, or spelling.'
                : 'Refresh the feed to try again.')}
            </p>
            {loadError ? (
              <button
                type="button"
                className="retry-btn"
                onClick={() => (searchQuery.trim() ? runSearch(searchQuery, 0, false, searchType) : fetchHome(true))}
              >
                <RefreshCw size={14} />
                <span>Retry</span>
              </button>
            ) : searchQuery.trim() ? (
              <button type="button" className="empty-action-btn" onClick={handleClearSearch}>
                <X size={14} />
                <span>Clear search</span>
              </button>
            ) : (
              <button type="button" className="retry-btn" onClick={() => fetchHome(true)}>
                <RefreshCw size={14} />
                <span>Refresh feed</span>
              </button>
            )}
          </div>
        )}
          </main>
        </div>

        {isQueueDocked && !isFullScreen && (
          <QueueDrawer
            isOpen={isQueueOpen}
            onClose={() => setIsQueueOpen(false)}
            queue={player.queue}
            currentIndex={player.currentIndex}
            currentTrack={player.currentTrack}
            isPlaying={player.isPlaying}
            onSelectTrack={(idx) => (idx === player.currentIndex ? player.togglePlayPause() : player.playAtIndex(idx))}
            onRemoveTrack={player.removeFromQueue}
            onClearUpcoming={player.clearUpcoming}
            onShareTrack={handleShareTrack}
            sleepTimerMode={player.sleepTimerMode}
            sleepRemainingSec={player.sleepRemainingSec}
            onSetSleepTimer={player.setSleepTimer}
            docked
          />
        )}
      </div>

      {player.currentTrack && (
        <Player
          audioRef={player.audioRef}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          isBuffering={player.isBuffering}
          shuffle={player.shuffle}
          repeat={player.repeat}
          volume={player.volume}
          queueCount={player.queue.length}
          onTogglePlayPause={player.togglePlayPause}
          onPlayPrev={player.playPrev}
          onPlayNext={player.playNext}
          onToggleShuffle={player.toggleShuffle}
          onToggleRepeat={player.toggleRepeat}
          onSeek={player.seek}
          onVolumeChange={player.changeVolume}
          onDownload={handleDownload}
          onOpenFullScreen={() => { setFsTab('artwork'); setIsFullScreen(true) }}
          onOpenLyrics={() => { setFsTab('lyrics'); setIsFullScreen(true) }}
          onToggleQueue={() => setIsQueueOpen((v) => !v)}
          onGoToAlbum={(album) => {
            if (album?.id) openCollection(album.id, 'albums')
            else if (album?.name && album.name !== 'Single') {
              setSearchType('albums')
              setSearchInput(album.name)
              setSearchQuery(album.name)
              runSearch(album.name, 0, false, 'albums')
            }
          }}
          isDownloading={downloadingIds.has(player.currentTrack?.id)}
          isDownloaded={downloadedIds.has(player.currentTrack?.id)}
          isLiked={Boolean(player.currentTrack?.id && library.likedIds.has(player.currentTrack.id))}
          onToggleLike={library.toggleLike}
          isQueueOpen={isQueueOpen}
        />
      )}

      <FullScreenPlayer
        isOpen={isFullScreen}
        onClose={() => setIsFullScreen(false)}
        audioRef={player.audioRef}
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        isBuffering={player.isBuffering}
        shuffle={player.shuffle}
        repeat={player.repeat}
        initialTab={fsTab}
        onTogglePlayPause={player.togglePlayPause}
        onPlayPrev={player.playPrev}
        onPlayNext={player.playNext}
        onToggleShuffle={player.toggleShuffle}
        onToggleRepeat={player.toggleRepeat}
        onSeek={player.seek}
        onDownload={handleDownload}
        onCopyLyrics={handleCopyLyrics}
        onToggleQueue={() => setIsQueueOpen((v) => !v)}
        queueCount={player.queue.length}
        onGoToAlbum={(album) => album?.id && openCollection(album.id, 'albums')}
        isDownloading={downloadingIds.has(player.currentTrack?.id)}
        isDownloaded={downloadedIds.has(player.currentTrack?.id)}
        isLiked={Boolean(player.currentTrack?.id && library.likedIds.has(player.currentTrack.id))}
        onToggleLike={library.toggleLike}
        onAddToPlaylist={openPlaylistPicker}
      />

      {(!isQueueDocked || isFullScreen) && (
        <QueueDrawer
          isOpen={isQueueOpen}
          onClose={() => setIsQueueOpen(false)}
          queue={player.queue}
          currentIndex={player.currentIndex}
          currentTrack={player.currentTrack}
          isPlaying={player.isPlaying}
          onSelectTrack={(idx) => (idx === player.currentIndex ? player.togglePlayPause() : player.playAtIndex(idx))}
          onRemoveTrack={player.removeFromQueue}
          onClearUpcoming={player.clearUpcoming}
          onShareTrack={handleShareTrack}
          sleepTimerMode={player.sleepTimerMode}
          sleepRemainingSec={player.sleepRemainingSec}
          onSetSleepTimer={player.setSleepTimer}
        />
      )}

      <AccountModal
        isOpen={isAccountOpen}
        onClose={() => setIsAccountOpen(false)}
        user={library.user}
        likesCount={library.likes.length}
        playlistsCount={library.playlists.length}
        onSignOut={library.signOutUser}
      />

      <PlaylistModal
        isOpen={playlistModal.open}
        onClose={() => setPlaylistModal({ open: false, track: null })}
        track={playlistModal.track}
        playlists={library.playlists}
        onCreatePlaylist={library.createPlaylist}
        onAddTrackToPlaylist={library.addTrackToPlaylist}
      />

      <Toast message={toast.message} isError={toast.isError} isVisible={toast.isVisible} />
    </div>
  )
}
