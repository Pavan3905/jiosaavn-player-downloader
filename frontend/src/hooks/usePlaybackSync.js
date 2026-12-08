import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { apiUrl, getAudioUrlFromTrack } from '../utils/helpers.js'
import { authRequest, connectAuthEventStream } from '../lib/apiClient.js'
import { getOrCreateDeviceId, loadAccountBootstrap } from '../lib/bootstrapCache.js'
import { getHistoryService } from '../services/historyService.js'

const loadAuthActions = () => import('../lib/authActions.js')
const emptySession = null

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

function safeSaavnUrl(value) {
  const urlStr = safeUrl(value)
  if (!urlStr) return undefined
  try {
    const { hostname } = new URL(urlStr)
    return (hostname === 'saavncdn.com' || hostname.endsWith('.saavncdn.com')) ? urlStr : undefined
  } catch {
    return undefined
  }
}

export function toPlaybackTrack(track, { includeStreamUrl = false } = {}) {
  if (!track?.id) return null
  const image = Array.isArray(track.image) ? track.image.at(-1)?.url : track.image
  const coverImage = Array.isArray(track.coverImage) ? track.coverImage.at(-1)?.url : track.coverImage
  const directStream = includeStreamUrl ? safeSaavnUrl(track.resolvedUrl || getAudioUrlFromTrack(track)) : undefined
  return {
    id: String(track.id),
    name: String(track.name || 'Untitled').slice(0, 300),
    artist: String(track.artist || 'Various Artists').slice(0, 300),
    ...(track.album ? {
      album: {
        id: track.album.id ? String(track.album.id) : null,
        name: String(track.album.name || 'Single').slice(0, 300),
        ...(safeUrl(track.album.url) ? { url: safeUrl(track.album.url) } : {})
      }
    } : {}),
    duration: Math.max(0, Number(track.duration) || 0),
    ...(track.year ? { year: String(track.year).slice(0, 12) } : {}),
    ...(track.releaseDate ? { releaseDate: String(track.releaseDate).slice(0, 40) } : {}),
    ...(track.language ? { language: String(track.language).slice(0, 50) } : {}),
    ...(safeUrl(track.url) ? { url: safeUrl(track.url) } : {}),
    ...(safeUrl(image) ? { image: safeUrl(image) } : {}),
    ...(safeUrl(coverImage || image) ? { coverImage: safeUrl(coverImage || image) } : {}),
    ...(directStream ? { resolvedUrl: directStream } : {}),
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
    Math.round((Number(s.volume) || 0) * 100),
    isRemote ? Math.round((Number(s.position) || 0) * 10) : 0,
    isRemote ? String(s.updatedAt || '') : ''
  ].join('|')
}

export function usePlaybackSync({ user, player, showToast }) {
  const [deviceId] = useState(getOrCreateDeviceId)
  const [devices, setDevices] = useState([])
  const [session, setSession] = useState(emptySession)
  const [ready, setReady] = useState(false)
  const [, setExpiryTick] = useState(0)
  const [isDevicePickerOpen, setDevicePickerOpen] = useState(false)
  const [transferringTo, setTransferringTo] = useState(null)

  const remotePosListenersRef = useRef(new Set())
  const commandCursorRef = useRef(null)
  const accountSnapshotTrackIdRef = useRef('')
  const readyUidRef = useRef('')
  const readyRef = useRef(false)
  const authModRef = useRef(null)
  const sseConnectedRef = useRef(false)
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
    return () => { isMountedRef.current = false }
  }, [])

  const request = useCallback(async (path, options = {}) => {
    return authRequest(path, options)
  }, [])

  const activeUntilMs = session?.activeUntil ? Date.parse(session.activeUntil) : 0
  const remoteActive = Boolean(
    session?.activeDeviceId &&
    session.activeDeviceId !== deviceId &&
    activeUntilMs > Date.now()
  )
  remoteActiveRef.current = remoteActive

  const activeDevice = remoteActive
    ? devices.find((device) => device.deviceId === session.activeDeviceId) || {
        deviceId: session.activeDeviceId,
        name: session.deviceName || 'Other device',
        kind: 'other'
      }
    : null

  const getRemotePosition = useCallback((now = Date.now()) => {
    if (!session) return 0
    const updatedAt = typeof session.updatedAt === 'number'
      ? session.updatedAt
      : Date.parse(session.updatedAt || '')
    const elapsed = Number.isFinite(updatedAt) ? Math.max(0, (now - updatedAt) / 1000) : 0
    return Math.min(
      session.duration || Number.MAX_SAFE_INTEGER,
      Math.max(0, (Number(session.position) || 0) + (session.isPlaying ? elapsed : 0))
    )
  }, [session])

  useEffect(() => {
    if (!remoteActive || !activeUntilMs) return undefined
    const delay = Math.max(60, activeUntilMs - Date.now() + 60)
    const timer = setTimeout(() => setExpiryTick((n) => n + 1), delay)
    return () => clearTimeout(timer)
  }, [activeUntilMs, remoteActive])

  useEffect(() => {
    remotePosListenersRef.current.forEach((cb) => cb(getRemotePosition()))
    if (!remoteActive || !session?.isPlaying) return undefined
    const timer = setInterval(() => {
      const pos = getRemotePosition()
      remotePosListenersRef.current.forEach((cb) => cb(pos))
    }, 450)
    return () => clearInterval(timer)
  }, [getRemotePosition, remoteActive, session?.isPlaying])

  const subscribeRemotePosition = useCallback((cb) => {
    remotePosListenersRef.current.add(cb)
    return () => { remotePosListenersRef.current.delete(cb) }
  }, [])

  const buildLocalPlaybackPayload = useCallback((overrides = {}) => {
    const currentPlayer = playerRef.current
    const queue = (overrides.queue || currentPlayer.queue || []).slice(0, 40).map((t) => toPlaybackTrack(t)).filter(Boolean)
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
      if (error.code === 'DEVICE_ACTIVE_ELSEWHERE') pollNowRef.current?.()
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
      .map((t) => toPlaybackTrack(t, { includeStreamUrl: true }))
      .filter(Boolean)
    if (!queue.length) return false

    const targetIndex = Math.min(queue.length - 1, Math.max(0, Number(source?.currentIndex) || 0))
    const livePos = Math.max(0, isLocalSource ? (Number(source?.position) || 0) : getRemotePosition())

    if (targetDeviceId === deviceId) {
      suppressPublishRef.current = true
      setTransferringTo(deviceId)
      try {
        if (typeof source?.shuffle === 'boolean') currentPlayer.setShuffleMode(source.shuffle)
        if (source?.repeat) currentPlayer.setRepeatMode(source.repeat)
        if (Number.isFinite(Number(source?.playbackRate))) currentPlayer.changePlaybackRate(source.playbackRate)

        if (source?.isPlaying === false) {
          currentPlayer.restorePlaybackState({
            queue,
            currentIndex: targetIndex,
            currentTrack: queue[targetIndex],
            position: livePos,
            volume: currentPlayer.volume,
            shuffle: source.shuffle,
            repeat: source.repeat,
            playbackRate: source.playbackRate
          })
          await publishState({
            queue,
            currentIndex: targetIndex,
            currentTrack: queue[targetIndex],
            position: livePos,
            isPlaying: false,
            takeover: true
          })
          pollNowRef.current?.()
          showToast?.('Moved playback to this device')
          return true
        }

        const startRes = await currentPlayer.playQueue(queue, targetIndex, livePos, { waitForPlaying: true })
        if (!startRes?.started) {
          showToast?.('Could not start playback on this device', true)
          return false
        }
        await publishState({
          queue,
          currentIndex: targetIndex,
          currentTrack: queue[targetIndex],
          position: currentPlayer.getEffectivePosition?.() || livePos,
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

    const transferId = crypto.randomUUID()
    const targetName = devices.find((d) => d.deviceId === targetDeviceId)?.name || 'selected device'
    pendingHandoffRef.current = { transferId, targetDeviceId, targetName, startedAt: Date.now() }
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
    return true
  }, [details.name, deviceId, devices, getRemotePosition, publishState, sendCommand, session, showToast])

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

  // Real-time SSE + bootstrap hydration + fast adaptive fallback sync loop
  useEffect(() => {
    if (!uid) {
      devicesKeyRef.current = ''
      devicesCountRef.current = 0
      sessionKeyRef.current = ''
      pendingHandoffRef.current = null
      readyRef.current = false
      sseConnectedRef.current = false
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
    sseConnectedRef.current = false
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
    let sseReconnectTimer = 0
    let sseCtrl = null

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
      // If SSE is healthy, polling runs solely as a lightweight background guard; if SSE drops, fall back cleanly to short-poll.
      let interval = sseConnectedRef.current ? 15_000 : 4000
      if (hasPending) interval = sseConnectedRef.current ? 1200 : 320
      else if (document.visibilityState !== 'visible') interval = 20_000
      else if (!sseConnectedRef.current && (devicesCountRef.current > 1 || pickerOpenRef.current)) interval = 900
      pollTimer = setTimeout(() => poll({ allowLongPoll: !sseConnectedRef.current }), interval)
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
        const q = (payload.queue || []).map((t) => toPlaybackTrack(t)).filter(Boolean)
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
        const q = (payload.queue || []).map((t) => toPlaybackTrack(t)).filter(Boolean)
        if (!q.length) return
        const idx = Math.max(0, Math.min(q.length - 1, Number(payload.currentIndex) || 0))
        currentPlayer.playQueue(q, idx, payload.position || 0)
      } else if (command.kind === 'transfer') {
        const q = (payload.queue || []).map((t) => ({ ...toPlaybackTrack(t, { includeStreamUrl: true }) })).filter(Boolean)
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
                  payload: { transferId: payload.transferId, reason: startRes?.reason || 'blocked' }
                })
              }).catch(() => {})
            }
            if (startRes?.reason === 'blocked') showToast?.('Tap Play to resume from this device')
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

    const applyPlaybackData = async (data) => {
      if (!alive || !data) return
      const nextSession = data.session || null
      const serverTime = Number(data.serverTime) || Date.now()
      const activeUntil = Date.parse(nextSession?.activeUntil || '')
      const activeSession = Number.isFinite(activeUntil) && activeUntil > serverTime
      const activeOnAnotherDevice = Boolean(activeSession && nextSession?.activeDeviceId && nextSession.activeDeviceId !== deviceId)
      const activeOnThisDevice = Boolean(activeSession && nextSession?.activeDeviceId === deviceId)
      const snapshotQueue = (nextSession?.queue || []).map((t) => toPlaybackTrack(t)).filter(Boolean)
      const snapshotTrack = toPlaybackTrack(nextSession?.currentTrack) || snapshotQueue[nextSession?.currentIndex] || null

      const isInitialSync = readyUidRef.current !== uid

      if (snapshotTrack && !activeOnAnotherDevice && isInitialSync) {
        if (!activeOnThisDevice) accountSnapshotTrackIdRef.current = snapshotTrack.id
        const currentPlayer = playerRef.current
        if (!currentPlayer.isPlaying && !currentPlayer.isBuffering) {
          const savedPos = Math.max(0, Number(nextSession?.position) || 0)
          const idx = Math.max(0, Math.min(Math.max(0, snapshotQueue.length - 1), Number(nextSession?.currentIndex) || 0))
          const queueToLoad = snapshotQueue.length ? snapshotQueue : [snapshotTrack]
          const { consumeInteractiveLogin } = authModRef.current || await loadAuthActions()
          const justLoggedIn = consumeInteractiveLogin()
          if (justLoggedIn) {
            const autoRes = await currentPlayer.playQueue(queueToLoad, idx, savedPos, {
              waitForPlaying: true,
              silentAutoplayFallback: true
            })
            if (!autoRes?.started) {
              currentPlayer.restorePlaybackState({
                queue: queueToLoad, currentIndex: idx, currentTrack: snapshotTrack, position: savedPos,
                volume: nextSession.volume, shuffle: nextSession.shuffle, repeat: nextSession.repeat, playbackRate: nextSession.playbackRate
              })
            }
          } else {
            currentPlayer.restorePlaybackState({
              queue: queueToLoad, currentIndex: idx, currentTrack: snapshotTrack, position: savedPos,
              volume: nextSession.volume, shuffle: nextSession.shuffle, repeat: nextSession.repeat, playbackRate: nextSession.playbackRate
            })
          }
        }
      } else if (!snapshotTrack) {
        accountSnapshotTrackIdRef.current = ''
      }

      if (pendingHandoffRef.current && activeOnAnotherDevice) {
        if (nextSession?.activeDeviceId === pendingHandoffRef.current.targetDeviceId) {
          const targetName = pendingHandoffRef.current.targetName || nextSession?.deviceName || 'another device'
          pendingHandoffRef.current = null
          setTransferringTo(null)
          showToast?.(`Now playing on ${targetName}`)
        }
      }

      const nextDevices = Array.isArray(data.devices) ? data.devices : []
      devicesCountRef.current = nextDevices.length
      serverPendingTargetRef.current = nextSession?.pendingTransferDeviceId || ''

      const nextDevicesKey = devicesFingerprint(nextDevices)
      if (nextDevicesKey !== devicesKeyRef.current) {
        devicesKeyRef.current = nextDevicesKey
        setDevices(nextDevices)
      }

      const nextSessionKey = sessionFingerprint(nextSession, activeOnAnotherDevice)
      if (nextSessionKey !== sessionKeyRef.current) {
        sessionKeyRef.current = nextSessionKey
        setSession(nextSession)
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
    }

    const poll = async ({ allowLongPoll = false } = {}) => {
      if (!alive || requestBusyRef.current) return
      requestBusyRef.current = true
      pollAbortRef.current?.abort()
      const ctrl = new AbortController()
      pollAbortRef.current = ctrl
      try {
        let data
        if (readyUidRef.current !== uid) {
          const boot = await loadAccountBootstrap(uid)
          data = boot?.playback
        }
        if (!data) {
          const cursor = commandCursorRef.current
          const query = new URLSearchParams({ deviceId })
          if (cursor !== null) query.set('after', String(cursor))
          if (allowLongPoll && document.visibilityState === 'visible' && devicesCountRef.current > 1) {
            query.set('waitMs', '2500')
          }
          data = await request(`/api/me/playback?${query.toString()}`, { signal: ctrl.signal })
        }
        await applyPlaybackData(data)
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

    const startEventStream = (delayMs = 0) => {
      if (!alive) return
      clearTimeout(sseReconnectTimer)
      sseReconnectTimer = setTimeout(async () => {
        if (!alive) return
        sseCtrl?.abort()
        sseCtrl = new AbortController()
        try {
          await connectAuthEventStream('/api/me/playback/events', {
            signal: sseCtrl.signal,
            onOpen: () => {
              sseConnectedRef.current = true
            },
            onEvent: (eventName, payload) => {
              if (!alive) return
              if (eventName === 'history') {
                getHistoryService(uid).applyRemoteEvent(payload)
                return
              }
              if (eventName === 'command') {
                if (payload?.targetDeviceId === deviceId || payload?.kind === 'transfer' || payload?.kind === 'cancelTransfer') {
                  pollNowRef.current?.()
                }
                return
              }
              if (eventName === 'playback') {
                if (payload?.activeDeviceId !== deviceId || pendingHandoffRef.current) {
                  pollNowRef.current?.()
                }
                return
              }
              if (eventName === 'devices' && payload?.deviceId !== deviceId) {
                pollNowRef.current?.()
              }
            }
          })
          // Stream closed naturally after 45s cap — reconnect seamlessly
          sseConnectedRef.current = false
          if (alive) startEventStream(50)
        } catch (err) {
          sseConnectedRef.current = false
          if (alive && err?.name !== 'AbortError') {
            startEventStream(2500)
          }
        }
      }, delayMs)
    }

    pollNowRef.current = () => {
      clearTimeout(pollTimer)
      poll({ allowLongPoll: false })
    }

    const handleVisibilityChange = () => {
      if (!alive) return
      if (document.visibilityState === 'visible') {
        clearTimeout(pollTimer)
        poll({ allowLongPoll: false })
        if (!sseConnectedRef.current) startEventStream(50)
      } else {
        publishState()
        scheduleNextPoll()
      }
    }

    const handlePageHide = () => {
      if (!alive) return
      const token = authModRef.current?.getCachedIdToken?.()
      if (!token) return
      if (!remoteActiveRef.current && !suppressPublishRef.current) {
        const payload = buildLocalPlaybackPayload()
        if (payload) {
          fetch(apiUrl('/api/me/playback'), {
            method: 'PUT',
            keepalive: true,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify(payload)
          }).catch(() => {})
        }
      }
      fetch(apiUrl(`/api/me/playback/devices/${encodeURIComponent(deviceId)}`), {
        method: 'DELETE',
        keepalive: true,
        headers: { Authorization: `Bearer ${token}` }
      }).catch(() => {})
    }

    // Boot immediately with zero artificial idle deferral
    heartbeat()
    poll({ allowLongPoll: false })
    startEventStream(80)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', handlePageHide)
    heartbeatTimer = setInterval(heartbeat, 15_000)

    return () => {
      alive = false
      sseConnectedRef.current = false
      pollNowRef.current = () => {}
      sseCtrl?.abort()
      pollAbortRef.current?.abort()
      clearTimeout(sseReconnectTimer)
      clearTimeout(pollTimer)
      clearInterval(heartbeatTimer)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [buildLocalPlaybackPayload, details, deviceId, publishState, request, showToast, uid])

  // Immediate event-driven publishing on play/pause/track/queue/shuffle/repeat/volume + audio seeked/ratechange
  useEffect(() => {
    if (!ready || !player.currentTrack || remoteActive) return undefined
    const publishTimer = setTimeout(() => { publishState() }, 60)
    return () => clearTimeout(publishTimer)
  }, [
    player.currentTrack,
    player.currentIndex,
    player.queue.length,
    player.isPlaying,
    player.shuffle,
    player.repeat,
    player.volume,
    player.playbackRate,
    publishState,
    ready,
    remoteActive
  ])

  useEffect(() => {
    const audio = player.audioRef?.current
    if (!audio || !ready || remoteActive) return undefined
    const onSeekOrRate = () => { publishState() }
    audio.addEventListener('seeked', onSeekOrRate)
    audio.addEventListener('ratechange', onSeekOrRate)
    const leaseTimer = setInterval(() => {
      if (playerRef.current.currentTrack && !remoteActiveRef.current) publishState()
    }, 12_000)
    return () => {
      clearInterval(leaseTimer)
      audio.removeEventListener('seeked', onSeekOrRate)
      audio.removeEventListener('ratechange', onSeekOrRate)
    }
  }, [player.audioRef, publishState, ready, remoteActive])

  // Stop local audio cleanly once remote device owns active session
  useEffect(() => {
    if (remoteActive) {
      playerRef.current.fadeOutAndPause?.(200)
    }
  }, [remoteActive])

  return {
    deviceId,
    devices,
    session,
    remoteActive,
    activeDevice,
    getRemotePosition,
    subscribeRemotePosition,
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
