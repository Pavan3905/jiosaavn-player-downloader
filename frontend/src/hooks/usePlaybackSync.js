import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiUrl } from '../utils/helpers.js'

const loadAuthActions = () => import('../lib/authActions.js')

const DEVICE_ID_KEY = 'music:device-id:v1'
const emptySession = null

function createDeviceId() {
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

function getDeviceDetails() {
  const ua = navigator.userAgent || ''
  const kind = /ipad|tablet/i.test(ua) ? 'tablet' : /mobi|android|iphone/i.test(ua) ? 'phone' : 'computer'
  const platform = navigator.userAgentData?.platform || navigator.platform || ''
  const browser = /edg/i.test(ua) ? 'Edge' : /firefox/i.test(ua) ? 'Firefox' : /chrome/i.test(ua) ? 'Chrome' : /safari/i.test(ua) ? 'Safari' : 'Browser'
  return { kind, name: kind === 'phone' ? 'This phone' : kind === 'tablet' ? 'This tablet' : `${browser}${platform ? ` on ${platform}` : ''}`.slice(0, 80) }
}

function safeUrl(value) {
  if (typeof value !== 'string') return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? value : undefined
  } catch {
    return undefined
  }
}

export function toPlaybackTrack(track) {
  if (!track?.id) return null
  const image = Array.isArray(track.image) ? track.image.at(-1)?.url : track.image
  const coverImage = Array.isArray(track.coverImage) ? track.coverImage.at(-1)?.url : track.coverImage
  return {
    id: String(track.id),
    name: String(track.name || 'Untitled').slice(0, 300),
    artist: String(track.artist || 'Various Artists').slice(0, 300),
    ...(track.album ? { album: {
      id: track.album.id ? String(track.album.id) : null,
      name: String(track.album.name || 'Single').slice(0, 300),
      ...(safeUrl(track.album.url) ? { url: safeUrl(track.album.url) } : {})
    } } : {}),
    duration: Math.max(0, Number(track.duration) || 0),
    ...(track.year ? { year: String(track.year).slice(0, 12) } : {}),
    ...(track.releaseDate ? { releaseDate: String(track.releaseDate).slice(0, 40) } : {}),
    ...(track.language ? { language: String(track.language).slice(0, 50) } : {}),
    ...(safeUrl(track.url) ? { url: safeUrl(track.url) } : {}),
    ...(safeUrl(image) ? { image: safeUrl(image) } : {}),
    ...(safeUrl(coverImage || image) ? { coverImage: safeUrl(coverImage || image) } : {}),
    hasLyrics: Boolean(track.hasLyrics),
    lyricsId: track.lyricsId ? String(track.lyricsId).slice(0, 128) : null
  }
}

export function usePlaybackSync({ user, player, showToast }) {
  const [deviceId] = useState(createDeviceId)
  const [devices, setDevices] = useState([])
  const [session, setSession] = useState(emptySession)
  const [ready, setReady] = useState(false)
  const [clock, setClock] = useState(Date.now())
  const [isDevicePickerOpen, setDevicePickerOpen] = useState(false)
  const commandCursorRef = useRef(null)
  const accountSnapshotTrackIdRef = useRef('')
  const readyUidRef = useRef('')
  const requestBusyRef = useRef(false)
  const pollAbortRef = useRef(null)
  const playerRef = useRef(player)
  const remoteActiveRef = useRef(false)
  playerRef.current = player
  const details = useMemo(getDeviceDetails, [])
  const uid = user?.uid || ''

  const request = useCallback(async (path, options = {}) => {
    const { getCurrentIdToken } = await loadAuthActions()
    const token = await getCurrentIdToken()
    const response = await fetch(apiUrl(path), {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`
      }
    })
    const json = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = new Error(json.message || `Request failed (${response.status})`)
      error.code = json.code
      throw error
    }
    return json.data || {}
  }, [])

  const remoteActive = Boolean(
    session?.activeDeviceId &&
    session.activeDeviceId !== deviceId &&
    session.activeUntil &&
    Date.parse(session.activeUntil) > clock
  )
  remoteActiveRef.current = remoteActive
  const activeDevice = remoteActive
    ? devices.find((device) => device.deviceId === session.activeDeviceId) || {
        deviceId: session.activeDeviceId,
        name: session.deviceName || 'Other device',
        kind: 'other'
      }
    : null
  const sessionUpdatedAt = typeof session?.updatedAt === 'number'
    ? session.updatedAt
    : Date.parse(session?.updatedAt || '')
  const elapsedRemote = Number.isFinite(sessionUpdatedAt) ? Math.max(0, (clock - sessionUpdatedAt) / 1000) : 0
  const remotePosition = session
    ? Math.min(
        session.duration || Number.MAX_SAFE_INTEGER,
        Math.max(0, (Number(session.position) || 0) + (session.isPlaying ? elapsedRemote : 0))
      )
    : 0

  const sendCommand = useCallback(async (kind, payload = {}, targetDeviceId = session?.activeDeviceId) => {
    if (!uid || !targetDeviceId) return false
    try {
      await request('/api/me/playback/commands', {
        method: 'POST',
        body: JSON.stringify({ targetDeviceId, kind, payload })
      })
      return true
    } catch (error) {
      showToast?.(error.message || 'Could not reach the active player', true)
      return false
    }
  }, [request, session?.activeDeviceId, showToast, uid])

  const transferTo = useCallback(async (targetDeviceId) => {
    const current = session?.activeDeviceId === deviceId
      ? {
          queue: player.queue.length ? player.queue : player.currentTrack ? [player.currentTrack] : [],
          currentIndex: player.currentIndex,
          position: player.audioRef.current?.currentTime || 0,
          isPlaying: player.isPlaying,
          shuffle: player.shuffle,
          repeat: player.repeat,
          volume: player.volume,
          deviceName: details.name
        }
      : session
    const queue = (current?.queue?.length ? current.queue : current?.currentTrack ? [current.currentTrack] : [])
      .slice(0, 40)
      .map(toPlaybackTrack)
      .filter(Boolean)
    if (!queue.length) return false
    const payload = {
      queue,
      currentIndex: Math.min(queue.length - 1, Math.max(0, Number(current.currentIndex) || 0)),
      position: Math.max(0, session?.activeDeviceId === deviceId ? Number(current.position) || 0 : remotePosition),
      isPlaying: Boolean(current.isPlaying),
      shuffle: Boolean(current.shuffle),
      repeat: ['none', 'all', 'one'].includes(current.repeat) ? current.repeat : 'none',
      volume: Math.max(0, Math.min(1, Number(current.volume) || 0)),
      deviceName: details.name
    }
    return sendCommand('transfer', payload, targetDeviceId)
  }, [details.name, deviceId, player, remotePosition, sendCommand, session])

  const publishState = useCallback(async () => {
    const currentPlayer = playerRef.current
    if (!uid || readyUidRef.current !== uid || !ready || !currentPlayer.currentTrack || remoteActiveRef.current) return
    if (accountSnapshotTrackIdRef.current) {
      if (currentPlayer.currentTrack.id !== accountSnapshotTrackIdRef.current) {
        accountSnapshotTrackIdRef.current = ''
      } else if (!currentPlayer.isPlaying) {
        return
      } else {
        accountSnapshotTrackIdRef.current = ''
      }
    }
    try {
      await request('/api/me/playback', {
        method: 'PUT',
        body: JSON.stringify({
          activeDeviceId: deviceId,
          deviceName: details.name,
          queue: currentPlayer.queue.slice(0, 40).map(toPlaybackTrack).filter(Boolean),
          currentIndex: Math.max(-1, Math.min(39, currentPlayer.currentIndex)),
          currentTrack: toPlaybackTrack(currentPlayer.currentTrack),
          isPlaying: currentPlayer.isPlaying,
          position: Math.max(0, Number(currentPlayer.audioRef.current?.currentTime) || 0),
          duration: Math.max(0, Number(currentPlayer.audioRef.current?.duration) || Number(currentPlayer.currentTrack.duration) || 0),
          volume: currentPlayer.volume,
          shuffle: currentPlayer.shuffle,
          repeat: currentPlayer.repeat
        })
      })
    } catch (error) {
      if (error.code === 'DEVICE_ACTIVE_ELSEWHERE') return
      // Device sync is best effort; local playback must remain available offline.
    }
  }, [details.name, deviceId, request, uid])

  useEffect(() => {
    if (!uid) {
      setDevices([])
      setSession(null)
      setReady(false)
      commandCursorRef.current = null
      accountSnapshotTrackIdRef.current = ''
      readyUidRef.current = ''
      return undefined
    }
    setDevices([])
    setSession(null)
    setReady(false)
    commandCursorRef.current = null
    accountSnapshotTrackIdRef.current = ''
    readyUidRef.current = ''
    let alive = true
    let pollTimer = 0
    let heartbeatTimer = 0
    let cancelIdleStart = null

    const heartbeat = async () => {
      try {
        await request('/api/me/playback/devices', {
          method: 'POST',
          body: JSON.stringify({ deviceId, ...details })
        })
      } catch {}
    }

    const scheduleNextPoll = () => {
      if (!alive) return
      clearTimeout(pollTimer)
      pollTimer = setTimeout(poll, document.visibilityState === 'visible' ? 2500 : 8000)
    }

    const poll = async () => {
      if (!alive || requestBusyRef.current) return
      requestBusyRef.current = true
      pollAbortRef.current?.abort()
      const ctrl = new AbortController()
      pollAbortRef.current = ctrl
      try {
        const cursor = commandCursorRef.current
        const query = new URLSearchParams({ deviceId })
        if (cursor !== null) query.set('after', String(cursor))
        const data = await request(`/api/me/playback?${query.toString()}`, { signal: ctrl.signal })
        if (!alive) return
        const nextSession = data.session || null
        const serverTime = Number(data.serverTime) || Date.now()
        const activeUntil = Date.parse(nextSession?.activeUntil || '')
        const activeSession = Number.isFinite(activeUntil) && activeUntil > serverTime
        const activeOnAnotherDevice = Boolean(activeSession &&
          nextSession?.activeDeviceId &&
          nextSession.activeDeviceId !== deviceId)
        const activeOnThisDevice = activeSession && nextSession?.activeDeviceId === deviceId
        const snapshotQueue = (nextSession?.queue || []).map(toPlaybackTrack).filter(Boolean)
        const snapshotTrack = toPlaybackTrack(nextSession?.currentTrack) ||
          snapshotQueue[nextSession?.currentIndex] ||
          null
        if (snapshotTrack && !activeOnAnotherDevice) {
          if (!activeOnThisDevice) accountSnapshotTrackIdRef.current = snapshotTrack.id
          const currentPlayer = playerRef.current
          if (
            !currentPlayer.isPlaying &&
            !currentPlayer.isBuffering &&
            currentPlayer.currentTrack?.id !== snapshotTrack.id
          ) {
            currentPlayer.restorePlaybackState({
              queue: snapshotQueue,
              currentIndex: nextSession.currentIndex,
              currentTrack: snapshotTrack,
              volume: nextSession.volume,
              shuffle: nextSession.shuffle,
              repeat: nextSession.repeat
            })
          }
        } else {
          accountSnapshotTrackIdRef.current = ''
        }
        setSession(nextSession)
        setDevices(data.devices || [])
        setClock(serverTime)
        if (commandCursorRef.current === null) {
          const latestSeq = Number(data.commandSeq) || 0
          const hasPendingTransfer = nextSession?.pendingTransferDeviceId === deviceId
          commandCursorRef.current = hasPendingTransfer ? Math.max(0, latestSeq - 1) : latestSeq
        } else {
          for (const command of data.commands || []) {
            commandCursorRef.current = Math.max(commandCursorRef.current || 0, Number(command.seq) || 0)
            const payload = command.payload || {}
            const currentPlayer = playerRef.current
            if (command.kind === 'toggle') currentPlayer.togglePlayPause()
            else if (command.kind === 'next') currentPlayer.playNext()
            else if (command.kind === 'previous') currentPlayer.playPrev()
            else if (command.kind === 'seek') currentPlayer.seek(payload.seconds || 0)
            else if (command.kind === 'shuffle') currentPlayer.setShuffleMode(payload.enabled ?? !currentPlayer.stateRef.current.shuffle)
            else if (command.kind === 'repeat') currentPlayer.setRepeatMode(payload.repeat || 'none')
            else if (command.kind === 'volume') currentPlayer.changeVolume(payload.volume ?? 0.8)
            else if (command.kind === 'setQueue') {
              const queue = (payload.queue || []).map(toPlaybackTrack).filter(Boolean)
              currentPlayer.replaceQueue(queue, payload.currentIndex ?? currentPlayer.stateRef.current.currentIndex)
            }
            else if (command.kind === 'playQueue' || command.kind === 'transfer') {
              const queue = (payload.queue || []).map(toPlaybackTrack).filter(Boolean)
              if (!queue.length) continue
              const targetIndex = Math.max(0, Math.min(queue.length - 1, Number(payload.currentIndex) || 0))
              if (typeof payload.shuffle === 'boolean') currentPlayer.setShuffleMode(payload.shuffle)
              if (payload.repeat) currentPlayer.setRepeatMode(payload.repeat)
              if (Number.isFinite(Number(payload.volume))) currentPlayer.changeVolume(payload.volume)
              if (command.kind === 'transfer' && payload.isPlaying === false) {
                currentPlayer.playQueue(queue, targetIndex, payload.position || 0)
                currentPlayer.audioRef.current?.pause()
              } else {
                currentPlayer.playQueue(queue, targetIndex, payload.position || 0)
              }
              if (command.kind === 'transfer') {
                await request('/api/me/playback', {
                  method: 'PUT',
                  body: JSON.stringify({
                    activeDeviceId: deviceId,
                    deviceName: details.name,
                    queue: queue.slice(0, 40),
                    currentIndex: targetIndex,
                    currentTrack: queue[targetIndex],
                    isPlaying: Boolean(payload.isPlaying),
                    position: Math.max(0, Number(payload.position) || 0),
                    duration: Number(queue[targetIndex]?.duration) || 0,
                    volume: Math.max(0, Math.min(1, Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : 0.8)),
                    shuffle: Boolean(payload.shuffle),
                    repeat: ['none', 'all', 'one'].includes(payload.repeat) ? payload.repeat : 'none'
                  })
                })
              }
            }
          }
        }
        readyUidRef.current = uid
        setReady(true)
      } catch (err) {
        if (alive && err?.name !== 'AbortError') {
          setReady(true)
        }
      } finally {
        if (pollAbortRef.current === ctrl) pollAbortRef.current = null
        requestBusyRef.current = false
        if (alive) scheduleNextPoll()
      }
    }

    const handleVisibilityChange = () => {
      if (!alive) return
      if (document.visibilityState === 'visible') {
        clearTimeout(pollTimer)
        poll()
      } else {
        scheduleNextPoll()
      }
    }

    const startSync = () => {
      if (!alive) return
      heartbeat()
      poll()
      document.addEventListener('visibilitychange', handleVisibilityChange)
      heartbeatTimer = setInterval(heartbeat, 15_000)
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(startSync, { timeout: 1200 })
      cancelIdleStart = () => window.cancelIdleCallback(idleId)
    } else {
      const bootTimer = setTimeout(startSync, 400)
      cancelIdleStart = () => clearTimeout(bootTimer)
    }

    return () => {
      alive = false
      cancelIdleStart?.()
      pollAbortRef.current?.abort()
      clearTimeout(pollTimer)
      clearInterval(heartbeatTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [details, deviceId, request, uid])

  useEffect(() => {
    if (!ready || !player.currentTrack || remoteActive) return undefined
    if (player.isPlaying) publishState()
    const timer = setInterval(publishState, 3000)
    return () => clearInterval(timer)
  }, [player.currentTrack, player.isPlaying, publishState, ready, remoteActive])

  useEffect(() => {
    if (remoteActive) playerRef.current.audioRef.current?.pause()
  }, [remoteActive])

  return {
    deviceId,
    deviceName: details.name,
    devices,
    session,
    remoteActive,
    activeDevice,
    remotePosition,
    isDevicePickerOpen,
    openDevicePicker: () => setDevicePickerOpen(true),
    closeDevicePicker: () => setDevicePickerOpen(false),
    sendCommand,
    transferTo
  }
}
