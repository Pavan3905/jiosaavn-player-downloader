import test from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import app, { App } from '../src/app.js'
import { ObjectId } from 'mongodb'
import { createLibraryRoutes, TrackSnapshotSchema } from '../src/modules/library/library.routes.js'
import { createPlaybackBus } from '../src/modules/library/playback-bus.js'
import { rankSongs, pickTopResult, getReleaseTimestamp } from '../src/modules/search/helpers/search-rank.helper.js'
import { SongService, pickBestLrclibMatch } from '../src/modules/songs/services/song.service.js'
import { createSongPayload } from '../src/modules/songs/helpers/song.helper.js'
import { sanitizeHomeText, dedupeFeedItems } from '../src/common/helpers/home.helper.js'
import { parseLrcLyrics, normalizeTrack, getAudioCandidates, decodeHtmlEntities, dedupeMediaItems, fetchLyricsCached } from '../../frontend/src/utils/helpers.js'
import { tagMp4 } from '../../frontend/src/utils/audioTagger.js'

test('API health root returns music API banner', async () => {
  const res = await app.request('/')
  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.success, true)
  assert.equal(json.message, 'music API is running')
})

test('GET /api/search/overview rejects missing query with 400', async () => {
  const res = await app.request('/api/search/overview')
  assert.equal(res.status, 400)
})

test('GET /api/search/overview reports upstream failures instead of empty success', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('upstream unavailable', { status: 503 })
  try {
    const res = await app.request('/api/search/overview?query=network+failure')
    assert.equal(res.status, 502)
    const json = await res.json()
    assert.equal(json.success, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('GET /api/home preserves playlist results when browse modules are malformed', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (input) => {
    const url = new URL(input)
    const endpoint = url.searchParams.get('__call')
    const data = endpoint === 'content.getBrowseModules'
      ? { top_playlists: {}, new_albums: null, new_trending: {}, charts: [] }
      : endpoint === 'search.getPlaylistResults'
        ? { results: [{ id: 'playlist-1', title: 'Trending', type: 'playlist', image: '' }] }
        : { results: [] }
    return new Response(JSON.stringify(data), { status: 200 })
  }
  try {
    const res = await app.request('/api/home?refresh=1')
    assert.equal(res.status, 200)
    const json = await res.json()
    assert.equal(json.data.shelves[0].items[0].id, 'playlist-1')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('GET /api/stream rejects non-saavncdn hosts with 403', async () => {
  const res = await app.request('/api/stream?url=https://example.com/audio.mp4')
  assert.equal(res.status, 403)
})

test('GET /api/stream uses separate rate limit bucket above 120 req/min', async () => {
  for (let i = 0; i < 125; i++) {
    const res = await app.request('/api/stream?url=https://example.com/audio.mp4', {
      headers: { 'x-forwarded-for': '198.51.100.42' }
    })
    assert.notEqual(res.status, 429)
  }
})

test('rankSongs prioritizes latest release and deduplicates compilation reuploads', () => {
  const songs = [
    {
      id: 'old',
      name: 'Premada Oorali',
      year: '2018',
      playCount: 50000,
      album: { name: 'Best Of Kannada Hits' },
      artists: { primary: [{ name: 'Artist A' }] }
    },
    {
      id: 'new',
      name: 'Premada Oorali',
      releaseDate: new Date().toISOString().slice(0, 10),
      playCount: 80000,
      album: { name: 'Movie OST' },
      artists: { primary: [{ name: 'Artist B' }] }
    }
  ]

  const rankedLatest = rankSongs(songs, 'Premada Oorali', 'latest')
  assert.equal(rankedLatest[0].id, 'new')
  const rankedSmart = rankSongs(songs, 'Premada Oorali', 'smart')
  assert.equal(rankedSmart[0].id, 'new')
})

test('pickTopResult selects artist when searching an artist with photo', () => {
  const top = pickTopResult({
    query: 'Anirudh Ravichander',
    artists: [{ id: 'a1', name: 'Anirudh Ravichander', image: [{ url: 'https://c.saavncdn.com/a1.jpg' }] }],
    songs: [{ id: 's1', name: 'Random Song' }]
  })
  assert.equal(top._kind, 'artists')
  assert.equal(top.id, 'a1')
})

test('getReleaseTimestamp parses YYYYMMDD from CDN image URL', () => {
  const ts = getReleaseTimestamp({
    image: [{ url: 'https://c.saavncdn.com/123/Track-Kannada-20250412120000-500x500.jpg' }]
  })
  assert.equal(new Date(ts).getUTCFullYear(), 2025)
})

test('parseLrcLyrics parses synced timestamps cleanly', () => {
  const parsed = parseLrcLyrics('[00:12.50]First line\n[00:20.00]Second line')
  assert.equal(parsed.synced, true)
  assert.equal(parsed.lines.length, 2)
  assert.equal(parsed.lines[0].time, 12.5)
  assert.equal(parsed.lines[0].text, 'First line')
})

test('normalizeTrack & getAudioCandidates prioritize 320kbps and guard nulls', () => {
  assert.equal(normalizeTrack(null), null)
  const track = normalizeTrack({
    id: 't1',
    name: 'Song &amp; One',
    artists: { primary: [{ name: 'Singer' }] },
    downloadUrl: [
      { quality: '96kbps', url: 'https://aac.saavncdn.com/low.mp4' },
      { quality: '320kbps', url: 'https://aac.saavncdn.com/high.mp4' }
    ]
  })
  assert.equal(track.name, 'Song & One')
  const candidates = getAudioCandidates(track, '320kbps')
  assert.equal(candidates[0].quality, '320kbps')
  assert.equal(candidates[1].quality, '96kbps')
})

test('GET /api/albums and /api/artists reject missing id and link with 400', async () => {
  const albumRes = await app.request('/api/albums')
  assert.equal(albumRes.status, 400)
  const artistRes = await app.request('/api/artists')
  assert.equal(artistRes.status, 400)
})

test('pickBestLrclibMatch rejects wrong-duration songs and picks closest synced lyrics', () => {
  const chosen = pickBestLrclibMatch([
    { duration: 95, syncedLyrics: '[00:05.00]Wrong short ringtone' },
    { duration: 242, plainLyrics: 'Plain lyrics exactish' },
    { duration: 241, syncedLyrics: '[00:10.00]Correct synced line' }
  ], 240)
  assert.ok(chosen)
  assert.match(chosen.syncedLyrics, /Correct synced line/)

  const none = pickBestLrclibMatch([{ duration: 80, syncedLyrics: '[00:01.00]Mismatch' }], 240)
  assert.equal(none, null)
})

test('createSongPayload accepts common JioSaavn lyrics flag representations', () => {
  const song = (hasLyrics) => createSongPayload({
    id: 'song-1',
    title: 'Test Song',
    type: 'song',
    image: '',
    more_info: {
      has_lyrics: hasLyrics,
      artistMap: { primary_artists: [], featured_artists: [], artists: [] }
    }
  })

  for (const flag of ['true', '1', true, 1]) {
    assert.equal(song(flag).hasLyrics, true)
  }
  for (const flag of ['false', '0', false, 0, undefined]) {
    assert.equal(song(flag).hasLyrics, false)
  }
})

test('SongService requests JioSaavn lyrics when its flag is represented as "1"', async () => {
  const originalFetch = globalThis.fetch
  const calls = []
  globalThis.fetch = async (input) => {
    const url = new URL(String(input))
    calls.push(url)
    if (url.hostname === 'www.jiosaavn.com') {
      if (url.searchParams.get('__call') === 'song.getDetails') {
        return new Response(JSON.stringify({
          songs: [{
            id: 'song-lyrics-flag-test',
            title: 'Test Song',
            type: 'song',
            image: '',
            more_info: {
              has_lyrics: '1',
              lyrics_id: 'lyrics-id-test',
              duration: '180',
              artistMap: { primary_artists: [], featured_artists: [], artists: [] }
            }
          }]
        }), { status: 200 })
      }
      if (url.searchParams.get('__call') === 'lyrics.getLyrics') {
        return new Response(JSON.stringify({
          lyrics: 'JioSaavn lyrics',
          lyrics_copyright: 'Test copyright'
        }), { status: 200 })
      }
    }
    if (url.hostname === 'lrclib.net') {
      return new Response('', { status: 404 })
    }
    throw new Error(`Unexpected lyrics request: ${url}`)
  }

  try {
    const lyrics = await new SongService().getLyricsBySongId('song-lyrics-flag-test')
    assert.equal(lyrics.lyrics, 'JioSaavn lyrics')
    assert.ok(calls.some((url) => url.searchParams.get('__call') === 'lyrics.getLyrics'))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('fetchLyricsCached falls back to LRCLIB when the backend lyrics route fails', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input)
    requests.push({ url, options })
    if (url.startsWith('/api/songs/')) {
      return new Response('lyrics service unavailable', { status: 503 })
    }
    if (url.startsWith('https://lrclib.net/api/get?')) {
      return new Response(JSON.stringify({
        syncedLyrics: '[00:01.00]Fallback lyric line'
      }), { status: 200 })
    }
    throw new Error(`Unexpected lyrics request: ${url}`)
  }

  try {
    const lyrics = await fetchLyricsCached('mobile-lyrics-fallback-test', {
      name: 'Fallback Song',
      artist: 'Fallback Artist',
      album: { name: 'Fallback Album' },
      duration: 180
    })
    assert.equal(lyrics.lines[0].text, 'Fallback lyric line')
    assert.match(requests[1].url, /^https:\/\/lrclib\.net\/api\/get\?/)
    assert.match(requests[1].options.headers['X-User-Agent'], /github\.com\/Pavan3905\/jiosaavn-player-downloader/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('fetchLyricsCached tries LRCLIB search when its exact lookup fails', async () => {
  const originalFetch = globalThis.fetch
  const requests = []
  globalThis.fetch = async (input) => {
    const url = String(input)
    requests.push(url)
    if (url.startsWith('/api/songs/')) {
      return new Response('lyrics service unavailable', { status: 503 })
    }
    if (url.startsWith('https://lrclib.net/api/get?')) {
      return new Response('temporary provider error', { status: 500 })
    }
    if (url.startsWith('https://lrclib.net/api/search?')) {
      return new Response(JSON.stringify([{
        syncedLyrics: '[00:01.00]Search fallback lyric',
        duration: 180
      }]), { status: 200 })
    }
    throw new Error(`Unexpected lyrics request: ${url}`)
  }

  try {
    const lyrics = await fetchLyricsCached('mobile-lyrics-search-fallback-test', {
      name: 'Search Fallback Song',
      artist: 'Search Fallback Artist',
      duration: 180
    })
    assert.equal(lyrics.lines[0].text, 'Search fallback lyric')
    assert.ok(requests.some((url) => url.startsWith('https://lrclib.net/api/search?')))
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('tagMp4 rejects invalid container and embeds metadata into valid moov container', () => {
  assert.throws(() => tagMp4(new Uint8Array([1, 2, 3, 4]), { title: 'X' }), /Invalid audio container/)

  const makeBox = (type, payloadSize = 0) => {
    const out = new Uint8Array(8 + payloadSize)
    new DataView(out.buffer).setUint32(0, out.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    return out
  }
  const ftyp = makeBox('ftyp', 4)
  const moov = makeBox('moov', 8)
  const mdat = makeBox('mdat', 8)
  const combined = new Uint8Array(ftyp.length + moov.length + mdat.length)
  combined.set(ftyp, 0)
  combined.set(moov, ftyp.length)
  combined.set(mdat, ftyp.length + moov.length)

  const tagged = tagMp4(combined, {
    title: 'Test Track',
    artist: 'Tester',
    album: 'Single',
    cover: new Uint8Array([0xff, 0xd8, 0xff]),
    coverType: 13
  })
  const text = new TextDecoder().decode(tagged)
  assert.ok(text.includes('Test Track'))
  assert.ok(text.includes('Tester'))
})

test('GET /api/me/library and POST /api/me/playlists require auth (401) with private no-store cache control', async () => {
  const getRes = await app.request('/api/me/library')
  assert.equal(getRes.status, 401)
  assert.equal(getRes.headers.get('cache-control'), 'private, no-store')

  const postRes = await app.request('/api/me/playlists', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Night Chill' })
  })
  assert.equal(postRes.status, 401)
  assert.equal(postRes.headers.get('cache-control'), 'private, no-store')
})

test('GET /api/me/library with dummy token returns 503 when DB/Firebase unconfigured or 401 when configured', async () => {
  const res = await app.request('/api/me/library', {
    headers: { Authorization: 'Bearer dummy.invalid.jwt' }
  })
  const configured = Boolean(process.env.MONGODB_URI && (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID))
  assert.equal(res.status, configured ? 401 : 503)
  assert.equal(res.headers.get('cache-control'), 'private, no-store')
})

test('library database failures are not misreported as authentication failures', async () => {
  const libraryRoutes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'test-user' }),
    getDatabase: async () => {
      throw new Error('database connection details')
    }
  })

  const res = await libraryRoutes.request('/library', {
    headers: { Authorization: 'Bearer valid-test-token' }
  })

  assert.equal(res.status, 500)
})

test('GET /playback returns the account latest track after its active device expires', async () => {
  const session = {
    _id: 'test-user',
    activeDeviceId: '4b8a8aa0-2137-4c48-b21c-a020530e0011',
    activeUntil: new Date(Date.now() - 1000),
    currentTrack: { id: 'latest-track', name: 'Latest Song' },
    queue: [{ id: 'latest-track', name: 'Latest Song' }],
    currentIndex: 0
  }
  const libraryRoutes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'test-user' }),
    getDatabase: async () => ({
      collection: (name) => {
        if (name === 'playback_sessions') {
          return { findOne: async () => session }
        }
        if (name === 'playback_devices') {
          return {
            find: () => ({
              project() { return this },
              sort() { return this },
              limit() { return this },
              toArray: async () => []
            })
          }
        }
        throw new Error(`Unexpected collection: ${name}`)
      }
    })
  })

  const res = await libraryRoutes.request('/playback', {
    headers: { Authorization: 'Bearer valid-test-token' }
  })
  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.data.session.currentTrack.id, 'latest-track')
  assert.ok(Date.parse(json.data.session.activeUntil) < Date.now())
})

test('unhandled API errors are logged and do not expose internal messages', async () => {
  const testApp = new App([]).getApp()
  testApp.get('/test/internal-error', () => {
    throw new Error('sensitive database connection detail')
  })

  const originalConsoleError = console.error
  console.error = () => {}
  try {
    const res = await testApp.request('/test/internal-error')
    assert.equal(res.status, 500)
    const json = await res.json()
    assert.equal(json.message, 'Internal server error')
    assert.doesNotMatch(JSON.stringify(json), /sensitive database connection detail/)
  } finally {
    console.error = originalConsoleError
  }
})

test('tagMp4 embeds metadata and lyrics even when cover artwork is null', () => {
  const makeBox = (type, payloadSize = 0) => {
    const out = new Uint8Array(8 + payloadSize)
    new DataView(out.buffer).setUint32(0, out.length)
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
    return out
  }
  const ftyp = makeBox('ftyp', 4)
  const moov = makeBox('moov', 8)
  const mdat = makeBox('mdat', 8)
  const combined = new Uint8Array(ftyp.length + moov.length + mdat.length)
  combined.set(ftyp, 0)
  combined.set(moov, ftyp.length)
  combined.set(mdat, ftyp.length + moov.length)

  const tagged = tagMp4(combined, {
    title: 'No Cover Track',
    artist: 'No Cover Artist',
    album: 'Single',
    lyrics: '[00:01.00]Hello line',
    cover: null
  })
  const text = new TextDecoder().decode(tagged)
  assert.ok(text.includes('No Cover Track'))
  assert.ok(text.includes('Hello line'))
})

test('TrackSnapshotSchema enforces https:// URLs while allowing empty strings', () => {
  const valid = TrackSnapshotSchema.safeParse({
    id: 'abc123',
    name: 'Song',
    image: 'https://c.saavncdn.com/cover.jpg',
    url: ''
  })
  assert.equal(valid.success, true)

  const unsafe = TrackSnapshotSchema.safeParse({
    id: 'abc123',
    name: 'Song',
    image: 'javascript:alert(1)'
  })
  assert.equal(unsafe.success, false)

  const plainHttp = TrackSnapshotSchema.safeParse({
    id: 'abc123',
    name: 'Song',
    url: 'http://insecure.example.com'
  })
  assert.equal(plainHttp.success, false)
})

test('GET /api/download uses media rate-limit bucket above 120 req/min', async () => {
  for (let i = 0; i < 125; i++) {
    const res = await app.request('/api/download?url=https://example.com/track.m4a', {
      headers: { 'x-forwarded-for': '198.51.100.77' }
    })
    assert.equal(res.status, 403)
  }
})

test('sanitizeHomeText & decodeHtmlEntities normalize malformed quotes and extra spaces', () => {
  assert.equal(sanitizeHomeText('(From &quot; Mr. &amp; Mrs. Grey&quot;)'), '(From "Mr. & Mrs. Grey")')
  assert.equal(sanitizeHomeText("Title (From '' Movie '')"), 'Title (From "Movie")')
  assert.equal(decodeHtmlEntities('(From " Mr. &amp; Mrs. Grey")'), '(From "Mr. & Mrs. Grey")')
  assert.equal(decodeHtmlEntities("Song (From '' Movie '')"), 'Song (From "Movie")')
})

test('dedupeFeedItems & dedupeMediaItems remove duplicate IDs and repeated song versions', () => {
  const backendItems = dedupeFeedItems([
    { id: '1', name: 'Ji Ji Re Ji', cardType: 'songs', artists: { primary: [{ name: 'Artist A' }] } },
    { id: '1', name: 'Ji Ji Re Ji', cardType: 'songs', artists: { primary: [{ name: 'Artist A' }] } },
    { id: '2', name: 'Ji Ji Re Ji (From "Movie")', cardType: 'songs', artists: { primary: [{ name: 'Artist A, Artist B' }] } },
    { id: '3', name: 'Ji Ji Re Ji', cardType: 'songs', artists: { primary: [{ name: 'Different Artist' }] } }
  ])
  assert.deepEqual(backendItems.map((x) => x.id), ['1', '3'])

  const frontendItems = dedupeMediaItems([
    { id: 'p1', name: 'Latest Hindi', cardType: 'playlists' },
    { id: 'p2', name: 'Latest Hindi', cardType: 'playlists' },
    { id: 'p3', name: 'Top Tamil', cardType: 'playlists' }
  ], 'playlists')
  assert.deepEqual(frontendItems.map((x) => x.id), ['p1', 'p3'])
})

test('playback transfer keeps source device active until target device confirms playback', async () => {
  const deviceA = '11111111-1111-4111-8111-111111111111'
  const deviceB = '22222222-2222-4222-8222-222222222222'
  const transferId = '33333333-3333-4333-8333-333333333333'
  const sessionDoc = {
    _id: 'u1',
    activeDeviceId: deviceA,
    deviceName: 'Phone',
    activeUntil: new Date(Date.now() + 30_000),
    position: 84.5,
    duration: 240,
    isPlaying: true,
    commandSeq: 0,
    currentTrack: { id: 'song-1', name: 'Song 1' },
    queue: [{ id: 'song-1', name: 'Song 1' }],
    currentIndex: 0
  }
  const commands = []

  const routes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'u1' }),
    getDatabase: async () => ({
      collection: (name) => {
        if (name === 'playback_devices') {
          return {
            findOne: async ({ deviceId }) => (deviceId === deviceB ? { deviceId: deviceB, name: 'Laptop' } : null)
          }
        }
        if (name === 'playback_sessions') {
          return {
            findOne: async () => ({ ...sessionDoc }),
            updateOne: async (_f, upd) => {
              if (upd.$set) Object.assign(sessionDoc, upd.$set)
              if (upd.$unset) Object.keys(upd.$unset).forEach((k) => { delete sessionDoc[k] })
            },
            findOneAndUpdate: async (_f, upd) => {
              if (upd.$inc?.commandSeq) sessionDoc.commandSeq += upd.$inc.commandSeq
              if (upd.$set) Object.assign(sessionDoc, upd.$set)
              if (upd.$unset) Object.keys(upd.$unset).forEach((k) => { delete sessionDoc[k] })
              return { ...sessionDoc }
            }
          }
        }
        if (name === 'playback_commands') {
          return { insertOne: async (doc) => { commands.push(doc) } }
        }
        throw new Error(`Unexpected collection: ${name}`)
      }
    })
  })

  // Phase 1: Device A sends transfer command to Device B
  const cmdRes = await routes.request('/playback/commands', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      targetDeviceId: deviceB,
      kind: 'transfer',
      payload: {
        transferId,
        fromDeviceId: deviceA,
        position: 84.5,
        isPlaying: true,
        queue: [{ id: 'song-1', name: 'Song 1' }],
        currentIndex: 0
      }
    })
  })
  assert.equal(cmdRes.status, 202)
  assert.equal(sessionDoc.activeDeviceId, deviceA)
  assert.equal(sessionDoc.pendingTransferDeviceId, deviceB)
  assert.equal(commands.length, 1)

  // Phase 2: Device B confirms playback started at exact timestamp
  const ackRes = await routes.request('/playback', {
    method: 'PUT',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      activeDeviceId: deviceB,
      deviceName: 'Laptop',
      transferId,
      queue: [{ id: 'song-1', name: 'Song 1' }],
      currentIndex: 0,
      currentTrack: { id: 'song-1', name: 'Song 1' },
      isPlaying: true,
      position: 85.2,
      duration: 240,
      volume: 0.8,
      shuffle: false,
      repeat: 'none'
    })
  })
  assert.equal(ackRes.status, 200)
  const ackJson = await ackRes.json()
  assert.equal(ackJson.data.activeDeviceId, deviceB)
  assert.equal(sessionDoc.activeDeviceId, deviceB)
  assert.equal(sessionDoc.pendingTransferDeviceId, undefined)
  assert.equal(sessionDoc.position, 85.2)

  // Phase 3: Direct takeover ("Play here") preserves exact position
  const takeoverRes = await routes.request('/playback', {
    method: 'PUT',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      activeDeviceId: deviceA,
      deviceName: 'Phone',
      takeover: true,
      queue: [{ id: 'song-1', name: 'Song 1' }],
      currentIndex: 0,
      currentTrack: { id: 'song-1', name: 'Song 1' },
      isPlaying: true,
      position: 132.4,
      duration: 240,
      volume: 0.8,
      shuffle: false,
      repeat: 'none'
    })
  })
  assert.equal(takeoverRes.status, 200)
  assert.equal(sessionDoc.activeDeviceId, deviceA)
  assert.equal(sessionDoc.position, 132.4)
})

function createMemoryDb(initial = {}) {
  const cloneVal = (v) => {
    if (v === null || typeof v !== 'object') return v
    if (v instanceof Date) return new Date(v.getTime())
    if (v instanceof ObjectId) return new ObjectId(v.toHexString())
    if (Array.isArray(v)) return v.map(cloneVal)
    const out = {}
    for (const [k, val] of Object.entries(v)) out[k] = cloneVal(val)
    return out
  }
  const stores = new Map()
  for (const [name, docs] of Object.entries(initial)) {
    stores.set(name, docs.map(cloneVal))
  }
  const getStore = (name) => {
    if (!stores.has(name)) stores.set(name, [])
    return stores.get(name)
  }
  const sameVal = (a, b) => {
    if (a === b) return true
    if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
    if (a && b && typeof a.equals === 'function') return a.equals(b)
    return false
  }
  const matchesFilter = (doc, filter = {}) => {
    for (const [key, cond] of Object.entries(filter)) {
      if (key === '$or') {
        if (!Array.isArray(cond) || !cond.some((sub) => matchesFilter(doc, sub))) return false
        continue
      }
      const val = doc[key]
      if (cond && typeof cond === 'object' && !(cond instanceof Date) && typeof cond.equals !== 'function') {
        if ('$exists' in cond) {
          const exists = val !== undefined
          if (Boolean(cond.$exists) !== exists) return false
        }
        if ('$gt' in cond) {
          const left = val instanceof Date ? val.getTime() : Number(val)
          const right = cond.$gt instanceof Date ? cond.$gt.getTime() : Number(cond.$gt)
          if (!(left > right)) return false
        }
        if ('$lte' in cond) {
          const left = val instanceof Date ? val.getTime() : Number(val)
          const right = cond.$lte instanceof Date ? cond.$lte.getTime() : Number(cond.$lte)
          if (!(left <= right)) return false
        }
        if ('$in' in cond) {
          if (!cond.$in.some((item) => sameVal(val, item))) return false
        }
        continue
      }
      if (!sameVal(val, cond)) return false
    }
    return true
  }
  const applyProjection = (doc, proj) => {
    if (!doc || !proj) return doc
    const entries = Object.entries(proj)
    const includeKeys = entries.filter(([, v]) => v === 1).map(([k]) => k)
    const excludeKeys = entries.filter(([, v]) => v === 0).map(([k]) => k)
    if (includeKeys.length > 0) {
      const out = {}
      if (!excludeKeys.includes('_id') && '_id' in doc) out._id = doc._id
      for (const path of includeKeys) {
        const [head, nested] = path.split('.')
        if (nested && doc[head] && typeof doc[head] === 'object') {
          out[head] = { ...(out[head] || {}), [nested]: doc[head][nested] }
        } else if (path in doc) {
          out[path] = doc[path]
        }
      }
      return out
    }
    const clone = { ...doc }
    for (const k of excludeKeys) delete clone[k]
    return clone
  }
  const sortDocs = (docs, sortSpec) => {
    if (!sortSpec) return docs
    const rules = Object.entries(sortSpec)
    return [...docs].sort((a, b) => {
      for (const [k, dir] of rules) {
        const av = a[k] instanceof Date ? a[k].getTime() : (a[k] ?? 0)
        const bv = b[k] instanceof Date ? b[k].getTime() : (b[k] ?? 0)
        if (av !== bv) return av > bv ? dir : -dir
      }
      return 0
    })
  }
  const applyUpdate = (target, update = {}, isInsert = false) => {
    if (isInsert && update.$setOnInsert) {
      Object.assign(target, cloneVal(update.$setOnInsert))
    }
    if (update.$set) {
      Object.assign(target, cloneVal(update.$set))
    }
    if (update.$inc) {
      for (const [k, delta] of Object.entries(update.$inc)) {
        target[k] = Number(target[k] || 0) + Number(delta)
      }
    }
    if (update.$unset) {
      for (const k of Object.keys(update.$unset)) {
        delete target[k]
      }
    }
    return target
  }

  return {
    stores,
    collection: (name) => {
      const list = getStore(name)
      return {
        find(filter = {}) {
          let _proj = null
          let _sort = null
          let _skip = 0
          let _limit = Infinity
          return {
            project(p) { _proj = p; return this },
            sort(s) { _sort = s; return this },
            skip(n) { _skip = n; return this },
            limit(n) { _limit = n; return this },
            async toArray() {
              const matched = sortDocs(list.filter((d) => matchesFilter(d, filter)), _sort)
              return matched.slice(_skip, _skip + _limit).map((d) => applyProjection(d, _proj))
            }
          }
        },
        async findOne(filter = {}, options = {}) {
          const matched = sortDocs(list.filter((d) => matchesFilter(d, filter)), options.sort)
          return matched[0] ? applyProjection(matched[0], options.projection) : null
        },
        async insertOne(doc) {
          const cloned = cloneVal(doc)
          list.push(cloned)
          return { insertedId: cloned._id }
        },
        async updateOne(filter, update, options = {}) {
          const idx = list.findIndex((d) => matchesFilter(d, filter))
          if (idx >= 0) {
            applyUpdate(list[idx], update, false)
            return { matchedCount: 1, modifiedCount: 1 }
          }
          if (options.upsert) {
            const seed = {}
            for (const [k, v] of Object.entries(filter)) {
              if (!k.startsWith('$') && (typeof v !== 'object' || v instanceof Date || typeof v?.equals === 'function')) {
                seed[k] = v
              }
            }
            applyUpdate(seed, update, true)
            list.push(seed)
            return { matchedCount: 0, upsertedCount: 1 }
          }
          return { matchedCount: 0, modifiedCount: 0 }
        },
        async findOneAndUpdate(filter, update, options = {}) {
          let idx = list.findIndex((d) => matchesFilter(d, filter))
          if (idx < 0 && options.upsert) {
            const seed = {}
            for (const [k, v] of Object.entries(filter)) {
              if (!k.startsWith('$') && (typeof v !== 'object' || v instanceof Date || typeof v?.equals === 'function')) {
                seed[k] = v
              }
            }
            applyUpdate(seed, update, true)
            list.push(seed)
            idx = list.length - 1
          } else if (idx >= 0) {
            applyUpdate(list[idx], update, false)
          }
          if (idx < 0) return null
          return cloneVal(list[idx])
        },
        async deleteOne(filter) {
          const idx = list.findIndex((d) => matchesFilter(d, filter))
          if (idx < 0) return { deletedCount: 0 }
          list.splice(idx, 1)
          return { deletedCount: 1 }
        },
        async deleteMany(filter) {
          let deletedCount = 0
          for (let i = list.length - 1; i >= 0; i--) {
            if (matchesFilter(list[i], filter)) {
              list.splice(i, 1)
              deletedCount++
            }
          }
          return { deletedCount }
        },
        async bulkWrite(ops = []) {
          for (const op of ops) {
            if (op.updateOne) {
              await this.updateOne(op.updateOne.filter, op.updateOne.update, { upsert: op.updateOne.upsert })
            }
          }
          return { ok: 1 }
        }
      }
    }
  }
}

test('TrackSnapshotSchema accepts trusted saavncdn resolvedUrl and rejects untrusted URLs', () => {
  const valid = TrackSnapshotSchema.safeParse({
    id: 'trk-1',
    name: 'Valid Track',
    resolvedUrl: 'https://aac.saavncdn.com/123/audio_320.mp4'
  })
  assert.equal(valid.success, true)

  const httpUrl = TrackSnapshotSchema.safeParse({
    id: 'trk-2',
    name: 'Http Track',
    resolvedUrl: 'http://aac.saavncdn.com/123/audio_320.mp4'
  })
  assert.equal(httpUrl.success, false)

  const evilDomain = TrackSnapshotSchema.safeParse({
    id: 'trk-3',
    name: 'Evil Track',
    resolvedUrl: 'https://evil.example.com/payload.mp4'
  })
  assert.equal(evilDomain.success, false)
})

test('GET /bootstrap returns consolidated library, playback, and history state in one request', async () => {
  const playlistId = new ObjectId()
  const now = new Date()
  const deviceId = '6b8a8aa0-2137-4c48-b21c-a020530e0022'
  const db = createMemoryDb({
    liked_songs: [{ userId: 'u-boot', trackId: 't-1', track: { id: 't-1', name: 'Liked Song' }, createdAt: now }],
    playlists: [{ _id: playlistId, userId: 'u-boot', name: 'Favourites', trackCount: 2, cover: 'https://c.saavncdn.com/1.jpg', createdAt: now, updatedAt: now }],
    playback_sessions: [{ _id: 'u-boot', activeDeviceId: deviceId, deviceName: 'Desktop', commandSeq: 3, isPlaying: true, position: 41.5, currentTrack: { id: 't-1', name: 'Liked Song' } }],
    playback_devices: [{ userId: 'u-boot', deviceId, name: 'Desktop', kind: 'computer', lastSeenAt: now }],
    playback_commands: [{ userId: 'u-boot', targetDeviceId: deviceId, seq: 4, kind: 'seek', payload: { seconds: 90 }, expiresAt: new Date(now.getTime() + 30_000) }],
    listening_history: [{ _id: 'u-boot:h-1', userId: 'u-boot', entryId: 'h-1', trackId: 't-1', title: 'Liked Song', playedAt: now, lastPositionSeconds: 41 }],
    user_preferences: [{ _id: 'u-boot', historyPaused: false, pinnedContexts: [{ key: 'album:1', kind: 'album', id: '1', name: 'Best Album', image: '', sub: '' }] }]
  })
  const bus = createPlaybackBus()
  const routes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'u-boot' }),
    getDatabase: async () => db,
    bus
  })

  const res = await routes.request(`/bootstrap?deviceId=${deviceId}&after=3`, {
    headers: { Authorization: 'Bearer tok' }
  })
  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.data.library.likes.length, 1)
  assert.equal(json.data.library.playlists[0].name, 'Favourites')
  assert.equal(json.data.playback.commandSeq, 3)
  assert.equal(json.data.playback.commands[0].seq, 4)
  assert.equal(json.data.playback.devices.length, 1)
  assert.equal(json.data.history.entries[0].id, 'h-1')
  assert.equal(json.data.history.pinnedContexts.length, 1)
})

test('GET /playback/events pushes SSE ready + live command/playback events and DELETE /playback/devices/:id emits disconnect', async () => {
  const db = createMemoryDb()
  const bus = createPlaybackBus()
  const deviceId = '7b8a8aa0-2137-4c48-b21c-a020530e0033'
  const routes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'u-sse' }),
    getDatabase: async () => db,
    bus
  })

  await routes.request('/playback/devices', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({ deviceId, name: 'Phone', kind: 'phone' })
  })

  const ctrl = new AbortController()
  const res = await routes.request('/playback/events', {
    headers: { Authorization: 'Bearer tok' },
    signal: ctrl.signal
  })
  assert.equal(res.status, 200)

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let sseText = ''
  const firstChunk = await reader.read()
  sseText += decoder.decode(firstChunk.value || new Uint8Array(), { stream: true })
  assert.match(sseText, /event: ready/)

  // Emit live playback update and disconnect device via HTTP DELETE
  const delRes = await routes.request(`/playback/devices/${deviceId}`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer tok' }
  })
  assert.equal(delRes.status, 200)
  assert.equal(db.stores.get('playback_devices').length, 0)

  bus.emitUserEvent('u-sse', 'command', { targetDeviceId: deviceId, seq: 9, kind: 'toggle' })
  const nextChunk = await reader.read()
  sseText += decoder.decode(nextChunk.value || new Uint8Array(), { stream: true })
  assert.match(sseText, /event: devices/)
  assert.match(sseText, /disconnect/)

  ctrl.abort()
  await reader.cancel().catch(() => {})
})

test('Account history lifecycle endpoints persist entries, merge, batch-delete, restore, preferences, and emit bus events', async () => {
  const db = createMemoryDb()
  const bus = createPlaybackBus()
  const observedEvents = []
  const unsub = bus.subscribeUserEvents('u-hist', (evt) => observedEvents.push(evt))

  const routes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'u-hist' }),
    getDatabase: async () => db,
    bus
  })

  const entry1 = {
    id: 'hist-1',
    trackId: 'trk-1',
    title: 'Midnight Song',
    artist: 'Artist A',
    duration: 210,
    playedAt: new Date(Date.now() - 5000).toISOString(),
    lastPositionSeconds: 45,
    listenedSeconds: 45
  }
  const addRes = await routes.request('/history', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify(entry1)
  })
  assert.equal(addRes.status, 201)

  const patchRes = await routes.request('/history/hist-1', {
    method: 'PATCH',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({ lastPositionSeconds: 195, listenedSeconds: 195, completed: true })
  })
  assert.equal(patchRes.status, 200)
  const patchJson = await patchRes.json()
  assert.equal(patchJson.data.lastPositionSeconds, 195)
  assert.equal(patchJson.data.completed, true)

  const mergeRes = await routes.request('/history/merge', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entries: [entry1, { id: 'hist-2', trackId: 'trk-2', title: 'Dawn Song', duration: 180 }],
      paused: true
    })
  })
  assert.equal(mergeRes.status, 200)
  const mergeJson = await mergeRes.json()
  assert.equal(mergeJson.data.entries.length, 2)
  assert.equal(mergeJson.data.paused, true)
  // Merge uses $setOnInsert so already-completed hist-1 retains completed state
  assert.equal(mergeJson.data.entries.find((e) => e.id === 'hist-1').completed, true)

  const prefRes = await routes.request('/preferences', {
    method: 'PUT',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      paused: false,
      pinnedContexts: [{ key: 'playlist:p1', kind: 'playlist', id: 'p1', name: 'Roadtrip', image: '', sub: '4 songs' }]
    })
  })
  assert.equal(prefRes.status, 200)
  const prefJson = await prefRes.json()
  assert.equal(prefJson.data.paused, false)
  assert.equal(prefJson.data.pinnedContexts[0].id, 'p1')

  const batchDelRes = await routes.request('/history/batch-delete', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: ['hist-2'] })
  })
  assert.equal(batchDelRes.status, 200)

  const restoreRes = await routes.request('/history/restore', {
    method: 'POST',
    headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' },
    body: JSON.stringify({ entries: [{ id: 'hist-2', trackId: 'trk-2', title: 'Dawn Song', duration: 180 }] })
  })
  assert.equal(restoreRes.status, 200)

  const singleDelRes = await routes.request('/history/hist-1', {
    method: 'DELETE',
    headers: { Authorization: 'Bearer tok' }
  })
  assert.equal(singleDelRes.status, 200)

  const getRes = await routes.request('/history', {
    headers: { Authorization: 'Bearer tok' }
  })
  assert.equal(getRes.status, 200)
  const getJson = await getRes.json()
  assert.equal(getJson.data.entries.length, 1)
  assert.equal(getJson.data.entries[0].id, 'hist-2')

  const clearRes = await routes.request('/history', {
    method: 'DELETE',
    headers: { Authorization: 'Bearer tok' }
  })
  assert.equal(clearRes.status, 200)
  assert.equal(db.stores.get('listening_history').length, 0)
  assert.ok(observedEvents.some((e) => e.action === 'clear'))
  unsub()
})

test('DELETE /playlists/:id/tracks/:trackId selects next ordered cover via single findOne projection', async () => {
  const playlistId = new ObjectId()
  let usedFullScan = false
  const db = createMemoryDb({
    playlists: [{ _id: playlistId, userId: 'u-pl', name: 'Mix', trackCount: 2, cover: 'https://c.saavncdn.com/first.jpg', createdAt: new Date(), updatedAt: new Date() }],
    playlist_tracks: [
      { playlistId, userId: 'u-pl', trackId: 't-first', order: 1, addedAt: new Date(1000), track: { id: 't-first', image: 'https://c.saavncdn.com/first.jpg' } },
      { playlistId, userId: 'u-pl', trackId: 't-second', order: 2, addedAt: new Date(2000), track: { id: 't-second', coverImage: 'https://c.saavncdn.com/second.jpg' } }
    ]
  })
  const origCollection = db.collection
  db.collection = (name) => {
    const col = origCollection(name)
    if (name === 'playlist_tracks') {
      const origFind = col.find.bind(col)
      col.find = (...args) => {
        usedFullScan = true
        return origFind(...args)
      }
    }
    return col
  }

  const routes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'u-pl' }),
    getDatabase: async () => db,
    bus: createPlaybackBus()
  })

  const res = await routes.request(`/playlists/${playlistId}/tracks/t-first`, {
    method: 'DELETE',
    headers: { Authorization: 'Bearer tok' }
  })
  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.data.trackCount, 1)
  assert.equal(json.data.cover, 'https://c.saavncdn.com/second.jpg')
  assert.equal(usedFullScan, false)
})

test('GET /playback?waitMs wakes immediately when bus emits a user command', async () => {
  const deviceId = '8b8a8aa0-2137-4c48-b21c-a020530e0044'
  const db = createMemoryDb({
    playback_sessions: [{ _id: 'u-wait', activeDeviceId: deviceId, commandSeq: 1, isPlaying: true, currentTrack: { id: 's1', name: 'Song 1' } }],
    playback_devices: [{ userId: 'u-wait', deviceId, name: 'Laptop', kind: 'computer', lastSeenAt: new Date() }],
    playback_commands: []
  })
  const bus = createPlaybackBus()
  const routes = createLibraryRoutes({
    isConfigured: () => true,
    verifyToken: async () => ({ uid: 'u-wait' }),
    getDatabase: async () => db,
    bus
  })

  const startedAt = Date.now()
  setTimeout(async () => {
    await db.collection('playback_commands').insertOne({
      userId: 'u-wait',
      targetDeviceId: deviceId,
      seq: 2,
      kind: 'toggle',
      payload: {},
      expiresAt: new Date(Date.now() + 30_000)
    })
    bus.emitUserEvent('u-wait', 'command', { targetDeviceId: deviceId, seq: 2, kind: 'toggle' })
  }, 30)

  const res = await routes.request(`/playback?deviceId=${deviceId}&after=1&waitMs=2000`, {
    headers: { Authorization: 'Bearer tok' }
  })
  const elapsed = Date.now() - startedAt
  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.data.commands.length, 1)
  assert.equal(json.data.commands[0].seq, 2)
  assert.ok(elapsed < 1000, `Expected long-poll wakeup in <1000ms, took ${elapsed}ms`)
})

test('OpenAPI /swagger and /docs render cleanly and /api/* preserves no-transform for SSE', async () => {
  const swaggerRes = await app.request('/swagger')
  assert.equal(swaggerRes.status, 200)
  const doc = await swaggerRes.json()
  assert.equal(doc.openapi, '3.1.0')
  assert.ok(doc.paths['/api/songs'] || doc.paths['/api/albums'])

  const docsRes = await app.request('/docs')
  assert.equal(docsRes.status, 200)

  const probeController = new Hono()
  probeController.get('/me/playback/events-probe', (c) => {
    c.header('Cache-Control', 'no-cache, no-transform')
    return c.text('event: ready\ndata: {}\n\n', 200, { 'Content-Type': 'text/event-stream' })
  })
  const sseTestApp = new App([{ controller: probeController, initRoutes() {} }]).getApp()
  const sseRes = await sseTestApp.request('/api/me/playback/events-probe')
  assert.equal(sseRes.status, 200)
  assert.equal(sseRes.headers.get('cache-control'), 'private, no-cache, no-transform')
})

test('server entrypoint skips HTTP listener under VERCEL=1 and exports app with maxDuration=60', async () => {
  const origVercel = process.env.VERCEL
  const origMongo = process.env.MONGODB_URI
  const origFetch = globalThis.fetch
  process.env.VERCEL = '1'
  process.env.MONGODB_URI = ''
  globalThis.fetch = async () => new Response(JSON.stringify({}), { status: 200 })
  try {
    const mod = await import('../src/server.js?vercelTest=1')
    assert.equal(mod.maxDuration, 60)
    assert.equal(typeof mod.default?.fetch, 'function')
  } finally {
    globalThis.fetch = origFetch
    if (origVercel === undefined) delete process.env.VERCEL
    else process.env.VERCEL = origVercel
    if (origMongo === undefined) delete process.env.MONGODB_URI
    else process.env.MONGODB_URI = origMongo
  }
})
