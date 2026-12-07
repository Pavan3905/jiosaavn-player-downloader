import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isFirebaseConfigured } from '../lib/firebaseConfig.js'
import { apiUrl, normalizeTrack } from '../utils/helpers.js'

const loadAuthActions = () => import('../lib/authActions.js')

const LIBRARY_CACHE_PREFIX = 'music:library-cache:v1:'

function readLibraryCache(uid) {
  if (!uid || typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(`${LIBRARY_CACHE_PREFIX}${uid}`)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    return {
      likes: Array.isArray(parsed.likes) ? parsed.likes.map(normalizeTrack).filter(Boolean) : [],
      playlists: Array.isArray(parsed.playlists) ? parsed.playlists : []
    }
  } catch {
    return null
  }
}

function writeLibraryCache(uid, likes, playlists) {
  if (!uid || typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      `${LIBRARY_CACHE_PREFIX}${uid}`,
      JSON.stringify({
        ts: Date.now(),
        likes: (likes || []).slice(0, 200).map(toTrackPayload),
        playlists: (playlists || []).slice(0, 100)
      })
    )
  } catch {}
}

function clearLibraryCache(uid) {
  if (!uid || typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(`${LIBRARY_CACHE_PREFIX}${uid}`)
  } catch {}
}

const toTrackPayload = (track) => ({
  id: track.id,
  name: track.name || 'Untitled',
  artist: track.artist || 'Various Artists',
  album: track.album ? {
    id: track.album.id || null,
    name: track.album.name || 'Single',
    url: track.album.url || ''
  } : undefined,
  duration: Number(track.duration) || 0,
  year: track.year ? String(track.year) : undefined,
  releaseDate: track.releaseDate ? String(track.releaseDate) : undefined,
  language: track.language || '',
  explicitContent: Boolean(track.explicitContent),
  url: track.url || '',
  image: track.image || '',
  coverImage: track.coverImage || track.image || '',
  hasLyrics: Boolean(track.hasLyrics),
  lyricsId: track.lyricsId || null
})

export function useAuthLibrary({ user, showToast, onRequireAuth }) {
  const initialUid = user?.uid || ''
  const initialCache = useMemo(() => readLibraryCache(initialUid), [])
  const [libraryLoading, setLibraryLoading] = useState(Boolean(initialUid && !initialCache))
  const [likes, setLikes] = useState(() => initialCache?.likes || [])
  const [playlists, setPlaylists] = useState(() => initialCache?.playlists || [])
  const libraryUidRef = useRef(initialUid)
  const hasCacheRef = useRef(Boolean(initialCache))

  const authFetch = useCallback(async (endpoint, options = {}) => {
    const { getCurrentIdToken } = await loadAuthActions()
    const freshToken = await getCurrentIdToken()
    const res = await fetch(apiUrl(endpoint), {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        Authorization: `Bearer ${freshToken}`
      }
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw new Error(json.message || `Request failed (${res.status})`)
    }
    return json
  }, [])

  const refreshLibrary = useCallback(async () => {
    const { waitForAuthUid } = await loadAuthActions()
    const activeUid = await waitForAuthUid()
    if (!activeUid) {
      if (!user?.uid) {
        setLikes([])
        setPlaylists([])
      }
      setLibraryLoading(false)
      return
    }
    if (!hasCacheRef.current) setLibraryLoading(true)
    try {
      const json = await authFetch('/api/me/library')
      if ((await waitForAuthUid()) !== activeUid) return
      const d = json.data || {}
      const nextLikes = (d.likes || []).map(normalizeTrack).filter(Boolean)
      const nextPlaylists = Array.isArray(d.playlists) ? d.playlists : []
      setLikes(nextLikes)
      setPlaylists(nextPlaylists)
      hasCacheRef.current = true
      writeLibraryCache(activeUid, nextLikes, nextPlaylists)
    } catch (err) {
      if (!hasCacheRef.current && (await waitForAuthUid()) === activeUid) {
        showToast(err.message || 'Could not load library', true)
      }
    } finally {
      if ((await waitForAuthUid()) === activeUid) setLibraryLoading(false)
    }
  }, [authFetch, showToast, user?.uid])

  useEffect(() => {
    const nextUid = user?.uid || ''
    if (libraryUidRef.current !== nextUid) {
      libraryUidRef.current = nextUid
      const cached = readLibraryCache(nextUid)
      hasCacheRef.current = Boolean(cached)
      setLikes(cached?.likes || [])
      setPlaylists(cached?.playlists || [])
      setLibraryLoading(Boolean(nextUid && !cached))
    }
    if (nextUid) {
      refreshLibrary()
    } else {
      hasCacheRef.current = false
      setLikes([])
      setPlaylists([])
      setLibraryLoading(false)
    }
  }, [user?.uid, refreshLibrary])

  useEffect(() => {
    if (user?.uid && (likes.length > 0 || playlists.length > 0)) {
      writeLibraryCache(user.uid, likes, playlists)
    }
  }, [user?.uid, likes, playlists])

  const likedIds = useMemo(() => new Set(likes.map((t) => t.id)), [likes])

  const signOutUser = useCallback(async () => {
    clearLibraryCache(libraryUidRef.current)
    const { signOutUser: firebaseSignOut } = await loadAuthActions()
    await firebaseSignOut()
    setLikes([])
    setPlaylists([])
    showToast('Signed out')
  }, [showToast])

  const ensureSignedIn = useCallback(() => {
    if (!user) {
      onRequireAuth?.()
      return false
    }
    return true
  }, [onRequireAuth, user])

  const toggleLike = useCallback(async (track) => {
    if (!track?.id || !ensureSignedIn()) return false
    const alreadyLiked = likedIds.has(track.id)

    // Optimistic update
    setLikes((prev) => (
      alreadyLiked ? prev.filter((t) => t.id !== track.id) : [track, ...prev.filter((t) => t.id !== track.id)]
    ))

    try {
      if (alreadyLiked) {
        await authFetch(`/api/me/likes/${encodeURIComponent(track.id)}`, { method: 'DELETE' })
        showToast(`Removed “${track.name}” from Liked Songs`)
      } else {
        await authFetch('/api/me/likes', {
          method: 'POST',
          body: JSON.stringify({ track: toTrackPayload(track) })
        })
        showToast(`Saved “${track.name}” to Liked Songs`)
      }
      return true
    } catch (err) {
      refreshLibrary()
      showToast(err.message || 'Could not update liked songs', true)
      return false
    }
  }, [authFetch, ensureSignedIn, likedIds, refreshLibrary, showToast])

  const createPlaylist = useCallback(async (name, initialTrack = null) => {
    if (!ensureSignedIn()) return null
    const cleanName = (name || '').trim()
    if (!cleanName) return null
    try {
      const json = await authFetch('/api/me/playlists', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanName,
          ...(initialTrack?.id ? { track: toTrackPayload(initialTrack) } : {})
        })
      })
      const created = json.data
      if (created) {
        setPlaylists((prev) => [created, ...prev])
        showToast(initialTrack ? `Created “${created.name}” & added song` : `Created “${created.name}”`)
      }
      return created
    } catch (err) {
      showToast(err.message || 'Could not create playlist', true)
      return null
    }
  }, [authFetch, ensureSignedIn, showToast])

  const renamePlaylist = useCallback(async (playlistId, name) => {
    if (!ensureSignedIn()) return null
    const cleanName = (name || '').trim()
    if (!cleanName) return null
    try {
      const json = await authFetch(`/api/me/playlists/${encodeURIComponent(playlistId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: cleanName })
      })
      const updated = json.data
      if (updated) {
        setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)))
        showToast(`Renamed to “${updated.name}”`)
      }
      return updated
    } catch (err) {
      showToast(err.message || 'Could not rename playlist', true)
      return null
    }
  }, [authFetch, ensureSignedIn, showToast])

  const deletePlaylist = useCallback(async (playlistId) => {
    if (!ensureSignedIn()) return false
    try {
      await authFetch(`/api/me/playlists/${encodeURIComponent(playlistId)}`, { method: 'DELETE' })
      setPlaylists((prev) => prev.filter((p) => p.id !== playlistId))
      showToast('Playlist deleted')
      return true
    } catch (err) {
      showToast(err.message || 'Could not delete playlist', true)
      return false
    }
  }, [authFetch, ensureSignedIn, showToast])

  const addTrackToPlaylist = useCallback(async (playlistId, track) => {
    if (!track?.id || !ensureSignedIn()) return null
    try {
      const json = await authFetch(`/api/me/playlists/${encodeURIComponent(playlistId)}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ track: toTrackPayload(track) })
      })
      const updated = json.data
      if (updated) {
        setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)))
        showToast(
          json.alreadyExists
            ? `Already in “${updated.name}”`
            : `Added “${track.name}” to “${updated.name}”`
        )
      }
      return updated
    } catch (err) {
      showToast(err.message || 'Could not add song to playlist', true)
      return null
    }
  }, [authFetch, ensureSignedIn, showToast])

  const removeTrackFromPlaylist = useCallback(async (playlistId, trackId) => {
    if (!ensureSignedIn()) return null
    try {
      const json = await authFetch(
        `/api/me/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(trackId)}`,
        { method: 'DELETE' }
      )
      const updated = json.data
      if (updated) {
        setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? updated : p)))
        showToast('Removed from playlist')
      }
      return updated
    } catch (err) {
      showToast(err.message || 'Could not remove song from playlist', true)
      return null
    }
  }, [authFetch, ensureSignedIn, showToast])

  const fetchCustomPlaylist = useCallback(async (playlistId) => {
    const json = await authFetch(`/api/me/playlists/${encodeURIComponent(playlistId)}`)
    const d = json.data || {}
    return {
      ...d,
      songs: (d.songs || []).map(normalizeTrack).filter(Boolean)
    }
  }, [authFetch])

  return {
    isConfigured: isFirebaseConfigured,
    user,
    authReady: true,
    libraryLoading,
    likes,
    likedIds,
    playlists,
    refreshLibrary,
    signOutUser,
    ensureSignedIn,
    toggleLike,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    fetchCustomPlaylist
  }
}
