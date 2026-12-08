import { apiUrl, normalizeTrack, resolveTrackDetails } from '../utils/helpers.js'

/** Strips transient CDN URLs before persisting a track to snapshot storage. */
export function toRestorableTrack(track) {
  if (!track) return null
  return {
    ...track,
    downloadUrl: [],
    detailsLoaded: false
  }
}

/** Rebuilds queue, index, track, and resume position safely from a persisted or remote snapshot. */
export function buildRestoredQueueState(snapshot = {}) {
  const restoredQueue = (Array.isArray(snapshot.queue) ? snapshot.queue : [])
    .filter((track) => track?.id)
    .map(toRestorableTrack)
  const restoredTrack = snapshot.currentTrack?.id
    ? toRestorableTrack(snapshot.currentTrack)
    : null
  let restoredIndex = restoredQueue.length
    ? Math.max(0, Math.min(restoredQueue.length - 1, Number(snapshot.currentIndex) || 0))
    : -1

  if (restoredTrack) {
    const matchingIndex = restoredQueue.findIndex((track) => track.id === restoredTrack.id)
    if (matchingIndex >= 0) {
      restoredIndex = matchingIndex
    } else {
      restoredQueue.unshift(restoredTrack)
      restoredIndex = 0
    }
  }

  return {
    queue: restoredQueue,
    currentIndex: restoredIndex,
    currentTrack: restoredTrack || restoredQueue[restoredIndex] || null,
    position: Math.max(0, Number(snapshot.position) || 0)
  }
}

/** Computes next queue index honoring shuffle history and repeat mode. */
export function pickNextQueueIndex({ queue, currentIndex, shuffle, repeat, playedIds }) {
  if (!queue.length) return -1
  let nextIdx = currentIndex + 1

  if (shuffle && queue.length > 1) {
    const unplayedIndices = []
    for (let i = 0; i < queue.length; i++) {
      if (i !== currentIndex && !playedIds?.has(queue[i].id)) unplayedIndices.push(i)
    }
    if (unplayedIndices.length > 0) {
      nextIdx = unplayedIndices[Math.floor(Math.random() * unplayedIndices.length)]
    } else if (repeat === 'none') {
      nextIdx = queue.length
    } else {
      nextIdx = Math.floor(Math.random() * queue.length)
      if (nextIdx === currentIndex) nextIdx = (nextIdx + 1) % queue.length
    }
  }

  return nextIdx
}

/** Computes previous track index; caller restarts current track if `currentTime > 3`. */
export function pickPrevQueueIndex(queue, currentIndex) {
  if (!queue.length) return -1
  return currentIndex > 0 ? currentIndex - 1 : queue.length - 1
}

/** Returns updated queue and current index after removing `removeIdx`. */
export function removeQueueTrackAt(queue, currentIndex, removeIdx) {
  if (removeIdx < 0 || removeIdx >= queue.length || removeIdx === currentIndex) {
    return { queue, currentIndex, changed: false }
  }
  const next = queue.filter((_, i) => i !== removeIdx)
  const nextIdx = removeIdx < currentIndex ? Math.max(0, currentIndex - 1) : currentIndex
  return { queue: next, currentIndex: nextIdx, changed: true }
}

/** Reorders a track inside the queue and keeps `currentIndex` pointing to the playing item. */
export function moveQueueTrack(queue, currentIndex, fromIdx, toIdx) {
  if (
    !Number.isInteger(fromIdx) ||
    !Number.isInteger(toIdx) ||
    fromIdx === toIdx ||
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= queue.length ||
    toIdx >= queue.length
  ) {
    return { queue, currentIndex, changed: false }
  }
  const next = [...queue]
  const [moved] = next.splice(fromIdx, 1)
  next.splice(toIdx, 0, moved)

  let nextCurrIdx = currentIndex
  if (currentIndex === fromIdx) {
    nextCurrIdx = toIdx
  } else if (fromIdx < currentIndex && toIdx >= currentIndex) {
    nextCurrIdx = currentIndex - 1
  } else if (fromIdx > currentIndex && toIdx <= currentIndex) {
    nextCurrIdx = currentIndex + 1
  }
  return { queue: next, currentIndex: nextCurrIdx, changed: true }
}

/** Trims old played history from long radio queues so memory remains bounded. */
export function appendRadioAdditions(queue, currentIndex, additions) {
  const seen = new Set(queue.map((t) => t.id))
  const added = additions.filter((t) => !seen.has(t.id))
  if (!added.length) return { queue, currentIndex, added }

  let nextQueue = [...queue, ...added]
  let adjustedIdx = currentIndex
  if (nextQueue.length > 80 && currentIndex > 30) {
    const drop = currentIndex - 20
    nextQueue = nextQueue.slice(drop)
    adjustedIdx = currentIndex - drop
  }
  return { queue: nextQueue, currentIndex: adjustedIdx, added }
}

/** Fetches related radio suggestions (falling back to lead artist search) without repeating played songs. */
export async function fetchRadioSuggestions(seedTrack, existingList = [], playedIds = new Set()) {
  if (!seedTrack?.id) return []
  const exclude = new Set(playedIds)
  existingList.forEach((t) => { if (t?.id) exclude.add(t.id) })
  exclude.add(seedTrack.id)

  let candidates = []
  try {
    const res = await fetch(apiUrl(`/api/songs/${encodeURIComponent(seedTrack.id)}/suggestions?limit=15`))
    if (res.ok) {
      const json = await res.json()
      candidates = (json.data || []).map(normalizeTrack).filter((t) => t && !exclude.has(t.id))
    }
  } catch {}

  if (!candidates.length) {
    const q = (seedTrack.artist || '').split(',')[0].trim() || seedTrack.name
    if (q) {
      try {
        const res = await fetch(apiUrl(`/api/search/songs?query=${encodeURIComponent(q)}&page=0&limit=15&sort=smart`))
        if (res.ok) {
          const json = await res.json()
          candidates = (json.data?.results || []).map(normalizeTrack).filter((t) => t && !exclude.has(t.id))
        }
      } catch {}
    }
  }

  if (candidates[0] && !candidates[0].detailsLoaded) {
    await resolveTrackDetails(candidates[0]).catch(() => {})
  }
  return candidates
}
