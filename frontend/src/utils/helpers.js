export const FALLBACK_COVER = '/icon-192.png'

export function handleImageError(e) {
  const img = e.currentTarget
  if (!img || img.dataset.fallbackApplied) return
  img.dataset.fallbackApplied = '1'
  img.src = FALLBACK_COVER
}

export const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE_URL)
  ? import.meta.env.VITE_API_BASE_URL.replace(/\/+$/, '')
  : ''

export function apiUrl(endpoint) {
  if (!endpoint) return ''
  if (endpoint.startsWith('http://') || endpoint.startsWith('https://')) return endpoint
  if (!endpoint.startsWith('/')) endpoint = '/' + endpoint
  return `${API_BASE}${endpoint}`
}

let domParser = null

export function sanitizeMetadataText(str) {
  if (!str) return ''
  return String(str)
    .replace(/''/g, '"')
    .replace(/(\bFrom\s+|[(["])"\s+/gi, '$1"')
    .replace(/^"\s+/, '"')
    .replace(/\s+"([)\],]|$)/g, '"$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export function decodeHtmlEntities(str) {
  if (!str) return ''
  let decoded = String(str)
  if (decoded.includes('&')) {
    try {
      if (!domParser && typeof DOMParser !== 'undefined') {
        domParser = new DOMParser()
      }
      if (domParser) {
        const doc = domParser.parseFromString(decoded, 'text/html')
        decoded = doc.body.textContent || ''
      } else {
        decoded = decoded.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'")
      }
    } catch {
      decoded = decoded.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#039;|&#39;/g, "'")
    }
  }
  return sanitizeMetadataText(decoded)
}

function normalizeDedupeTitle(value) {
  return decodeHtmlEntities(value)
    .toLowerCase()
    .replace(/\((?:from|feat\.?|ft\.?|with)\b[^)]*\)/gi, ' ')
    .replace(/\s*-\s*single\b/gi, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

export function getMediaDedupeKey(item, fallbackType = '') {
  if (!item) return ''
  const kind = item.cardType || item._kind || item.type || fallbackType || ''
  const titleKey = normalizeDedupeTitle(item.name || item.title || '')
  if (!titleKey) return ''
  if (kind === 'playlist' || kind === 'playlists' || kind === 'artist' || kind === 'artists') {
    return `${kind.replace(/s$/, '')}::${titleKey}`
  }
  const rawArtist = item.artist
    || (Array.isArray(item.artists?.primary) && item.artists.primary[0]?.name)
    || item.primaryArtists
    || item.subtitle
    || ''
  const leadArtist = decodeHtmlEntities(rawArtist).split(',')[0].toLowerCase().trim()
  return `${kind.replace(/s$/, '')}::${titleKey}::${leadArtist}`
}

export function dedupeMediaItems(items = [], fallbackType = '') {
  const seenIds = new Set()
  const seenKeys = new Set()
  const result = []
  for (const item of items) {
    if (!item?.id || seenIds.has(item.id)) continue
    const key = getMediaDedupeKey(item, fallbackType)
    if (key && seenKeys.has(key)) continue
    seenIds.add(item.id)
    if (key) seenKeys.add(key)
    result.push(item)
  }
  return result
}

export function formatDuration(sec) {
  if (!sec || isNaN(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return m + ':' + (s < 10 ? '0' : '') + s
}

export function cleanLyrics(rawText) {
  if (!rawText) return ''
  return rawText
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?[^>]+(>|$)/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

export function createLrcFile(lyrics, track = {}) {
  const clean = cleanLyrics(lyrics)
  if (!clean) return ''

  const metadata = [
    ['ti', track.name || 'Untitled'],
    ['ar', track.artist || 'Various Artists'],
    ['al', (track.album && track.album.name) || 'Single']
  ]
  const missingHeaders = metadata
    .filter((entry) => {
      const headerPattern = new RegExp('^\\[' + entry[0] + ':', 'im')
      return !headerPattern.test(clean)
    })
    .map((entry) => {
      const value = String(entry[1]).replace(/[\r\n\]]/g, ' ').trim()
      return '[' + entry[0] + ':' + value + ']'
    })
  const prefix = missingHeaders.length ? missingHeaders.join('\n') + '\n' : ''
  return prefix + clean.replace(/\n*$/, '') + '\n'
}

export function normalizeTrack(raw) {
  if (!raw || !raw.id) return null
  const name = decodeHtmlEntities(raw.name || raw.title || 'Untitled')
  let artistName = ''

  if (typeof raw.primaryArtists === 'string' && raw.primaryArtists) {
    artistName = raw.primaryArtists
  } else if (raw.artists && Array.isArray(raw.artists.primary) && raw.artists.primary.length) {
    artistName = raw.artists.primary.map((a) => a.name).join(', ')
  } else if (raw.singers) {
    artistName = raw.singers
  } else {
    artistName = 'Various Artists'
  }
  artistName = decodeHtmlEntities(artistName)

  let albumName = 'Single'
  let albumId = null
  if (raw.album && typeof raw.album === 'object') {
    albumName = raw.album.name || 'Single'
    albumId = raw.album.id || null
  } else if (typeof raw.album === 'string' && raw.album) {
    albumName = raw.album
  }
  albumName = decodeHtmlEntities(albumName)

  let img = ''
  let coverImg = ''
  if (Array.isArray(raw.image) && raw.image.length) {
    img = (raw.image[1] && raw.image[1].url) || raw.image[raw.image.length - 1].url || raw.image[0].url || ''
    coverImg = raw.image[raw.image.length - 1].url || img
  } else if (typeof raw.image === 'string') {
    img = raw.image
    coverImg = raw.image
  }

  const artists = raw.artists || {}
  const artistNames = (list) => {
    return Array.isArray(list) ? list.map((a) => a && a.name).filter(Boolean).join(', ') : ''
  }
  const featuredArtists = artistNames(artists.featured)
  const allArtists = artistNames(artists.all)
  const playCount = raw.playCount === null || raw.playCount === undefined ? null : Number(raw.playCount)

  return {
    id: raw.id,
    name,
    type: raw.type || 'song',
    artist: artistName,
    album: {
      id: albumId || (raw.album && raw.album.id) || null,
      name: albumName,
      url: (raw.album && raw.album.url) || ''
    },
    duration: typeof raw.duration === 'number' ? raw.duration : parseInt(raw.duration, 10) || 0,
    year: raw.year || '',
    releaseDate: raw.releaseDate || raw.year || '',
    label: raw.label || '',
    copyright: raw.copyright || '',
    language: raw.language || raw.lang || '',
    playCount: Number.isFinite(playCount) ? playCount : null,
    explicitContent: raw.explicitContent === true || raw.explicitContent === '1',
    url: raw.url || '',
    featuredArtists,
    allArtists,
    image: img,
    coverImage: coverImg,
    hasLyrics: Boolean(raw.hasLyrics || raw.lyricsId),
    lyricsId: raw.lyricsId || null,
    downloadUrl: Array.isArray(raw.downloadUrl) ? raw.downloadUrl : [],
    detailsLoaded: Boolean(Array.isArray(raw.downloadUrl) && raw.downloadUrl.length)
  }
}

export function getAudioUrlFromTrack(track, preferredQuality = '320kbps') {
  const candidates = getAudioCandidates(track, preferredQuality)
  return candidates[0]?.url || ''
}

export function getAudioCandidates(track, preferredQuality = '320kbps') {
  if (!track) return []
  const urls = track.downloadUrl || []
  if (!urls.length) return []

  const targetBitrate = parseInt(preferredQuality, 10) || 320
  const ranked = urls
    .filter((item) => item && item.url)
    .map((item) => ({
      url: item.url,
      quality: item.quality || '',
      bitrate: parseInt(item.quality, 10) || 0
    }))
    .sort((a, b) => b.bitrate - a.bitrate)

  const preferred = ranked.filter((item) => item.bitrate <= targetBitrate)
  const higher = ranked.filter((item) => item.bitrate > targetBitrate).reverse()
  const ordered = [...preferred, ...higher]

  const seen = new Set()
  return ordered.filter((item) => {
    if (seen.has(item.url)) return false
    seen.add(item.url)
    return true
  })
}

export function parseLrcLyrics(rawText) {
  const cleaned = cleanLyrics(rawText)
  if (!cleaned) return { synced: false, lines: [] }

  const rawLines = cleaned.split(/\r?\n/)
  const timestampRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g
  const parsed = []
  let hasTimestamps = false

  for (const rawLine of rawLines) {
    const matches = [...rawLine.matchAll(timestampRegex)]
    if (matches.length > 0) {
      hasTimestamps = true
      const text = rawLine.replace(timestampRegex, '').trim()
      if (!text) continue
      for (const m of matches) {
        const mins = parseInt(m[1], 10) || 0
        const secs = parseInt(m[2], 10) || 0
        const fracRaw = m[3] || '0'
        const frac = parseInt(fracRaw, 10) / Math.pow(10, fracRaw.length)
        parsed.push({ time: mins * 60 + secs + frac, text })
      }
    } else if (!/^\[(ti|ar|al|by|offset):/i.test(rawLine.trim())) {
      const text = rawLine.trim()
      if (text) parsed.push({ time: null, text })
    }
  }

  if (hasTimestamps) {
    const timed = parsed.filter((l) => l.time !== null).sort((a, b) => a.time - b.time)
    if (timed.length > 0) {
      return { synced: true, lines: timed }
    }
  }

  return {
    synced: false,
    lines: cleaned
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ time: null, text }))
  }
}

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000
const collectionCache = new Map()
const pendingCollections = new Map()
const lyricsCache = new Map()
const MAX_LYRICS_CACHE_SIZE = 200

export async function fetchCollectionCached(id, type = 'playlists') {
  if (!id) throw new Error('Missing collection ID')
  const key = `${type}:${id}`
  const cached = collectionCache.get(key)
  if (cached && Date.now() - cached.ts < CLIENT_CACHE_TTL_MS) {
    return cached.data
  }
  const pending = pendingCollections.get(key)
  if (pending) return pending

  const req = (async () => {
    const endpoint = apiUrl(`/api/${type}?id=${encodeURIComponent(id)}${type === 'playlists' ? '&limit=100' : ''}`)
    const res = await fetch(endpoint)
    if (!res.ok) throw new Error(`${type} not found`)
    const json = await res.json()
    const data = json.data || {}
    collectionCache.set(key, { data, ts: Date.now() })
    if (collectionCache.size > 60) {
      const oldest = collectionCache.keys().next().value
      collectionCache.delete(oldest)
    }
    return data
  })()

  pendingCollections.set(key, req)
  try {
    return await req
  } finally {
    if (pendingCollections.get(key) === req) {
      pendingCollections.delete(key)
    }
  }
}

export function prefetchCollection(id, type = 'playlists') {
  if (!id || type === 'songs' || type === 'mixed') return
  const key = `${type}:${id}`
  const cached = collectionCache.get(key)
  if (cached && Date.now() - cached.ts < CLIENT_CACHE_TTL_MS) return
  fetchCollectionCached(id, type).catch(() => {})
}

export async function fetchLyricsCached(trackId) {
  if (!trackId) return null
  if (lyricsCache.has(trackId)) {
    const cached = lyricsCache.get(trackId)
    lyricsCache.delete(trackId)
    lyricsCache.set(trackId, cached)
    return cached
  }

  const res = await fetch(apiUrl(`/api/songs/${encodeURIComponent(trackId)}/lyrics`))
  if (!res.ok) return null
  const json = await res.json()
  const raw = (json.data && (json.data.lyrics || json.data.lyrics_text)) || ''
  if (!raw) return null
  const result = {
    raw,
    copyright: json.data?.lyrics_copyright || '',
    ...parseLrcLyrics(raw)
  }
  lyricsCache.set(trackId, result)
  if (lyricsCache.size > MAX_LYRICS_CACHE_SIZE) {
    lyricsCache.delete(lyricsCache.keys().next().value)
  }
  return result
}
