import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { decodeHtmlEntities, fetchCollectionCached, normalizeTrack, peekCollectionCached } from '../utils/helpers.js'
import { useLibraryContext } from './LibraryContext.jsx'
import { usePlaybackContext } from './PlaybackContext.jsx'

const VALID_TYPES = new Set(['all', 'songs', 'albums', 'artists', 'playlists'])
const VALID_ROUTES = new Set(['home', 'search', 'library', 'history'])
export const HOME_LANGS = ['All', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Punjabi']
const LANG_STORAGE_KEY = 'music:home-lang'

const RouterContext = createContext(null)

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

/**
 * Manages client-side URL routing, active collection resolution, language filter,
 * search query parameters, and browser popstate synchronization.
 */
export function RouterProvider({ children }) {
  const { library, showToast } = useLibraryContext()
  const { setIsFullScreen } = usePlaybackContext()

  const searchInputRef = useRef(null)
  const mobileSearchInputRef = useRef(null)
  const collectionReqRef = useRef(0)

  const initialParams = useMemo(() => new URLSearchParams(window.location.search), [])
  const initQ = initialParams.get('q') || ''
  const initType = VALID_TYPES.has(initialParams.get('type')) ? initialParams.get('type') : 'all'
  const initRoute = parseRouteFromPath(window.location.pathname, initialParams)

  const [route, setRoute] = useState(initRoute)
  const [homeLang, setHomeLang] = useState(() => resolveInitialLang(initialParams))
  const [searchInput, setSearchInput] = useState(initQ)
  const [searchQuery, setSearchQuery] = useState(initQ)
  const [searchType, setSearchType] = useState(initType)
  const [songSort, setSongSort] = useState('smart')

  const [activeCollection, setActiveCollection] = useState(null)
  const [collectionTracks, setCollectionTracks] = useState([])
  const [collectionLoading, setCollectionLoading] = useState(false)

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

  const selectHomeLang = useCallback((lang) => {
    setHomeLang(lang)
    try { localStorage.setItem(LANG_STORAGE_KEY, lang) } catch {}
    syncUrl({ nextRoute: route, lang, push: false })
  }, [route, syncUrl])

  const focusSearchField = useCallback(() => {
    requestAnimationFrame(() => {
      const isMobile = window.matchMedia('(max-width: 959px)').matches
      const input = isMobile && mobileSearchInputRef.current
        ? mobileSearchInputRef.current
        : searchInputRef.current
      input?.focus()
    })
  }, [])

  const openCollection = useCallback(async (id, type = 'playlists', { fromHistory = false } = {}) => {
    const reqId = ++collectionReqRef.current
    window.scrollTo({ top: 0, behavior: 'instant' })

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
      setCollectionTracks(library.likes)
      setCollectionLoading(false)
      return
    }

    if (type === 'custom') {
      if (!library.user) {
        library.ensureSignedIn()
        return
      }
      setCollectionLoading(true)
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
        setCollectionTracks(data.songs)
        window.scrollTo({ top: 0, behavior: 'instant' })
      } catch (err) {
        if (collectionReqRef.current === reqId) showToast(err.message || 'Could not load playlist', true)
      } finally {
        if (collectionReqRef.current === reqId) setCollectionLoading(false)
      }
      return
    }

    const applyFetched = (data) => {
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
      setCollectionTracks(normalized)
      setCollectionLoading(false)
      window.scrollTo({ top: 0, behavior: 'instant' })
    }

    const cachedData = peekCollectionCached(id, type)
    if (cachedData) {
      applyFetched(cachedData)
      return
    }

    setCollectionLoading(true)
    try {
      const data = await fetchCollectionCached(id, type)
      if (collectionReqRef.current !== reqId) return
      applyFetched(data)
    } catch (err) {
      if (collectionReqRef.current === reqId) showToast(err.message || 'Could not load collection', true)
    } finally {
      if (collectionReqRef.current === reqId) setCollectionLoading(false)
    }
  }, [library, route, showToast])

  // Keep Liked Songs and custom playlist view headers live when mutations happen
  useEffect(() => {
    if (activeCollection?.type !== 'liked') return
    setCollectionTracks(library.likes)
    setActiveCollection((prev) => (prev ? { ...prev, songCount: library.likes.length, image: library.likes[0]?.image || '' } : prev))
  }, [activeCollection?.type, library.likes])

  useEffect(() => {
    if (!activeCollection?.isCustom) return
    const updated = library.playlists.find((p) => p.id === activeCollection.id)
    if (updated) {
      setActiveCollection((prev) => (prev ? { ...prev, name: updated.name, songCount: updated.trackCount } : prev))
    }
  }, [activeCollection?.id, activeCollection?.isCustom, library.playlists])

  const navigateRoute = useCallback((nextRoute, { focusSearch = false } = {}) => {
    const currentRoute = parseRouteFromPath(window.location.pathname, new URLSearchParams(window.location.search))
    const hasCollection = Boolean(window.history.state?.appCollection)
    if (currentRoute === nextRoute && !hasCollection) {
      if (nextRoute === 'home') window.scrollTo({ top: 0, behavior: 'smooth' })
      if (nextRoute === 'search' && focusSearch) focusSearchField()
      return
    }

    const push = currentRoute !== nextRoute || hasCollection
    setActiveCollection(null)
    setCollectionTracks([])
    if (nextRoute === 'home') {
      setSearchInput('')
      setSearchQuery('')
      setRoute('home')
      syncUrl({ nextRoute: 'home', q: '', push })
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    if (nextRoute === 'search') {
      setRoute('search')
      syncUrl({ nextRoute: 'search', push })
      if (focusSearch) focusSearchField()
      return
    }
    if (nextRoute === 'library' || nextRoute === 'history') {
      setRoute(nextRoute)
      syncUrl({ nextRoute, push })
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [focusSearchField, syncUrl])

  const goBackFromCollection = useCallback(() => {
    if (!activeCollection) return
    if (window.history.state?.appCollection?.id === activeCollection.id) {
      window.history.back()
    } else {
      setActiveCollection(null)
      setCollectionTracks([])
    }
  }, [activeCollection])

  const goToArtist = useCallback((artistName) => {
    const query = (artistName || '').trim()
    if (!query) return
    setActiveCollection(null)
    setRoute('search')
    setSearchType('artists')
    setSearchInput(query)
    setSearchQuery(query)
    syncUrl({ nextRoute: 'search', q: query, type: 'artists', push: true })
  }, [syncUrl])

  const goToAlbum = useCallback((album) => {
    if (album?.id) {
      openCollection(album.id, 'albums')
    } else if (album?.name && album.name !== 'Single') {
      setActiveCollection(null)
      setRoute('search')
      setSearchType('albums')
      setSearchInput(album.name)
      setSearchQuery(album.name)
      syncUrl({ nextRoute: 'search', q: album.name, type: 'albums', push: true })
    }
  }, [openCollection, syncUrl])

  // Browser back / forward handler
  useEffect(() => {
    const onPop = (e) => {
      const state = e.state || {}
      setIsFullScreen(Boolean(state.fullPlayer))
      collectionReqRef.current += 1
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
        setCollectionTracks([])
      }
      setRoute(nextRoute)
      setSearchInput(query)
      setSearchQuery(query)
      setSearchType(type)
      setHomeLang(lang)
      requestAnimationFrame(() => window.scrollTo(0, Number(state.appScrollY) || 0))
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [activeCollection, openCollection, setIsFullScreen])

  const activeNavKey = activeCollection?.type === 'liked'
    ? 'liked'
    : activeCollection?.type === 'custom'
      ? 'custom'
      : activeCollection
        ? 'collection'
        : route

  const backLabel = activeCollection
    ? (route === 'search' ? 'Search' : route === 'library' ? 'Library' : route === 'history' ? 'History' : 'Home')
    : ''

  const value = useMemo(() => ({
    route,
    setRoute,
    homeLang,
    selectHomeLang,
    searchInput,
    setSearchInput,
    searchQuery,
    setSearchQuery,
    searchType,
    setSearchType,
    songSort,
    setSongSort,
    searchInputRef,
    mobileSearchInputRef,
    activeCollection,
    setActiveCollection,
    collectionTracks,
    setCollectionTracks,
    collectionLoading,
    openCollection,
    goBackFromCollection,
    navigateRoute,
    syncUrl,
    goToArtist,
    goToAlbum,
    activeNavKey,
    backLabel
  }), [
    route,
    homeLang,
    selectHomeLang,
    searchInput,
    searchQuery,
    searchType,
    songSort,
    activeCollection,
    collectionTracks,
    collectionLoading,
    openCollection,
    goBackFromCollection,
    navigateRoute,
    syncUrl,
    goToArtist,
    goToAlbum,
    activeNavKey,
    backLabel
  ])

  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>
}

export function useRouterContext() {
  const ctx = useContext(RouterContext)
  if (!ctx) throw new Error('useRouterContext must be used inside RouterProvider')
  return ctx
}
