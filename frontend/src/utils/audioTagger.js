import { cleanLyrics, createLrcFile, getAudioCandidates, normalizeTrack, apiUrl } from './helpers.js'

function readAtoms(bytes, start, end) {
  const atoms = []
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let offset = start

  while (offset + 8 <= end) {
    let size = view.getUint32(offset)
    let header = 8
    const type = String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7])

    if (size === 1) {
      if (offset + 16 > end) throw new Error('Invalid MP4 extended atom')
      size = Number(view.getBigUint64(offset + 8))
      header = 16
    } else if (size === 0) {
      size = end - offset
    }

    if (size < header || offset + size > end) throw new Error('Corrupt MP4 box')
    atoms.push({ start: offset, end: offset + size, size, header, type })
    offset += size
  }
  return atoms
}

function joinBytes(parts) {
  const total = parts.reduce((acc, p) => acc + p.length, 0)
  const res = new Uint8Array(total)
  let offset = 0
  parts.forEach((p) => {
    res.set(p, offset)
    offset += p.length
  })
  return res
}

function makeBox(type, payload) {
  const res = new Uint8Array(payload.length + 8)
  const view = new DataView(res.buffer)
  view.setUint32(0, res.length)
  for (let i = 0; i < 4; i++) res[4 + i] = type.charCodeAt(i)
  res.set(payload, 8)
  return res
}

function itemBox(type, value, dataType = 1) {
  const content = typeof value === 'string' ? new TextEncoder().encode(value) : value
  const header = new Uint8Array(8)
  new DataView(header.buffer).setUint32(0, dataType)
  return makeBox(type, makeBox('data', joinBytes([header, content])))
}

function freeformItemBox(name, value) {
  if (value === null || value === undefined || value === '') return null
  const encoder = new TextEncoder()
  function textAtom(type, text) {
    return makeBox(type, joinBytes([new Uint8Array(4), encoder.encode(text)]))
  }
  const content = encoder.encode(String(value))
  const dataHeader = new Uint8Array(8)
  new DataView(dataHeader.buffer).setUint32(0, 1)
  return makeBox('----', joinBytes([
    textAtom('mean', 'com.apple.iTunes'),
    textAtom('name', name),
    makeBox('data', joinBytes([dataHeader, content]))
  ]))
}

function shiftChunkOffsets(moov, delta, oldMoovEnd) {
  if (!delta) return
  const view = new DataView(moov.buffer, moov.byteOffset, moov.byteLength)

  function visit(start, end, type) {
    if (type === 'stco' || type === 'co64') {
      const count = view.getUint32(start + 12)
      const width = type === 'co64' ? 8 : 4
      for (let i = 0; i < count; i++) {
        const at = start + 16 + i * width
        const offset = type === 'co64' ? Number(view.getBigUint64(at)) : view.getUint32(at)
        if (offset >= oldMoovEnd) {
          const adjusted = offset + delta
          if (type === 'stco') view.setUint32(at, adjusted)
          else view.setBigUint64(at, BigInt(adjusted))
        }
      }
      return
    }
    const containers = ['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta', 'meta']
    if (!containers.includes(type)) return
    const childStart = start + 8 + (type === 'meta' ? 4 : 0)
    readAtoms(moov, childStart, end).forEach((child) => { visit(child.start, child.end, child.type) })
  }

  visit(0, moov.length, 'moov')
}

export function tagMp4(audioBytes, metadata) {
  const atoms = readAtoms(audioBytes, 0, audioBytes.length)
  const moov = atoms.find((a) => a.type === 'moov')
  if (!moov) throw new Error('Invalid audio container')

  const items = [
    itemBox('©nam', metadata.title),
    itemBox('©ART', metadata.artist),
    itemBox('aART', metadata.albumArtist || metadata.artist),
    itemBox('©alb', metadata.album)
  ]
  const releaseDate = metadata.releaseDate || metadata.year
  if (releaseDate) items.push(itemBox('©day', String(releaseDate)))
  if (metadata.label) items.push(itemBox('©pub', metadata.label))
  if (metadata.copyright) items.push(itemBox('©cmt', metadata.copyright))
  if (metadata.lyrics) items.push(itemBox('©lyr', metadata.lyrics))
  if (metadata.cover) items.push(itemBox('covr', metadata.cover, metadata.coverType))

  const customMetadata = [
    ['LANGUAGE', metadata.language],
    ['RELEASE_DATE', metadata.releaseDate],
    ['LABEL', metadata.label],
    ['COPYRIGHT', metadata.copyright],
    ['PLAY_COUNT', metadata.playCount],
    ['EXPLICIT_CONTENT', metadata.explicitContent ? 'Explicit' : 'Clean'],
    ['TRACK_ID', metadata.trackId],
    ['TRACK_URL', metadata.trackUrl],
    ['ALBUM_ID', metadata.albumId],
    ['ALBUM_URL', metadata.albumUrl],
    ['DURATION_SECONDS', metadata.duration],
    ['TRACK_TYPE', metadata.type],
    ['FEATURED_ARTISTS', metadata.featuredArtists],
    ['ALL_ARTISTS', metadata.allArtists],
    ['LYRICS_ID', metadata.lyricsId],
    ['LYRICS_FORMAT', metadata.lyrics ? 'LRC' : '']
  ]
  customMetadata.forEach(([key, val]) => {
    const box = freeformItemBox(key, val)
    if (box) items.push(box)
  })

  const ilst = makeBox('ilst', joinBytes(items))
  const hdlr = makeBox('hdlr', joinBytes([
    new Uint8Array(8),
    new TextEncoder().encode('mdir'),
    new TextEncoder().encode('appl'),
    new Uint8Array(9)
  ]))

  function replaceMeta(metaAtom) {
    const prefixStart = metaAtom.start + metaAtom.header
    const childStart = prefixStart + 4
    const prefix = audioBytes.subarray(prefixStart, childStart)
    const preserved = readAtoms(audioBytes, childStart, metaAtom.end)
      .filter((child) => child.type !== 'hdlr' && child.type !== 'ilst')
      .map((child) => audioBytes.subarray(child.start, child.end))
    return makeBox('meta', joinBytes([prefix, hdlr, ...preserved, ilst]))
  }

  function replaceUdta(udtaAtom) {
    const children = readAtoms(audioBytes, udtaAtom.start + udtaAtom.header, udtaAtom.end)
    const existingMeta = children.find((child) => child.type === 'meta')
    const contents = children
      .filter((child) => child !== existingMeta)
      .map((child) => audioBytes.subarray(child.start, child.end))
    contents.push(existingMeta ? replaceMeta(existingMeta) : makeBox('meta', joinBytes([new Uint8Array(4), hdlr, ilst])))
    return makeBox('udta', joinBytes(contents))
  }

  const moovChildren = readAtoms(audioBytes, moov.start + moov.header, moov.end)
  const existingUdta = moovChildren.find((child) => child.type === 'udta')
  const moovContents = moovChildren
    .filter((child) => child !== existingUdta)
    .map((child) => audioBytes.subarray(child.start, child.end))
  moovContents.push(existingUdta ? replaceUdta(existingUdta) : makeBox('udta', makeBox('meta', joinBytes([new Uint8Array(4), hdlr, ilst]))))

  const rewrittenMoov = makeBox('moov', joinBytes(moovContents))
  const delta = rewrittenMoov.length - moov.size
  shiftChunkOffsets(rewrittenMoov, delta, moov.end)

  const output = new Uint8Array(audioBytes.length + delta)
  output.set(audioBytes.subarray(0, moov.start), 0)
  output.set(rewrittenMoov, moov.start)
  output.set(audioBytes.subarray(moov.end), moov.start + rewrittenMoov.length)
  return output
}

function tagMp4InWorker(audioBytes, metadata) {
  if (typeof Worker === 'undefined') {
    return Promise.resolve().then(() => tagMp4(audioBytes, metadata))
  }

  const { cover, ...workerMetadata } = metadata
  const worker = new Worker(new URL('./audioTagger.worker.js', import.meta.url), { type: 'module' })
  return new Promise((resolve, reject) => {
    worker.addEventListener('message', (event) => {
      worker.terminate()
      if (event.data.error) {
        reject(new Error(event.data.error))
      } else {
        resolve(new Uint8Array(event.data.tagged))
      }
    }, { once: true })
    worker.addEventListener('error', (event) => {
      worker.terminate()
      reject(event.error || new Error('MP4 tagging worker failed.'))
    }, { once: true })
    try {
      const audioBuffer = audioBytes.buffer
      const coverBuffer = cover?.buffer || null
      const transfer = coverBuffer ? [audioBuffer, coverBuffer] : [audioBuffer]
      worker.postMessage({
        audio: audioBuffer,
        cover: coverBuffer,
        metadata: workerMetadata
      }, transfer)
    } catch (error) {
      worker.terminate()
      reject(error)
    }
  })
}

const pendingTrackDetails = new Map()

export async function resolveTrackDetails(track) {
  if (track.detailsLoaded) return track
  const pending = pendingTrackDetails.get(track.id)
  if (pending) {
    const details = await pending
    Object.assign(track, details)
    return track
  }

  const request = (async () => {
    const response = await fetch(apiUrl('/api/songs/' + encodeURIComponent(track.id)))
    if (!response.ok) throw new Error('Song details could not be loaded (' + response.status + ').')
    const json = await response.json()
    const fullItem = json.data && json.data[0]
    const details = fullItem && normalizeTrack(fullItem)
    if (!details || !details.downloadUrl.length) throw new Error('No audio stream is available for this song.')
    return { ...details, detailsLoaded: true }
  })()

  pendingTrackDetails.set(track.id, request)
  try {
    const details = await request
    Object.assign(track, details)
    return track
  } finally {
    if (pendingTrackDetails.get(track.id) === request) {
      pendingTrackDetails.delete(track.id)
    }
  }
}

export async function downloadTrackWithMetadata(track, lyricsMode = 'embed', onProgress = () => {}, quality = '320kbps', signal) {
  onProgress('Loading track info...')
  await resolveTrackDetails(track)
  if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError')

  const candidates = getAudioCandidates(track, quality)
  if (!candidates.length) throw new Error('No audio URL found for download')

  const imgUrl = track.coverImage || track.image || ''

  onProgress('Downloading audio & artwork...')

  const shouldFetchLyrics = lyricsMode !== 'none' && track.hasLyrics !== false

  const fetchAudioWithFallback = async () => {
    for (const candidate of candidates) {
      if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError')
      try {
        const res = await fetch(
          apiUrl('/api/download?url=' + encodeURIComponent(candidate.url) + '&filename=track.m4a'),
          { signal }
        )
        if (res.ok) {
          const buf = await res.arrayBuffer()
          if (buf.byteLength >= 12) return new Uint8Array(buf)
        }
      } catch (err) {
        if (err?.name === 'AbortError') throw err
      }
    }
    throw new Error('Unable to download audio stream from available bitrates.')
  }

  const fetchCoverSafe = async () => {
    if (!imgUrl) return null
    try {
      const res = await fetch(
        apiUrl('/api/download?url=' + encodeURIComponent(imgUrl) + '&filename=cover'),
        { signal }
      )
      if (!res.ok) return null
      const buf = new Uint8Array(await res.arrayBuffer())
      const isPng = buf.length >= 8 &&
        buf[0] === 0x89 && buf[1] === 0x50 &&
        buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a &&
        buf[6] === 0x1a && buf[7] === 0x0a
      const isJpeg = buf.length >= 3 &&
        buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
      return isPng ? { bytes: buf, type: 14 } : isJpeg ? { bytes: buf, type: 13 } : null
    } catch (err) {
      if (err?.name === 'AbortError') throw err
      return null
    }
  }

  const [audioBytes, coverInfo, lyricsContent] = await Promise.all([
    fetchAudioWithFallback(),
    fetchCoverSafe(),
    shouldFetchLyrics
      ? fetch(apiUrl('/api/songs/' + encodeURIComponent(track.id) + '/lyrics'), { signal })
          .then(async (lyrRes) => {
            if (!lyrRes.ok) return ''
            const lyrJson = await lyrRes.json()
            return cleanLyrics((lyrJson.data && (lyrJson.data.lyrics || lyrJson.data.lyrics_text)) || '')
          })
          .catch((err) => {
            if (err?.name === 'AbortError') throw err
            return ''
          })
      : Promise.resolve('')
  ])

  if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError')
  const lyricsUnavailable = !lyricsContent
  let finalBytes = audioBytes
  let metadataEmbedded = true

  onProgress(coverInfo ? 'Embedding cover & metadata...' : 'Embedding metadata...')
  try {
    finalBytes = await tagMp4InWorker(audioBytes, {
      title: track.name || 'Untitled',
      artist: track.artist || 'Various Artists',
      albumArtist: track.artist || 'Various Artists',
      album: (track.album && track.album.name) || 'Single',
      year: track.year || '',
      releaseDate: track.releaseDate || track.year || '',
      label: track.label || '',
      copyright: track.copyright || '',
      language: track.language || '',
      playCount: track.playCount,
      explicitContent: Boolean(track.explicitContent),
      trackId: track.id || '',
      trackUrl: track.url || '',
      albumId: (track.album && track.album.id) || '',
      albumUrl: (track.album && track.album.url) || '',
      duration: track.duration || '',
      type: track.type || 'song',
      featuredArtists: track.featuredArtists || '',
      allArtists: track.allArtists || '',
      lyricsId: track.lyricsId || '',
      lyrics: lyricsMode === 'embed' ? createLrcFile(lyricsContent, track) : '',
      cover: coverInfo?.bytes || null,
      coverType: coverInfo?.type || 13
    })
  } catch {
    metadataEmbedded = false
    finalBytes = audioBytes
  }

  const blob = new Blob([finalBytes], { type: 'audio/mp4' })
  const safeStem = (track.name + ' - ' + track.artist)
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '')
    .slice(0, 120) || 'track'
  const safeName = safeStem + '.m4a'

  const audioObjectUrl = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = audioObjectUrl
  a.download = safeName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(audioObjectUrl), 60000)

  return { lyricsUnavailable, metadataEmbedded }
}
