import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile
} from 'firebase/auth'
import { auth, googleProvider, isFirebaseConfigured } from '../lib/firebase.js'
import { apiUrl, normalizeTrack } from '../utils/helpers.js'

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

export function useAuthLibrary({ showToast, onRequireAuth }) {
  const [user, setUser] = useState(null)
  const [authReady, setAuthReady] = useState(!isFirebaseConfigured)
  const [libraryLoading, setLibraryLoading] = useState(false)
  const [likes, setLikes] = useState([])
  const [playlists, setPlaylists] = useState([])
  const libraryUidRef = useRef('')

  const authFetch = useCallback(async (endpoint, options = {}) => {
    const activeUser = auth?.currentUser
    if (!activeUser) throw new Error('Sign in required')
    const freshToken = await activeUser.getIdToken()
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
    const activeUser = auth?.currentUser
    if (!activeUser) {
      setLikes([])
      setPlaylists([])
      setLibraryLoading(false)
      return
    }
    const activeUid = activeUser.uid
    setLibraryLoading(true)
    try {
      const json = await authFetch('/api/me/library')
      if (auth?.currentUser?.uid !== activeUid) return
      const d = json.data || {}
      setLikes((d.likes || []).map(normalizeTrack).filter(Boolean))
      setPlaylists(Array.isArray(d.playlists) ? d.playlists : [])
    } catch (err) {
      if (auth?.currentUser?.uid === activeUid) {
        showToast(err.message || 'Could not load library', true)
      }
    } finally {
      if (auth?.currentUser?.uid === activeUid) setLibraryLoading(false)
    }
  }, [authFetch, showToast])

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthReady(true)
      return undefined
    }
    const unsub = onIdTokenChanged(auth, async (nextUser) => {
      const nextUid = nextUser?.uid || ''
      if (libraryUidRef.current !== nextUid) {
        libraryUidRef.current = nextUid
        setLikes([])
        setPlaylists([])
        setLibraryLoading(Boolean(nextUser))
      }
      setUser(nextUser ? {
        uid: nextUser.uid,
        email: nextUser.email || '',
        displayName: nextUser.displayName || '',
        photoURL: nextUser.photoURL || ''
      } : null)
      setAuthReady(true)
      if (nextUser) {
        refreshLibrary()
      } else {
        setLikes([])
        setPlaylists([])
        setLibraryLoading(false)
      }
    })
    return () => unsub()
  }, [refreshLibrary])

  const likedIds = useMemo(() => new Set(likes.map((t) => t.id)), [likes])

  const signInWithGoogle = useCallback(async () => {
    if (!auth || !googleProvider) throw new Error('Firebase is not configured yet')
    const cred = await signInWithPopup(auth, googleProvider)
    showToast(`Signed in as ${cred.user.displayName || cred.user.email}`)
    return cred.user
  }, [showToast])

  const signInWithEmail = useCallback(async (email, password) => {
    if (!auth) throw new Error('Firebase is not configured yet')
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password)
    showToast(`Signed in as ${cred.user.displayName || cred.user.email}`)
    return cred.user
  }, [showToast])

  const signUpWithEmail = useCallback(async (name, email, password) => {
    if (!auth) throw new Error('Firebase is not configured yet')
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
    if (name?.trim()) {
      await updateProfile(cred.user, { displayName: name.trim() }).catch(() => {})
    }
    showToast(`Welcome, ${name?.trim() || cred.user.email}`)
    return cred.user
  }, [showToast])

  const signOutUser = useCallback(async () => {
    if (!auth) return
    await signOut(auth)
    setLikes([])
    setPlaylists([])
    showToast('Signed out')
  }, [showToast])

  const resetPassword = useCallback(async (email) => {
    if (!auth) throw new Error('Firebase is not configured yet')
    await sendPasswordResetEmail(auth, email.trim())
    showToast('Password reset link sent to your email')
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
      // Revert on failure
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
    authReady,
    libraryLoading,
    likes,
    likedIds,
    playlists,
    refreshLibrary,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    signOutUser,
    resetPassword,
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
