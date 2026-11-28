import test from 'node:test'
import assert from 'node:assert/strict'
import app from '../src/app.js'
import { rankSongs, pickTopResult, getReleaseTimestamp } from '../src/modules/search/helpers/search-rank.helper.js'
import { parseLrcLyrics, normalizeTrack, getAudioCandidates } from '../../frontend/src/utils/helpers.js'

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
})
