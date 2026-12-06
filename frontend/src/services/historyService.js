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
      // QuotaExceededError fallback: drop oldest entries until persistence succeeds
      if (!Array.isArray(current.entries) || current.entries.length <= 20) break
      const trimmedCount = Math.max(20, current.entries.length - 50)
      current = { ...current, entries: current.entries.slice(0, trimmedCount) }
    }
  }
  return current
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function matchesDateFilter(playedAtIso, filter) {
  if (!filter || filter === 'all') return true
  const ts = Date.parse(playedAtIso)
  if (!Number.isFinite(ts)) return false
  const now = new Date()
  const todayStart = startOfDay(now)
  if (filter === 'today') return ts >= todayStart
  if (filter === 'week') return ts >= todayStart - 6 * 86400000
  if (filter === 'month') return ts >= new Date(now.getFullYear(), now.getMonth(), 1).getTime()
  return true
}

function normalizeHistoryEntry(raw) {
  if (!raw || !raw.trackId) return null
  return {
    id: raw.id || generateEntryId(),
    trackId: String(raw.trackId),
    title: raw.title || 'Untitled',
    artist: raw.artist || 'Various Artists',
    album: raw.album || '',
    albumId: raw.albumId || null,
    artworkUrl: raw.artworkUrl || '',
    duration: Math.max(0, Number(raw.duration) || 0),
    playedAt: raw.playedAt || new Date().toISOString(),
    listenedSeconds: Math.max(0, Math.round(Number(raw.listenedSeconds) || 0)),
    completed: Boolean(raw.completed),
    contextType: raw.contextType || 'queue', // 'playlist' | 'album' | 'search' | 'queue' | 'liked' | 'custom'
    contextId: raw.contextId || '',
    contextName: raw.contextName || '',
    lastPositionSeconds: Math.max(0, Math.round(Number(raw.lastPositionSeconds) || 0)),
    unavailable: Boolean(raw.unavailable),
    trackSnapshot: raw.trackSnapshot || null
  }
}

export function createHistoryService(scopeKey = 'guest') {
  const storageKey = `music:history:v1:${scopeKey || 'guest'}`
  let state = readFromLocalStorage(storageKey) || {
    entries: [],
    paused: false,
    pinnedContexts: []
  }
  state = {
    entries: Array.isArray(state.entries)
      ? state.entries.map(normalizeHistoryEntry).filter(Boolean).slice(0, MAX_HISTORY_ENTRIES)
      : [],
    paused: Boolean(state.paused),
    pinnedContexts: Array.isArray(state.pinnedContexts) ? state.pinnedContexts : []
  }

  const listeners = new Set()
  let persistTimer = 0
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

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key !== storageKey || !e.newValue) return
      try {
        const parsed = JSON.parse(e.newValue)
        if (parsed && Array.isArray(parsed.entries)) {
          state = parsed
          listeners.forEach((cb) => cb(state))
        }
      } catch {}
    })
  }

  // Hydrate richer IndexedDB snapshot if newer/longer than localStorage mirror
  readFromIdb(storageKey).then((idbData) => {
    if (!idbData || !Array.isArray(idbData.entries)) return
    if (idbData.entries.length > state.entries.length || idbData.updatedAt > (state.updatedAt || 0)) {
      state = {
        entries: idbData.entries.map(normalizeHistoryEntry).filter(Boolean).slice(0, MAX_HISTORY_ENTRIES),
        paused: Boolean(idbData.paused),
        pinnedContexts: Array.isArray(idbData.pinnedContexts) ? idbData.pinnedContexts : [],
        updatedAt: idbData.updatedAt || Date.now()
      }
      listeners.forEach((cb) => cb(state))
    }
  })

  const notify = () => {
    const snapshot = { ...state, entries: [...state.entries], pinnedContexts: [...state.pinnedContexts] }
    listeners.forEach((cb) => cb(snapshot))
    try {
      channel?.postMessage({ storageKey, state: snapshot })
    } catch {}
  }

  const flushPersist = () => {
    clearTimeout(persistTimer)
    persistTimer = 0
    const stamped = { ...state, updatedAt: Date.now() }
    state = writeToLocalStorageSafely(storageKey, stamped)
    writeToIdb(storageKey, state).catch(() => {})
  }

  const schedulePersist = (immediate = false) => {
    if (immediate) {
      flushPersist()
      return
    }
    clearTimeout(persistTimer)
    persistTimer = setTimeout(flushPersist, 350)
  }

  return {
    getState() {
      return state
    },

    getAllEntries() {
      return state.entries
    },

    getEntries({ limit = 50, cursor = 0, query = '', filter = 'all' } = {}) {
      const q = (query || '').trim().toLowerCase()
      const filtered = state.entries.filter((entry) => {
        if (!matchesDateFilter(entry.playedAt, filter)) return false
        if (!q) return true
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.artist.toLowerCase().includes(q) ||
          entry.album.toLowerCase().includes(q) ||
          entry.contextName.toLowerCase().includes(q)
        )
      })
      const start = Math.max(0, Number(cursor) || 0)
      const items = filtered.slice(start, start + limit)
      const nextCursor = start + items.length
      return {
        items,
        nextCursor,
        totalCount: filtered.length,
        hasMore: nextCursor < filtered.length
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
      schedulePersist(true)
      notify()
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
      schedulePersist(!debounce)
      notify()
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
      schedulePersist(true)
      notify()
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
      schedulePersist(true)
      notify()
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
      schedulePersist(true)
      notify()
    },

    clear() {
      state = { ...state, entries: [] }
      schedulePersist(true)
      notify()
    },

    setPaused(bool) {
      state = { ...state, paused: Boolean(bool) }
      schedulePersist(true)
      notify()
    },

    isPaused() {
      return Boolean(state.paused)
    },

    getPinnedContexts() {
      return state.pinnedContexts
    },

    togglePinContext(ctx) {
      if (!ctx?.key) return false
      const exists = state.pinnedContexts.some((c) => c.key === ctx.key)
      state = {
        ...state,
        pinnedContexts: exists
          ? state.pinnedContexts.filter((c) => c.key !== ctx.key)
          : [ctx, ...state.pinnedContexts].slice(0, 6)
      }
      schedulePersist(true)
      notify()
      return !exists
    },

    subscribe(cb) {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },

    destroy() {
      clearTimeout(persistTimer)
      listeners.clear()
      try {
        channel?.close()
      } catch {}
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
