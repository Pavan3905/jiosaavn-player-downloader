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

function devicesFingerprint(list = []) {
  return list.map((d) => `${d.deviceId}:${d.name}:${d.kind}`).join('|')
}

function sessionFingerprint(s, isRemote) {
  if (!s) return ''
  return [
    s.activeDeviceId || '',
    s.deviceName || '',
    s.pendingTransferDeviceId || '',
    s.pendingTransferId || '',
    s.currentTrack?.id || '',
    s.currentIndex ?? -1,
    s.queue?.length || 0,
    Boolean(s.isPlaying),
    Boolean(s.shuffle),
    s.repeat || 'none',
    isRemote ? Math.round((Number(s.position) || 0) * 10) : 0,
    isRemote ? String(s.updatedAt || '') : ''
  ].join('|')
}

export function usePlaybackSync({ user, player, showToast }) {
  const [deviceId] = useState(createDeviceId)
  const [devices, setDevices] = useState([])
  const [session, setSession] = useState(emptySession)
  const [ready, setReady] = useState(false)
  const [clock, setClock] = useState(Date.now())
  const [isDevicePickerOpen, setDevicePickerOpen] = useState(false)
  const [transferringTo, setTransferringTo] = useState(null)

  const commandCursorRef = useRef(null)
  const accountSnapshotTrackIdRef = useRef('')
  const readyUidRef = useRef('')
  const readyRef = useRef(false)
  const authModRef = useRef(null)
  const requestBusyRef = useRef(false)
  const pollAbortRef = useRef(null)
  const pollNowRef = useRef(() => {})
  const playerRef = useRef(player)
  const remoteActiveRef = useRef(false)
  const suppressPublishRef = useRef(false)
  const pendingHandoffRef = useRef(null)
  const devicesKeyRef = useRef('')
  const devicesCountRef = useRef(0)
  const sessionKeyRef = useRef('')
  const serverPendingTargetRef = useRef('')
  const pickerOpenRef = useRef(false)
  const isMountedRef = useRef(true)

  playerRef.current = player
  pickerOpenRef.current = isDevicePickerOpen
  const details = useMemo(getDeviceDetails, [])
  const uid = user?.uid || ''

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  const request = useCallback(async (path, options = {}) => {
    const authMod = authModRef.current || await loadAuthActions()
    authModRef.current = authMod
    const token = await authMod.getCurrentIdToken()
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

  useEffect(() => {
    if (!remoteActive || !session?.isPlaying) return undefined
    const timer = setInterval(() => {
      setClock(Date.now())
    }, 1000)
    return () => clearInterval(timer)
  }, [remoteActive, session?.isPlaying])

  const buildLocalPlaybackPayload = useCallback((overrides = {}) => {
    const currentPlayer = playerRef.current
    const queue = (overrides.queue || currentPlayer.queue || []).slice(0, 40).map(toPlaybackTrack).filter(Boolean)
    const currentIndex = overrides.currentIndex !== undefined
      ? Math.max(-1, Math.min(39, overrides.currentIndex))
      : Math.max(-1, Math.min(39, currentPlayer.currentIndex))
    const track = overrides.currentTrack || toPlaybackTrack(currentPlayer.currentTrack)
    if (!track) return null
    const position = overrides.position !== undefined
      ? Math.max(0, Number(overrides.position) || 0)
      : Math.max(0, Number(currentPlayer.getEffectivePosition?.()) || 0)
    return {
      activeDeviceId: deviceId,
      deviceName: details.name,
      queue,
      currentIndex,
      currentTrack: track,
      isPlaying: overrides.isPlaying !== undefined ? Boolean(overrides.isPlaying) : Boolean(currentPlayer.isPlaying),
      position,
      duration: Math.max(0, Number(currentPlayer.audioRef.current?.duration) || Number(track.duration) || 0),
      volume: overrides.volume !== undefined ? Math.max(0, Math.min(1, Number(overrides.volume) || 0)) : currentPlayer.volume,
      shuffle: overrides.shuffle !== undefined ? Boolean(overrides.shuffle) : Boolean(currentPlayer.shuffle),
      repeat: overrides.repeat || currentPlayer.repeat || 'none',
      playbackRate: Number(currentPlayer.playbackRate) || 1,
      ...(overrides.transferId ? { transferId: overrides.transferId } : {}),
      ...(overrides.takeover ? { takeover: true } : {})
    }
  }, [details.name, deviceId])

  const sendCommand = useCallback(async (kind, payload = {}, targetDeviceId = session?.activeDeviceId, { silent = false } = {}) => {
    if (!uid || !targetDeviceId) return false
    try {
      await request('/api/me/playback/commands', {
        method: 'POST',
        body: JSON.stringify({ targetDeviceId, kind, payload })
      })
      return true
    } catch (error) {
      if (!silent) showToast?.(error.message || 'Could not reach the active player', true)
      return false
    }
  }, [request, session?.activeDeviceId, showToast, uid])

  const publishState = useCallback(async (overrides = {}) => {
    const currentPlayer = playerRef.current
    const isClaim = Boolean(overrides.transferId || overrides.takeover)
    if (!uid || (!isClaim && (readyUidRef.current !== uid || !readyRef.current || remoteActiveRef.current || suppressPublishRef.current))) return false
    if (!currentPlayer.currentTrack && !overrides.currentTrack) return false

    if (!isClaim && accountSnapshotTrackIdRef.current) {
      if (currentPlayer.currentTrack?.id !== accountSnapshotTrackIdRef.current) {
        accountSnapshotTrackIdRef.current = ''
      } else if (!currentPlayer.isPlaying) {
        return false
      } else {
        accountSnapshotTrackIdRef.current = ''
      }
    }

    const payload = buildLocalPlaybackPayload(overrides)
    if (!payload) return false
    try {
      await request('/api/me/playback', {
        method: 'PUT',
        body: JSON.stringify(payload)
      })
      return true
    } catch (error) {
      if (error.code === 'DEVICE_ACTIVE_ELSEWHERE') {
        pollNowRef.current?.()
        return false
      }
      return false
    }
  }, [buildLocalPlaybackPayload, request, uid])

  const transferTo = useCallback(async (targetDeviceId) => {
    const currentPlayer = playerRef.current
    const isLocalSource = Boolean(
      currentPlayer.currentTrack &&
      (!remoteActiveRef.current || session?.activeDeviceId === deviceId)
    )
    const source = isLocalSource
      ? {
          queue: currentPlayer.queue.length ? currentPlayer.queue : [currentPlayer.currentTrack],
          currentIndex: currentPlayer.currentIndex,
          position: currentPlayer.getEffectivePosition?.() || 0,
          isPlaying: currentPlayer.isPlaying,
          shuffle: currentPlayer.shuffle,
          repeat: currentPlayer.repeat,
          volume: currentPlayer.volume,
          playbackRate: currentPlayer.playbackRate
        }
      : session

    const queue = (source?.queue?.length ? source.queue : source?.currentTrack ? [source.currentTrack] : [])
      .slice(0, 40)
      .map(toPlaybackTrack)
      .filter(Boolean)
    if (!queue.length) return false

    const targetIndex = Math.min(queue.length - 1, Math.max(0, Number(source?.currentIndex) || 0))
    const livePos = Math.max(0, isLocalSource ? (Number(source?.position) || 0) : remotePosition)

    // Case 1: Pulling playback onto THIS device inside the click gesture
    if (targetDeviceId === deviceId) {
      suppressPublishRef.current = true
      setTransferringTo(deviceId)
      try {
        if (typeof source?.shuffle === 'boolean') currentPlayer.setShuffleMode(source.shuffle)
        if (source?.repeat) currentPlayer.setRepeatMode(source.repeat)
        if (Number.isFinite(Number(source?.playbackRate))) currentPlayer.changePlaybackRate(source.playbackRate)

        const compensatedPos = source?.isPlaying ? Math.max(0, livePos) : livePos
        if (source?.isPlaying === false) {
          currentPlayer.restorePlaybackState({
            queue,
            currentIndex: targetIndex,
            currentTrack: queue[targetIndex],
            position: compensatedPos,
            volume: currentPlayer.volume,
            shuffle: source.shuffle,
            repeat: source.repeat,
            playbackRate: source.playbackRate
          })
          await publishState({
            queue,
            currentIndex: targetIndex,
            currentTrack: queue[targetIndex],
            position: compensatedPos,
            isPlaying: false,
            takeover: true
          })
          pollNowRef.current?.()
          showToast?.('Moved playback to this device')
          return true
        }

        const startRes = await currentPlayer.playQueue(queue, targetIndex, compensatedPos, {
          waitForPlaying: true
        })
        if (!startRes?.started) {
          showToast?.('Could not start playback on this device', true)
          return false
        }
        await publishState({
          queue,
          currentIndex: targetIndex,
          currentTrack: queue[targetIndex],
          position: currentPlayer.getEffectivePosition?.() || compensatedPos,
          isPlaying: true,
          takeover: true
        })
        pollNowRef.current?.()
        showToast?.('Playing on this device')
        return true
      } finally {
        suppressPublishRef.current = false
        setTransferringTo(null)
      }
    }

    // Case 2: Pushing playback TO another device without stopping local audio until confirmed
    const transferId = crypto.randomUUID()
    const targetName = devices.find((d) => d.deviceId === targetDeviceId)?.name || 'selected device'
    pendingHandoffRef.current = {
      transferId,
      targetDeviceId,
      targetName,
      startedAt: Date.now()
    }
    setTransferringTo(targetDeviceId)
    showToast?.(`Starting playback on ${targetName}…`)

    const ok = await sendCommand('transfer', {
      queue,
      currentIndex: targetIndex,
      position: livePos,
      isPlaying: Boolean(source?.isPlaying ?? true),
      shuffle: Boolean(source?.shuffle),
      repeat: ['none', 'all', 'one'].includes(source?.repeat) ? source.repeat : 'none',
      volume: Math.max(0, Math.min(1, Number(source?.volume) || 0.8)),
      playbackRate: Number(source?.playbackRate) || 1,
      deviceName: details.name,
      transferId,
      fromDeviceId: deviceId,
      sentAt: Date.now()
    }, targetDeviceId)

    if (!ok) {
      pendingHandoffRef.current = null
      setTransferringTo(null)
      return false
    }
    pollNowRef.current?.()
    return true
  }, [details.name, deviceId, devices, publishState, remotePosition, sendCommand, session, showToast])

  useEffect(() => {
    if (!transferringTo) return undefined
    const timer = setTimeout(() => {
      if (pendingHandoffRef.current?.targetDeviceId === transferringTo) {
        const name = pendingHandoffRef.current.targetName || 'that device'
        pendingHandoffRef.current = null
        setTransferringTo(null)
        showToast?.(`${name} did not respond; continuing here`, true)
      }
    }, 15_000)
    return () => clearTimeout(timer)
  }, [showToast, transferringTo])

  useEffect(() => {
    if (!uid) {
      devicesKeyRef.current = ''
      devicesCountRef.current = 0
      sessionKeyRef.current = ''
      pendingHandoffRef.current = null
      readyRef.current = false
      setTransferringTo(null)
      setDevices([])
      setSession(null)
      setReady(false)
      commandCursorRef.current = null
      accountSnapshotTrackIdRef.current = ''
      readyUidRef.current = ''
      return undefined
    }

    devicesKeyRef.current = ''
    devicesCountRef.current = 0
    sessionKeyRef.current = ''
    pendingHandoffRef.current = null
    readyRef.current = false
    setTransferringTo(null)
    setDevices([])
    setSession(null)
    setReady(false)
    commandCursorRef.current = null
    accountSnapshotTrackIdRef.current = ''
    readyUidRef.current = ''
    loadAuthActions().then((mod) => { authModRef.current = mod }).catch(() => {})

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
      const hasPending = Boolean(pendingHandoffRef.current) || serverPendingTargetRef.current === deviceId
      let interval = 6000
      if (hasPending) {
        interval = 350
      } else if (document.visibilityState !== 'visible') {
        interval = 15000
      } else if (devicesCountRef.current > 1 || pickerOpenRef.current) {
        interval = 1100
      }
      pollTimer = setTimeout(poll, interval)
    }

    const handleIncomingCommand = async (command) => {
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
        const q = (payload.queue || []).map(toPlaybackTrack).filter(Boolean)
        currentPlayer.replaceQueue(q, payload.currentIndex ?? currentPlayer.stateRef.current.currentIndex)
      } else if (command.kind === 'cancelTransfer') {
        if (pendingHandoffRef.current && (!payload.transferId || payload.transferId === pendingHandoffRef.current.transferId)) {
          pendingHandoffRef.current = null
          setTransferringTo(null)
          showToast?.(
            payload.reason === 'blocked'
              ? 'Tap "Play here" on the other device to start audio'
              : 'Transfer cancelled; continuing playback here'
          )
        }
      } else if (command.kind === 'playQueue') {
        const q = (payload.queue || []).map(toPlaybackTrack).filter(Boolean)
        if (!q.length) return
        const idx = Math.max(0, Math.min(q.length - 1, Number(payload.currentIndex) || 0))
        currentPlayer.playQueue(q, idx, payload.position || 0)
      } else if (command.kind === 'transfer') {
        const q = (payload.queue || []).map(toPlaybackTrack).filter(Boolean)
        if (!q.length) return
        const targetIndex = Math.max(0, Math.min(q.length - 1, Number(payload.currentIndex) || 0))
        const netCompensation = payload.isPlaying && payload.sentAt
          ? Math.max(0, Math.min(3, (Date.now() - payload.sentAt) / 1000))
          : 0
        const targetPos = Math.max(0, (Number(payload.position) || 0) + netCompensation)

        suppressPublishRef.current = true
        try {
          if (typeof payload.shuffle === 'boolean') currentPlayer.setShuffleMode(payload.shuffle)
          if (payload.repeat) currentPlayer.setRepeatMode(payload.repeat)
          if (Number.isFinite(Number(payload.volume))) currentPlayer.changeVolume(payload.volume)
          if (Number.isFinite(Number(payload.playbackRate))) currentPlayer.changePlaybackRate(payload.playbackRate)

          if (payload.isPlaying === false) {
            currentPlayer.restorePlaybackState({
              queue: q,
              currentIndex: targetIndex,
              currentTrack: q[targetIndex],
              position: targetPos,
              volume: Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : currentPlayer.volume,
              shuffle: payload.shuffle,
              repeat: payload.repeat,
              playbackRate: payload.playbackRate
            })
            await request('/api/me/playback', {
              method: 'PUT',
              body: JSON.stringify({
                activeDeviceId: deviceId,
                deviceName: details.name,
                queue: q.slice(0, 40),
                currentIndex: targetIndex,
                currentTrack: q[targetIndex],
                isPlaying: false,
                position: targetPos,
                duration: Number(q[targetIndex]?.duration) || 0,
                volume: Math.max(0, Math.min(1, Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : 0.8)),
                shuffle: Boolean(payload.shuffle),
                repeat: ['none', 'all', 'one'].includes(payload.repeat) ? payload.repeat : 'none',
                ...(payload.transferId ? { transferId: payload.transferId } : {})
              })
            })
            return
          }

          const startRes = await currentPlayer.playQueue(q, targetIndex, targetPos, {
            waitForPlaying: true,
            silentAutoplayFallback: true
          })

          if (!startRes?.started) {
            currentPlayer.restorePlaybackState({
              queue: q,
              currentIndex: targetIndex,
              currentTrack: q[targetIndex],
              position: targetPos,
              volume: Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : currentPlayer.volume,
              shuffle: payload.shuffle,
              repeat: payload.repeat,
              playbackRate: payload.playbackRate
            })
            if (payload.fromDeviceId) {
              await request('/api/me/playback/commands', {
                method: 'POST',
                body: JSON.stringify({
                  targetDeviceId: payload.fromDeviceId,
                  kind: 'cancelTransfer',
                  payload: {
                    transferId: payload.transferId,
                    reason: startRes?.reason || 'blocked'
                  }
                })
              }).catch(() => {})
            }
            if (startRes?.reason === 'blocked') {
              showToast?.('Tap Play to resume from this device')
            }
            return
          }

          const confirmedPos = Math.max(0, Number(currentPlayer.getEffectivePosition?.()) || targetPos)
          await request('/api/me/playback', {
            method: 'PUT',
            body: JSON.stringify({
              activeDeviceId: deviceId,
              deviceName: details.name,
              queue: q.slice(0, 40),
              currentIndex: targetIndex,
              currentTrack: q[targetIndex],
              isPlaying: true,
              position: confirmedPos,
              duration: Number(currentPlayer.audioRef.current?.duration) || Number(q[targetIndex]?.duration) || 0,
              volume: Math.max(0, Math.min(1, Number.isFinite(Number(payload.volume)) ? Number(payload.volume) : 0.8)),
              shuffle: Boolean(payload.shuffle),
              repeat: ['none', 'all', 'one'].includes(payload.repeat) ? payload.repeat : 'none',
              playbackRate: Number(currentPlayer.playbackRate) || 1,
              ...(payload.transferId ? { transferId: payload.transferId } : {})
            })
          })
          showToast?.('Playing on this device')
        } finally {
          suppressPublishRef.current = false
        }
      }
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
        const activeOnAnotherDevice = Boolean(
          activeSession &&
          nextSession?.activeDeviceId &&
          nextSession.activeDeviceId !== deviceId
        )
        const activeOnThisDevice = Boolean(activeSession && nextSession?.activeDeviceId === deviceId)
        const snapshotQueue = (nextSession?.queue || []).map(toPlaybackTrack).filter(Boolean)
        const snapshotTrack = toPlaybackTrack(nextSession?.currentTrack) ||
          snapshotQueue[nextSession?.currentIndex] ||
          null

        const isInitialSync = readyUidRef.current !== uid

        if (snapshotTrack && !activeOnAnotherDevice && isInitialSync) {
          if (!activeOnThisDevice) accountSnapshotTrackIdRef.current = snapshotTrack.id
          const currentPlayer = playerRef.current
          if (!currentPlayer.isPlaying && !currentPlayer.isBuffering) {
            const savedPos = Math.max(0, Number(nextSession?.position) || 0)
            const idx = Math.max(0, Math.min(Math.max(0, snapshotQueue.length - 1), Number(nextSession?.currentIndex) || 0))
            const queueToLoad = snapshotQueue.length ? snapshotQueue : [snapshotTrack]
            const { consumeInteractiveLogin } = await loadAuthActions()
            const justLoggedIn = consumeInteractiveLogin()
            if (justLoggedIn) {
              const autoRes = await currentPlayer.playQueue(queueToLoad, idx, savedPos, {
                waitForPlaying: true,
                silentAutoplayFallback: true
              })
              if (!autoRes?.started) {
                currentPlayer.restorePlaybackState({
                  queue: queueToLoad,
                  currentIndex: idx,
                  currentTrack: snapshotTrack,
                  position: savedPos,
                  volume: nextSession.volume,
                  shuffle: nextSession.shuffle,
                  repeat: nextSession.repeat,
                  playbackRate: nextSession.playbackRate
                })
              }
            } else {
              currentPlayer.restorePlaybackState({
                queue: queueToLoad,
                currentIndex: idx,
                currentTrack: snapshotTrack,
                position: savedPos,
                volume: nextSession.volume,
                shuffle: nextSession.shuffle,
                repeat: nextSession.repeat,
                playbackRate: nextSession.playbackRate
              })
            }
          }
        } else if (!snapshotTrack) {
          accountSnapshotTrackIdRef.current = ''
        }

        // Check handoff confirmation back to source device
        if (pendingHandoffRef.current && activeOnAnotherDevice) {
          if (nextSession?.activeDeviceId === pendingHandoffRef.current.targetDeviceId) {
            const targetName = pendingHandoffRef.current.targetName || nextSession?.deviceName || 'another device'
            pendingHandoffRef.current = null
            setTransferringTo(null)
            showToast?.(`Now playing on ${targetName}`)
          }
        }

        const nextDevices = data.devices || []
        devicesCountRef.current = nextDevices.length
        const nextDevKey = devicesFingerprint(nextDevices)
        if (nextDevKey !== devicesKeyRef.current) {
          devicesKeyRef.current = nextDevKey
          setDevices(nextDevices)
        }

        const nextSessKey = sessionFingerprint(nextSession, activeOnAnotherDevice)
        serverPendingTargetRef.current = nextSession?.pendingTransferDeviceId || ''
        if (nextSessKey !== sessionKeyRef.current || activeOnAnotherDevice) {
          sessionKeyRef.current = nextSessKey
          setSession(nextSession)
        }
        if (activeOnAnotherDevice || isInitialSync) {
          setClock(serverTime)
        }

        if (commandCursorRef.current === null) {
          const latestSeq = Number(data.commandSeq) || 0
          const hasPendingTransfer = nextSession?.pendingTransferDeviceId === deviceId
          commandCursorRef.current = hasPendingTransfer ? Math.max(0, latestSeq - 1) : latestSeq
        } else {
          for (const command of data.commands || []) {
            commandCursorRef.current = Math.max(commandCursorRef.current || 0, Number(command.seq) || 0)
            await handleIncomingCommand(command)
          }
        }
        readyUidRef.current = uid
        readyRef.current = true
        setReady(true)
      } catch (err) {
        if (alive && err?.name !== 'AbortError') {
          readyRef.current = true
          setReady(true)
        }
      } finally {
        if (pollAbortRef.current === ctrl) pollAbortRef.current = null
        requestBusyRef.current = false
        if (alive) scheduleNextPoll()
      }
    }

    pollNowRef.current = () => {
      clearTimeout(pollTimer)
      poll()
    }

    const handleVisibilityChange = () => {
      if (!alive) return
      if (document.visibilityState === 'visible') {
        clearTimeout(pollTimer)
        poll()
      } else {
        publishState()
        scheduleNextPoll()
      }
    }

    const handlePageHide = () => {
      if (!alive || remoteActiveRef.current || suppressPublishRef.current) return
      const payload = buildLocalPlaybackPayload()
      const token = authModRef.current?.getCachedIdToken?.()
      if (!payload || !token) return
      fetch(apiUrl('/api/me/playback'), {
        method: 'PUT',
        keepalive: true,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      }).catch(() => {})
    }

    const startSync = () => {
      if (!alive) return
      heartbeat()
      poll()
      document.addEventListener('visibilitychange', handleVisibilityChange)
      window.addEventListener('pagehide', handlePageHide)
      heartbeatTimer = setInterval(heartbeat, 15_000)
    }

    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(startSync, { timeout: 600 })
      cancelIdleStart = () => window.cancelIdleCallback(idleId)
    } else {
      const bootTimer = setTimeout(startSync, 200)
      cancelIdleStart = () => clearTimeout(bootTimer)
    }

    return () => {
      alive = false
      pollNowRef.current = () => {}
      cancelIdleStart?.()
      pollAbortRef.current?.abort()
      clearTimeout(pollTimer)
      clearInterval(heartbeatTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [buildLocalPlaybackPayload, details, deviceId, publishState, request, showToast, uid])

  useEffect(() => {
    if (!ready || !player.currentTrack || remoteActive) return undefined
    if (player.isPlaying) publishState()
    const timer = setInterval(() => {
      publishState()
    }, 3000)
    return () => clearInterval(timer)
  }, [player.currentTrack, player.isPlaying, publishState, ready, remoteActive])

  // Also save position cleanly right when pausing locally
  useEffect(() => {
    if (!ready || !player.currentTrack || remoteActive) return
    if (!player.isPlaying) publishState()
  }, [player.isPlaying, player.currentTrack, publishState, ready, remoteActive])

  // Stop local audio ONLY once remote device actually owns active session
  useEffect(() => {
    if (remoteActive) {
      playerRef.current.fadeOutAndPause?.(220)
    }
  }, [remoteActive])

  return {
    deviceId,
    deviceName: details.name,
    devices,
    session,
    remoteActive,
    activeDevice,
    remotePosition,
    transferringTo,
    isDevicePickerOpen,
    openDevicePicker: () => {
      setDevicePickerOpen(true)
      pollNowRef.current?.()
    },
    closeDevicePicker: () => setDevicePickerOpen(false),
    sendCommand,
    transferTo
  }
}
