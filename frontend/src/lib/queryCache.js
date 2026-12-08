import { apiUrl, dedupeMediaItems, normalizeTrack, resolveTrackDetails } from '../utils/helpers.js'

const HOME_PERSIST_KEY = 'music:home-cache:v1'
export const HOME_CLIENT_TTL_MS = 2 * 60 * 1000
export const LANG_CACHE_TTL_MS = 5 * 60 * 1000
const SEARCH_CACHE_TTL_MS = 3 * 60 * 1000

const memoryQueryCache = new Map()
const MAX_QUERY_CACHE_SIZE = 80

/** Reads persisted home shelves snapshot from localStorage for instant first paint. */
export function readPersistedHomeCache() {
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

/** Saves trimmed home shelves to localStorage so repeat launches skip loading skeletons. */
export function writePersistedHomeCache(cache) {
  if (typeof window === 'undefined' || !Array.isArray(cache?.shelves)) return
  try {
    window.localStorage.setItem(
      HOME_PERSIST_KEY,
      JSON.stringify({
        ts: cache.ts || Date.now(),
        shelves: cache.shelves.slice(0, 12).map((s) => ({
          ...s,
          items: Array.isArray(s.items) ? s.items.slice(0, 14) : []
        }))
      })
    )
  } catch {}
}

/** Peeks an unexpired entry from the shared LRU query cache without triggering network I/O. */
export function peekQueryCache(key, ttlMs = SEARCH_CACHE_TTL_MS) {
  if (!key) return null
  const entry = memoryQueryCache.get(key)
  if (!entry) return null
  if (Date.now() - entry.ts >= ttlMs) return null
  // Refresh LRU order
  memoryQueryCache.delete(key)
  memoryQueryCache.set(key, entry)
  return entry.data
}

/** Writes an entry into the bounded LRU query cache. */
export function writeQueryCache(key, data) {
  if (!key) return data
  if (memoryQueryCache.has(key)) memoryQueryCache.delete(key)
  memoryQueryCache.set(key, { data, ts: Date.now() })
  if (memoryQueryCache.size > MAX_QUERY_CACHE_SIZE) {
    memoryQueryCache.delete(memoryQueryCache.keys().next().value)
  }
  return data
}

/** Clears all cached entries (used cleanly on sign-out). */
export function clearAllQueryCache() {
  memoryQueryCache.clear()
}

/** Speculatively triggers Home feed prefetching on boot so Home renders without waterfall delays. */
let homePrefetchPromise = null
export function prefetchHomeFeed() {
  if (homePrefetchPromise) return homePrefetchPromise
  const cached = readPersistedHomeCache()
  if (cached?.shelves?.length && Date.now() - cached.ts < HOME_CLIENT_TTL_MS) {
    return Promise.resolve(cached.shelves)
  }
  homePrefetchPromise = requestHomeShelves(false)
    .then((shelves) => {
      if (shelves?.length) writePersistedHomeCache({ shelves, ts: Date.now() })
      return shelves
    })
    .catch(() => null)
    .finally(() => {
      setTimeout(() => { homePrefetchPromise = null }, 5000)
    })
  return homePrefetchPromise
}

/** Fetches the normalized home feed from `/api/home` with single-retry backoff. */
export async function requestHomeShelves(forceRefresh = false, signal) {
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
            signal?.removeEventListener('abort', onAbort)
            resolve()
          }, 650)
          signal?.addEventListener('abort', onAbort, { once: true })
        })
      }
      res = await fetch(
        apiUrl(attempt === 0 && forceRefresh ? '/api/home?refresh=1' : '/api/home'),
        { signal }
      )
      if (!res.ok) {
        let message = ''
        try {
          message = (await res.clone().json())?.message || ''
        } catch {}
        throw new Error(message || `Music feed request failed (${res.status})`)
      }
      requestError = null
      break
    } catch (err) {
      requestError = err
      if (signal?.aborted || err.name === 'AbortError' || attempt === 1) throw err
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
  return rawShelves
}

/** Schedules idle metadata resolution for the upcoming queued track(s) to minimize track-switch latency. */
export function scheduleUpcomingWarmup(queue = [], currentIndex = -1) {
  if (typeof window === 'undefined' || !Array.isArray(queue) || currentIndex < 0) return () => {}
  const targets = [queue[currentIndex + 1], queue[currentIndex + 2]].filter(
    (t) => t?.id && !t.detailsLoaded
  )
  if (!targets.length) return () => {}

  const run = () => {
    targets.forEach((track) => {
      resolveTrackDetails(track).catch(() => {})
    })
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 1500 })
    return () => window.cancelIdleCallback(id)
  }
  const timer = window.setTimeout(run, 250)
  return () => window.clearTimeout(timer)
}
