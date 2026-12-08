import { apiUrl } from '../utils/helpers.js'

const loadAuthActions = () => import('./authActions.js')

/**
 * Authenticated JSON fetch helper with automatic single-retry on expired token (`401`).
 */
export async function authRequest(path, options = {}) {
  const { getCurrentIdToken } = await loadAuthActions()

  const runAttempt = async (forceRefresh) => {
    const token = await getCurrentIdToken(forceRefresh)
    return fetch(apiUrl(path), {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`
      }
    })
  }

  let response = await runAttempt(false)
  if (response.status === 401 && !options.signal?.aborted) {
    response = await runAttempt(true)
  }

  const json = await response.json().catch(() => ({}))
  if (!response.ok) {
    const error = new Error(json.message || `Request failed (${response.status})`)
    error.code = json.code
    error.status = response.status
    throw error
  }
  return json.data !== undefined ? json.data : json
}

/**
 * Connects an authenticated Server-Sent Events stream using `fetch` + Bearer token
 * so JWTs never appear in URLs or logs. Invokes `onEvent(type, parsedData)` per frame.
 */
export async function connectAuthEventStream(path, { signal, onOpen, onEvent }) {
  const { getCurrentIdToken } = await loadAuthActions()
  let token = await getCurrentIdToken(false)
  let response = await fetch(apiUrl(path), {
    headers: {
      Accept: 'text/event-stream',
      Authorization: `Bearer ${token}`
    },
    cache: 'no-store',
    signal
  })
  if (response.status === 401 && !signal?.aborted) {
    token = await getCurrentIdToken(true)
    response = await fetch(apiUrl(path), {
      headers: {
        Accept: 'text/event-stream',
        Authorization: `Bearer ${token}`
      },
      cache: 'no-store',
      signal
    })
  }
  if (!response.ok || !response.body) {
    const err = new Error(`Event stream rejected (${response.status})`)
    err.status = response.status
    throw err
  }

  onOpen?.()
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const dispatchFrame = (rawFrame) => {
    const trimmed = rawFrame.trim()
    if (!trimmed) return
    let eventName = 'message'
    const dataLines = []
    for (const line of rawFrame.split(/\r?\n/)) {
      if (!line || line.startsWith(':')) continue
      if (line.startsWith('event:')) eventName = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    }
    if (!dataLines.length) return
    const rawData = dataLines.join('\n')
    let parsed = rawData
    try { parsed = JSON.parse(rawData) } catch {}
    onEvent?.(eventName, parsed)
  }

  try {
    while (!signal?.aborted) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let sepIdx
      while ((sepIdx = buffer.search(/\r?\n\r?\n/)) !== -1) {
        const frame = buffer.slice(0, sepIdx)
        const match = buffer.slice(sepIdx).match(/^\r?\n\r?\n/)
        buffer = buffer.slice(sepIdx + (match?.[0]?.length || 2))
        dispatchFrame(frame)
      }
    }
  } finally {
    try { await reader.cancel() } catch {}
  }
}
