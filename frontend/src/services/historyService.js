import { authRequest } from '../lib/apiClient.js'
import { loadAccountBootstrap } from '../lib/bootstrapCache.js'

export const MAX_HISTORY_ENTRIES = 500
const DB_NAME = 'music_listening_history_v1'
const STORE_NAME = 'history_scopes'
const CHANNEL_NAME = 'music-history-sync'
const instances = new Map()

function generateEntryId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `hist_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

function safeHttps(value) {
  if (typeof value !== 'string' || !value) return ''
  try {
    const u = new URL(value)
    return u.protocol === 'https:' ? value : ''
  } catch {
    return ''
  }
}

function openHistoryDb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME)
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function readFromIdb(storageKey) {
  const db = await openHistoryDb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(storageKey)
      req.onsuccess = () => resolve(req.result || null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function writeToIdb(storageKey, data) {
  const db = await openHistoryDb()
  if (!db) return false
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(data, storageKey)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

function readFromLocalStorage(storageKey) {
  if (typeof localStorage === 'undefined') return null
  try {
    const raw = localStorage.getItem(storageKey)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeToLocalStorageSafely(storageKey, payload) {
  if (typeof localStorage === 'undefined') return payload
  let current = payload
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(current))
      return current
    } catch {
      if (!Array.isArray(current.entries) || current.entries.length <= 20) break
      const trimmedCount = Math.max(20, current.entries.length - 50)
      current = { ...current, entries: current.entries.slice(0, trimmedCount) }
    }
  }
  return current
}

function normalizeHistoryEntry(raw) {
  if (!raw || !raw.trackId) return null
  return {
    id: raw.id || generateEntryId(),
    trackId: String(raw.trackId),
    title: String(raw.title || 'Untitled').slice(0, 300),
    artist: String(raw.artist || 'Various Artists').slice(0, 300),
    album: String(raw.album || '').slice(0, 300),
    albumId: raw.albumId ? String(raw.albumId) : null,
    artworkUrl: safeHttps(raw.artworkUrl || ''),
    duration: Math.max(0, Number(raw.duration) || 0),
    playedAt: raw.playedAt || new Date().toISOString(),
    listenedSeconds: Math.max(0, Math.round(Number(raw.listenedSeconds) || 0)),
    completed: Boolean(raw.completed),
    contextType: raw.contextType || 'queue',
    contextId: raw.contextId || '',
    contextName: raw.contextName || '',
    lastPositionSeconds: Math.max(0, Math.round(Number(raw.lastPositionSeconds) || 0)),
    unavailable: Boolean(raw.unavailable),
    trackSnapshot: raw.trackSnapshot || null
  }
}

function serializeForRemote(entry) {
  return {
    id: entry.id,
    trackId: entry.trackId,
    title: entry.title,
    artist: entry.artist,
    album: entry.album,
    albumId: entry.albumId,
    artworkUrl: safeHttps(entry.artworkUrl),
    duration: entry.duration,
    playedAt: entry.playedAt,
    listenedSeconds: entry.listenedSeconds,
    completed: entry.completed,
    contextType: entry.contextType,
    contextId: entry.contextId,
    contextName: entry.contextName,
    lastPositionSeconds: entry.lastPositionSeconds,
    unavailable: entry.unavailable
  }
}

/**
 * Creates a hybrid local-cached, MongoDB-persisted, account-scoped history service.
 * Logged-in accounts store & synchronize entries, paused flag, and pinned mixes across all devices.
 */
function createHistoryService(scopeKey = 'guest') {
  const isAuthenticatedScope = Boolean(scopeKey && scopeKey !== 'guest')
  const storageKey = `music:history:v1:${scopeKey || 'guest'}`
  let state = readFromLocalStorage(storageKey) || {
    entries: [],
    paused: false,
    pinnedContexts: [],
    syncedWithDb: false
  }
  state = {
    entries: Array.isArray(state.entries)
      ? state.entries.map(normalizeHistoryEntry).filter(Boolean).slice(0, MAX_HISTORY_ENTRIES)
      : [],
    paused: Boolean(state.paused),
    pinnedContexts: Array.isArray(state.pinnedContexts) ? state.pinnedContexts : [],
    syncedWithDb: Boolean(state.syncedWithDb)
  }

  const listeners = new Set()
  let persistTimer = 0
  let dbHydrated = false
  let channel = null

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME)
      channel.unref?.()
      channel.onmessage = (event) => {
        if (event.data?.storageKey !== storageKey || !event.data?.state) return
        state = event.data.state
        listeners.forEach((cb) => cb(state))
      }
    } catch {
      channel = null
    }
  }

  const notify = () => {
    const snapshot = { ...state, entries: [...state.entries], pinnedContexts: [...state.pinnedContexts] }
    listeners.forEach((cb) => cb(snapshot))
    try {
      channel?.postMessage({ storageKey, state: snapshot })
    } catch {}
  }

  const flushLocalPersist = () => {
    clearTimeout(persistTimer)
    persistTimer = 0
    const stamped = { ...state, updatedAt: Date.now() }
    state = writeToLocalStorageSafely(storageKey, stamped)
    writeToIdb(storageKey, state).catch(() => {})
  }

  const scheduleLocalPersist = (immediate = false) => {
    if (immediate) {
      flushLocalPersist()
      return
    }
    clearTimeout(persistTimer)
    persistTimer = setTimeout(flushLocalPersist, 350)
  }

  // Hydrate IDB first for instant cold paint, then reconcile cleanly with MongoDB account history.
  readFromIdb(storageKey).then((idbData) => {
    if (!idbData || !Array.isArray(idbData.entries) || dbHydrated) return
    if (idbData.entries.length > state.entries.length || (idbData.updatedAt || 0) > (state.updatedAt || 0)) {
      state = {
        ...state,
        entries: idbData.entries.map(normalizeHistoryEntry).filter(Boolean).slice(0, MAX_HISTORY_ENTRIES),
        paused: Boolean(idbData.paused),
        pinnedContexts: Array.isArray(idbData.pinnedContexts) ? idbData.pinnedContexts : [],
        updatedAt: idbData.updatedAt || Date.now()
      }
      listeners.forEach((cb) => cb(state))
    }
  })

  if (isAuthenticatedScope && typeof window !== 'undefined') {
    (async () => {
      try {
        const boot = await loadAccountBootstrap(scopeKey)
        const remote = boot?.history || await authRequest('/api/me/history')
        if (!remote) return
        const remoteIds = new Set((remote.entries || []).map((e) => e.id))
        const unsyncedLocal = !state.syncedWithDb
          ? state.entries.filter((e) => !remoteIds.has(e.id)).slice(0, 150)
          : []

        let canonical = remote
        if (unsyncedLocal.length > 0 || (!remote.entries?.length && state.pinnedContexts.length)) {
          canonical = await authRequest('/api/me/history/merge', {
            method: 'POST',
            body: JSON.stringify({
              entries: unsyncedLocal.map(serializeForRemote),
              paused: state.paused,
              pinnedContexts: state.pinnedContexts
                .filter((p) => p?.key && p?.id && p?.name)
                .slice(0, 6)
                .map((p) => ({
                  key: p.key,
                  kind: p.kind || 'playlists',
                  id: String(p.id),
                  name: String(p.name).slice(0, 300),
                  image: safeHttps(p.image || ''),
                  sub: String(p.sub || '').slice(0, 200)
                }))
            })
          })
        }

        dbHydrated = true
        state = {
          entries: (canonical.entries || []).map(normalizeHistoryEntry).filter(Boolean).slice(0, MAX_HISTORY_ENTRIES),
          paused: Boolean(canonical.paused),
          pinnedContexts: Array.isArray(canonical.pinnedContexts) ? canonical.pinnedContexts : [],
          syncedWithDb: true,
          updatedAt: Date.now()
        }
        flushLocalPersist()
        notify()
      } catch {
        // Offline/transient fallback remains seamlessly on local cache until connected
      }
    })()
  }

  return {
    getState() { return state },
    getAllEntries() { return state.entries },

    applyRemoteEvent(evt = {}) {
      if (!evt?.action) return
      if (evt.action === 'add' && evt.entry) {
        const next = normalizeHistoryEntry(evt.entry)
        if (!next) return
        const deduped = [next, ...state.entries.filter((e) => e.id !== next.id)].slice(0, MAX_HISTORY_ENTRIES)
        state = { ...state, entries: deduped, syncedWithDb: true }
        scheduleLocalPersist(false)
        notify()
      } else if (evt.action === 'update' && evt.entry) {
        const next = normalizeHistoryEntry(evt.entry)
        if (!next) return
        const idx = state.entries.findIndex((e) => e.id === next.id)
        if (idx >= 0) {
          const updatedList = [...state.entries]
          updatedList[idx] = { ...updatedList[idx], ...next }
          state = { ...state, entries: updatedList }
        } else {
          state = { ...state, entries: [next, ...state.entries].slice(0, MAX_HISTORY_ENTRIES) }
        }
        scheduleLocalPersist(false)
        notify()
      } else if (evt.action === 'remove' && evt.entryId) {
        state = { ...state, entries: state.entries.filter((e) => e.id !== evt.entryId) }
        scheduleLocalPersist(false)
        notify()
      } else if (evt.action === 'removeMany' && Array.isArray(evt.ids)) {
        const dropSet = new Set(evt.ids)
        state = { ...state, entries: state.entries.filter((e) => !dropSet.has(e.id)) }
        scheduleLocalPersist(false)
        notify()
      } else if (evt.action === 'restore' && Array.isArray(evt.entries)) {
        const existing = new Set(state.entries.map((e) => e.id))
        const incoming = evt.entries.map(normalizeHistoryEntry).filter((e) => e && !existing.has(e.id))
        if (!incoming.length) return
        const merged = [...state.entries, ...incoming]
          .sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt))
          .slice(0, MAX_HISTORY_ENTRIES)
        state = { ...state, entries: merged }
        scheduleLocalPersist(false)
        notify()
      } else if (evt.action === 'clear') {
        state = { ...state, entries: [] }
        scheduleLocalPersist(false)
        notify()
      } else if (evt.action === 'preferences') {
        state = {
          ...state,
          paused: evt.paused !== undefined ? Boolean(evt.paused) : state.paused,
          pinnedContexts: Array.isArray(evt.pinnedContexts) ? evt.pinnedContexts : state.pinnedContexts
        }
        scheduleLocalPersist(false)
        notify()
      }
    },

    addEntry(rawEntry) {
      if (state.paused) return null
      const entry = normalizeHistoryEntry(rawEntry)
      if (!entry) return null
      state = {
        ...state,
        entries: [entry, ...state.entries].slice(0, MAX_HISTORY_ENTRIES)
      }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest('/api/me/history', {
          method: 'POST',
          body: JSON.stringify(serializeForRemote(entry))
        }).catch(() => {})
      }
      return entry
    },

    updateEntry(id, patch = {}, { debounce = true } = {}) {
      if (!id) return null
      const idx = state.entries.findIndex((e) => e.id === id)
      if (idx < 0) return null
      const current = state.entries[idx]
      const updated = { ...current, ...patch }
      const nextEntries = [...state.entries]
      nextEntries[idx] = updated
      state = { ...state, entries: nextEntries }
      scheduleLocalPersist(!debounce)
      notify()
      if (isAuthenticatedScope) {
        authRequest(`/api/me/history/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            lastPositionSeconds: Math.max(0, Math.round(Number(updated.lastPositionSeconds) || 0)),
            listenedSeconds: Math.max(0, Math.round(Number(updated.listenedSeconds) || 0)),
            completed: Boolean(updated.completed)
          })
        }).catch(() => {})
      }
      return updated
    },

    removeEntry(id) {
      const idx = state.entries.findIndex((e) => e.id === id)
      if (idx < 0) return null
      const removed = state.entries[idx]
      state = {
        ...state,
        entries: state.entries.filter((e) => e.id !== id)
      }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest(`/api/me/history/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => {})
      }
      return removed
    },

    removeEntries(ids = []) {
      const idSet = new Set(ids)
      if (!idSet.size) return []
      const removed = state.entries.filter((e) => idSet.has(e.id))
      state = {
        ...state,
        entries: state.entries.filter((e) => !idSet.has(e.id))
      }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest('/api/me/history/batch-delete', {
          method: 'POST',
          body: JSON.stringify({ ids: [...idSet] })
        }).catch(() => {})
      }
      return removed
    },

    restoreEntry(entry) {
      const normalized = normalizeHistoryEntry(entry)
      if (!normalized) return
      if (state.entries.some((e) => e.id === normalized.id)) return
      const next = [...state.entries, normalized]
        .sort((a, b) => Date.parse(b.playedAt) - Date.parse(a.playedAt))
        .slice(0, MAX_HISTORY_ENTRIES)
      state = { ...state, entries: next }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest('/api/me/history/restore', {
          method: 'POST',
          body: JSON.stringify({ entries: [serializeForRemote(normalized)] })
        }).catch(() => {})
      }
    },

    clear() {
      state = { ...state, entries: [] }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest('/api/me/history', { method: 'DELETE' }).catch(() => {})
      }
    },

    setPaused(bool) {
      const nextPaused = Boolean(bool)
      state = { ...state, paused: nextPaused }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest('/api/me/preferences', {
          method: 'PUT',
          body: JSON.stringify({ paused: nextPaused })
        }).catch(() => {})
      }
    },

    isPaused() { return Boolean(state.paused) },
    getPinnedContexts() { return state.pinnedContexts },

    togglePinContext(ctx) {
      if (!ctx?.key) return false
      const exists = state.pinnedContexts.some((c) => c.key === ctx.key)
      const nextPinned = exists
        ? state.pinnedContexts.filter((c) => c.key !== ctx.key)
        : [ctx, ...state.pinnedContexts].slice(0, 6)
      state = { ...state, pinnedContexts: nextPinned }
      scheduleLocalPersist(true)
      notify()
      if (isAuthenticatedScope) {
        authRequest('/api/me/preferences', {
          method: 'PUT',
          body: JSON.stringify({
            pinnedContexts: nextPinned
              .filter((p) => p?.key && p?.id && p?.name)
              .map((p) => ({
                key: p.key,
                kind: p.kind || 'playlists',
                id: String(p.id),
                name: String(p.name).slice(0, 300),
                image: safeHttps(p.image || ''),
                sub: String(p.sub || '').slice(0, 200)
              }))
          })
        }).catch(() => {})
      }
      return !exists
    },

    subscribe(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },

    destroy() {
      clearTimeout(persistTimer)
      listeners.clear()
      try { channel?.close() } catch {}
    }
  }
}

export function getHistoryService(scopeKey = 'guest') {
  const key = scopeKey || 'guest'
  if (!instances.has(key)) {
    instances.set(key, createHistoryService(key))
  }
  return instances.get(key)
}

export function resetHistoryService(scopeKey) {
  if (!scopeKey) return
  const existing = instances.get(scopeKey)
  existing?.destroy?.()
  instances.delete(scopeKey)
}
