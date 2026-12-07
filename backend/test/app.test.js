import test from 'node:test'
import assert from 'node:assert/strict'
import app, { App } from '../src/app.js'
import { createLibraryRoutes } from '../src/modules/library/library.routes.js'
import { rankSongs, pickTopResult, getReleaseTimestamp } from '../src/modules/search/helpers/search-rank.helper.js'
import { SongService, pickBestLrclibMatch } from '../src/modules/songs/services/song.service.js'
import { createSongPayload } from '../src/modules/songs/helpers/song.helper.js'
import { sanitizeHomeText, dedupeFeedItems } from '../src/common/helpers/home.helper.js'
import { parseLrcLyrics, normalizeTrack, getAudioCandidates, decodeHtmlEntities, dedupeMediaItems, fetchLyricsCached } from '../../frontend/src/utils/helpers.js'
import { tagMp4 } from '../../frontend/src/utils/audioTagger.js'
import { TrackSnapshotSchema } from '../src/modules/library/library.routes.js'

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
