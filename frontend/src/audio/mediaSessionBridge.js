/** Updates OS lock screen / media notification playback state. */
export function syncMediaSessionPlaybackState(isPlaying) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return
  navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused'
}

/** Updates OS MediaMetadata artwork and tags for the active track. */
export function syncMediaSessionMetadata(currentTrack) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !currentTrack) return
  if (typeof MediaMetadata === 'undefined') return
  const thumb = currentTrack.image || currentTrack.coverImage
  const cover = currentTrack.coverImage || currentTrack.image
  const artwork = [
    thumb && { src: thumb, sizes: '150x150', type: 'image/jpeg' },
    cover && { src: cover, sizes: '500x500', type: 'image/jpeg' }
  ].filter(Boolean)
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: currentTrack.name || 'Untitled',
      artist: currentTrack.artist || 'Various Artists',
      album: currentTrack.album?.name || 'Single',
      artwork
    })
  } catch {}
}

/** Reports current duration and position to the OS MediaSession widget. */
export function syncMediaSessionPosition(audio) {
  if (
    typeof navigator === 'undefined' ||
    !('mediaSession' in navigator) ||
    typeof navigator.mediaSession.setPositionState !== 'function'
  ) {
    return
  }
  const duration = audio?.duration
  const position = audio?.currentTime
  if (
    Number.isFinite(duration) &&
    duration > 0 &&
    Number.isFinite(position) &&
    position >= 0 &&
    position <= duration
  ) {
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: audio.playbackRate || 1,
        position
      })
    } catch {}
  }
}

/** Binds hardware / lock-screen transport handlers using `actionsRef` so bindings stay fresh. */
export function bindMediaSessionHandlers(audio, actionsRef) {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator) || !audio) return
  const handlers = {
    play: () => {
      if (audio.paused) actionsRef.current.togglePlayPause()
    },
    pause: () => {
      if (!audio.paused) actionsRef.current.togglePlayPause()
    },
    previoustrack: () => actionsRef.current.playPrev(),
    nexttrack: () => actionsRef.current.playNext(),
    seekbackward: (details) => actionsRef.current.seek(audio.currentTime - (details.seekOffset || 10)),
    seekforward: (details) => actionsRef.current.seek(audio.currentTime + (details.seekOffset || 10)),
    seekto: (details) => {
      if (details.seekTime !== undefined) actionsRef.current.seek(details.seekTime)
    }
  }

  Object.entries(handlers).forEach(([action, handler]) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler)
    } catch {
      // Unsupported actions should not prevent remaining OS controls from registering.
    }
  })
}
