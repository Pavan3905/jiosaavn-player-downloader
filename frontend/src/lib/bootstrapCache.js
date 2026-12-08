import { authRequest } from './apiClient.js'

const DEVICE_ID_KEY = 'music:device-id:v1'
let inflightBootstrap = null // { uid, promise, ts }

/** Generates or returns the stable per-tab/browser session device UUID. */
export function getOrCreateDeviceId() {
  if (typeof sessionStorage === 'undefined') return crypto.randomUUID()
  try {
    const existing = sessionStorage.getItem(DEVICE_ID_KEY)
    if (existing) return existing
    const id = crypto.randomUUID()
    sessionStorage.setItem(DEVICE_ID_KEY, id)
    return id
  } catch {
    return crypto.randomUUID()
  }
}

/**
 * Fetches `/api/me/bootstrap` once per user boot so Library, Playback Sync, and Account History
 * hydrate from a single HTTP roundtrip and a single backend Firebase JWT check.
 */
export function loadAccountBootstrap(uid, { force = false } = {}) {
  if (!uid) return Promise.resolve(null)
  if (!force && inflightBootstrap && inflightBootstrap.uid === uid && Date.now() - inflightBootstrap.ts < 8000) {
    return inflightBootstrap.promise
  }

  const deviceId = getOrCreateDeviceId()
  const promise = authRequest(`/api/me/bootstrap?deviceId=${encodeURIComponent(deviceId)}&after=0`)
    .catch((err) => {
      if (inflightBootstrap?.promise === promise) inflightBootstrap = null
      throw err
    })

  inflightBootstrap = { uid, promise, ts: Date.now() }
  return promise
}

export function clearAccountBootstrap() {
  inflightBootstrap = null
}
