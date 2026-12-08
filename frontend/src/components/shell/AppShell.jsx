import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { Sidebar } from './Sidebar.jsx'
import { TopBar } from './TopBar.jsx'
import { PlayerBar } from './PlayerBar.jsx'
import { HomePage } from '../../pages/HomePage.jsx'
import { useLibraryContext } from '../../state/LibraryContext.jsx'
import { useLivePlaybackProgress, usePlaybackContext } from '../../state/PlaybackContext.jsx'
import { entryToPlayableTrack, useHistoryContext } from '../../state/HistoryContext.jsx'
import { useRouterContext } from '../../state/RouterContext.jsx'

const loadSearchPage = () => import('../../pages/SearchPage.jsx')
const loadCollectionPage = () => import('../../pages/CollectionPage.jsx')
const loadLibraryPage = () => import('../library/LibraryPage.jsx')
const loadHistoryPage = () => import('../history/HistoryPage.jsx')
const loadFullScreenPlayer = () => import('../FullScreenPlayer.jsx')
const loadDevicePicker = () => import('../DevicePicker.jsx')
const loadPlaylistModal = () => import('../PlaylistModal.jsx')
const loadShortcutsModal = () => import('../now-playing/ShortcutsModal.jsx')

const LazySearchPage = lazy(() => loadSearchPage().then((m) => ({ default: m.SearchPage })))
const LazyCollectionPage = lazy(() => loadCollectionPage().then((m) => ({ default: m.CollectionPage })))
const LazyLibraryPage = lazy(() => loadLibraryPage().then((m) => ({ default: m.LibraryPage })))
const LazyHistoryPage = lazy(() => loadHistoryPage().then((m) => ({ default: m.HistoryPage })))
const LazyFullScreenPlayer = lazy(() => loadFullScreenPlayer().then((m) => ({ default: m.FullScreenPlayer })))
const LazyDevicePicker = lazy(() => loadDevicePicker().then((m) => ({ default: m.DevicePicker })))
const LazyPlaylistModal = lazy(() => loadPlaylistModal().then((m) => ({ default: m.PlaylistModal })))
const LazyShortcutsModal = lazy(() => loadShortcutsModal().then((m) => ({ default: m.ShortcutsModal })))

const SIDEBAR_STORAGE_KEY = 'music:sidebar-collapsed'
const MEDIA_ORIGINS = ['https://c.saavncdn.com', 'https://aac.saavncdn.com']

function readInitialSidebarCollapsed() {
  if (typeof window === 'undefined') return false
  try {
    const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY)
    if (saved === 'true' || saved === 'false') return saved === 'true'
  } catch {}
  return window.innerWidth >= 1024 && window.innerWidth < 1280
}

function PageFallbackSkeleton() {
  return (
    <div className="skeletons">
      {[1, 2].map((row) => (
        <section key={row} className="sk-shelf">
          <div className="sk sk-title" />
          <div className="sk-rail">
            {[1, 2, 3, 4, 5].map((cell) => (
              <div key={cell} className="sk-card">
                <div className="sk sk-box" />
                <div className="sk sk-line" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/** Isolates live progress/remote ticks so only the full-screen overlay updates when open. */
function ConnectedFullScreenPlayer({ onCopyLyrics, onShareTrack, onGoToAlbum, onGoToArtist }) {
  const {
    library,
    openPlaylistPicker,
    downloadingIds,
    downloadedIds,
    handleDownload
  } = useLibraryContext()
  const {
    player,
    playbackSync,
    playbackContext,
    remotePlayback,
    displayTrack,
    displayQueue,
    displayIndex,
    displayPlaying,
    displayShuffle,
    displayRepeat,
    displayVolume,
    isFullScreen,
    fsTab,
    closeFullPlayer,
    selectQueueTrack,
    togglePlayback,
    playPrevious,
    playNext,
    toggleShuffle,
    toggleRepeat,
    seekPlayback,
    changeVolume,
    removePlaybackQueueItem,
    clearPlaybackQueueUpcoming,
    reorderPlaybackQueue,
    playNextInPlaybackQueue
  } = usePlaybackContext()
  const liveProgress = useLivePlaybackProgress(isFullScreen && Boolean(displayTrack))

  return (
    <LazyFullScreenPlayer
      isOpen={isFullScreen}
      onClose={closeFullPlayer}
      onOpenDevices={playbackSync.openDevicePicker}
      audioRef={player.audioRef}
      currentTrack={displayTrack}
      currentTimeOverride={remotePlayback || Number.isFinite(player.restoredPosition) ? liveProgress.currentTime : undefined}
      durationOverride={remotePlayback || Number.isFinite(player.restoredPosition) ? liveProgress.duration : undefined}
      playingFrom={remotePlayback ? `Playing on ${playbackSync.activeDevice?.name || 'another device'}` : playbackContext?.name || ''}
      isPlaying={displayPlaying}
      isBuffering={player.isBuffering}
      shuffle={displayShuffle}
      repeat={displayRepeat}
      volume={displayVolume}
      playbackRate={player.playbackRate}
      initialTab={fsTab}
      queue={displayQueue}
      currentIndex={displayIndex}
      onSelectTrack={selectQueueTrack}
      onTogglePlayPause={togglePlayback}
      onPlayPrev={playPrevious}
      onPlayNext={playNext}
      onToggleShuffle={toggleShuffle}
      onToggleRepeat={toggleRepeat}
      onSeek={seekPlayback}
      onVolumeChange={changeVolume}
      onPlaybackRateChange={player.changePlaybackRate}
      onRemoveFromQueue={removePlaybackQueueItem}
      onClearUpcoming={clearPlaybackQueueUpcoming}
      onReorderQueue={reorderPlaybackQueue}
      onPlayNextInQueue={playNextInPlaybackQueue}
      onDownload={handleDownload}
      onCopyLyrics={onCopyLyrics}
      onShareTrack={onShareTrack}
      onGoToAlbum={onGoToAlbum}
      onGoToArtist={onGoToArtist}
      sleepTimerMode={player.sleepTimerMode}
      sleepRemainingSec={player.sleepRemainingSec}
      onSetSleepTimer={player.setSleepTimer}
      isDownloading={downloadingIds.has(displayTrack?.id)}
      isDownloaded={downloadedIds.has(displayTrack?.id)}
      isLiked={Boolean(displayTrack?.id && library.likedIds.has(displayTrack.id))}
      onToggleLike={library.toggleLike}
      onAddToPlaylist={openPlaylistPicker}
    />
  )
}

export function AppShell({ themePreference = 'system', onSelectTheme }) {
  const {
    library,
    playlistModal,
    openPlaylistPicker,
    closePlaylistPicker,
    showToast
  } = useLibraryContext()
  const {
    player,
    playbackSync,
    displayTrack,
    displayQueue,
    displayIndex,
    displayPlaying,
    displayShuffle,
    displayRepeat,
    displayVolume,
    startQueue,
    togglePlayback,
    playNext,
    playPrevious,
    seekPlayback,
    toggleShuffle,
    toggleRepeat,
    changeVolume,
    addToPlaybackQueue,
    playNextInPlaybackQueue,
    playCollectionQuick,
    isFullScreen,
    playerMounted,
    openFullPlayer,
    preloadNowPlaying
  } = usePlaybackContext()
  const { history, playHistoryEntry } = useHistoryContext()
  const {
    route,
    setRoute,
    searchInput,
    setSearchInput,
    setSearchQuery,
    searchInputRef,
    activeCollection,
    setActiveCollection,
    openCollection,
    goBackFromCollection,
    navigateRoute,
    syncUrl,
    goToArtist,
    goToAlbum,
    activeNavKey,
    backLabel
  } = useRouterContext()

  const [sidebarCollapsed, setSidebarCollapsed] = useState(readInitialSidebarCollapsed)
  const [isScrolled, setIsScrolled] = useState(false)
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false)
  const [globalShortcutsOpen, setGlobalShortcutsOpen] = useState(false)
  const gSequenceRef = useRef(0)

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try { localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next)) } catch {}
      return next
    })
  }, [])

  // Preconnect CDN origins & warm inactive chunks cleanly during browser idle time
  useEffect(() => {
    MEDIA_ORIGINS.forEach((origin) => {
      if (document.head.querySelector(`link[rel="preconnect"][href="${origin}"]`)) return
      const link = document.createElement('link')
      link.rel = 'preconnect'
      link.href = origin
      link.crossOrigin = 'anonymous'
      document.head.appendChild(link)
    })

    const warmChunks = () => {
      loadSearchPage().catch(() => {})
      loadLibraryPage().catch(() => {})
      loadHistoryPage().catch(() => {})
      loadCollectionPage().catch(() => {})
      loadDevicePicker().catch(() => {})
      loadPlaylistModal().catch(() => {})
    }
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(warmChunks, { timeout: 2200 })
      return () => window.cancelIdleCallback(id)
    }
    const timer = setTimeout(warmChunks, 1100)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    const onScroll = () => setIsScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return undefined
    const syncKeyboardState = () => {
      setIsKeyboardOpen(window.innerWidth <= 960 && window.innerHeight - viewport.height > 120)
    }
    viewport.addEventListener('resize', syncKeyboardState)
    window.addEventListener('resize', syncKeyboardState)
    syncKeyboardState()
    return () => {
      viewport.removeEventListener('resize', syncKeyboardState)
      window.removeEventListener('resize', syncKeyboardState)
    }
  }, [])

  useEffect(() => {
    const overlayOpen = isFullScreen || playlistModal.open || globalShortcutsOpen
    document.body.style.overflow = overlayOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [isFullScreen, playlistModal.open, globalShortcutsOpen])

  const handleShareTrack = useCallback(async (track) => {
    if (!track) return
    const name = track.name || track.title || 'Music'
    const url = new URL(window.location.origin)
    url.searchParams.set('q', name)
    url.searchParams.set('type', track.cardType || 'songs')
    try {
      if (navigator.share) {
        await navigator.share({ title: name, url: url.toString() })
        return
      }
      await navigator.clipboard?.writeText(url.toString())
      showToast('Link copied')
    } catch (err) {
      if (err?.name !== 'AbortError') showToast('Could not share link', true)
    }
  }, [showToast])

  const handleCopyLyrics = useCallback(async (lyricsData) => {
    const text = lyricsData?.lines?.map((l) => l.text).filter(Boolean).join('\n') || ''
    if (!text) return
    try {
      await navigator.clipboard?.writeText(text)
      showToast('Lyrics copied')
    } catch {
      showToast('Could not copy lyrics', true)
    }
  }, [showToast])

  // Global keyboard shortcuts (handles both local and remote active devices)
  useEffect(() => {
    const onKey = (e) => {
      if (isFullScreen) return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        navigateRoute('search', { focusSearch: true })
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.closest('button, a, [role="button"], [role="menuitem"], [role="slider"], [role="tab"], [role="radio"]'))
      ) return

      const now = Date.now()
      const lower = e.key.toLowerCase()
      if (lower === 'g') { gSequenceRef.current = now; return }
      if (now - gSequenceRef.current < 900) {
        if (lower === 'h') { e.preventDefault(); gSequenceRef.current = 0; navigateRoute('home'); return }
        if (lower === 'y') { e.preventDefault(); gSequenceRef.current = 0; navigateRoute('history'); return }
      }

      if (e.code === 'Space') {
        e.preventDefault()
        togglePlayback()
      } else if (e.key === '/') {
        e.preventDefault()
        navigateRoute('search', { focusSearch: true })
      } else if (e.key === 'ArrowRight' && e.shiftKey) {
        e.preventDefault()
        playNext()
      } else if (e.key === 'ArrowLeft' && e.shiftKey) {
        e.preventDefault()
        playPrevious()
      } else if (e.key === 'ArrowRight') {
        seekPlayback(player.getEffectivePosition() + 5)
      } else if (e.key === 'ArrowLeft') {
        seekPlayback(Math.max(0, player.getEffectivePosition() - 5))
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        changeVolume(displayVolume + 0.05)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        changeVolume(displayVolume - 0.05)
      } else if (lower === 'm') {
        changeVolume(displayVolume > 0 ? 0 : 0.8)
      } else if (lower === 'f' && displayTrack) {
        openFullPlayer('artwork')
      } else if (lower === 'l' && displayTrack) {
        library.toggleLike(displayTrack)
      } else if (lower === 's') {
        toggleShuffle()
      } else if (lower === 'r') {
        toggleRepeat()
      } else if (e.key === '?') {
        if (window.matchMedia('(max-width: 767px)').matches) return
        e.preventDefault()
        setGlobalShortcutsOpen((v) => !v)
      } else if (e.key === 'Escape') {
        setGlobalShortcutsOpen(false)
        closePlaylistPicker()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    changeVolume, closePlaylistPicker, displayTrack, displayVolume,
    isFullScreen, library, navigateRoute, openFullPlayer, playNext,
    playPrevious, player, seekPlayback, togglePlayback, toggleRepeat, toggleShuffle
  ])

  return (
    <div className={`shell-root ${displayTrack ? 'has-player' : ''} ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''} ${isKeyboardOpen ? 'is-keyboard-open' : ''}`}>
      <a href="#main-content" className="skip-to-content">Skip to content</a>

      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={toggleSidebarCollapsed}
        activeRoute={activeNavKey}
        activeCollectionId={activeCollection?.id || ''}
        likesCount={library.likes.length}
        playlists={library.playlists}
        onNavigateRoute={(nextRoute) => navigateRoute(nextRoute, { focusSearch: nextRoute === 'search' })}
        onOpenLiked={() => openCollection('liked', 'liked')}
        onOpenPlaylist={(id) => openCollection(id, 'custom')}
        onCreatePlaylist={() => openPlaylistPicker(null)}
      />

      <div className="shell-main-pane">
        <TopBar
          isScrolled={isScrolled}
          canGoBack={Boolean(activeCollection)}
          backLabel={backLabel}
          onGoBack={goBackFromCollection}
          searchInputValue={searchInput}
          onSearchChange={(val) => {
            setSearchInput(val)
            if (val.trim() && route !== 'search') {
              setActiveCollection(null)
              setRoute('search')
            }
          }}
          onSearchSubmit={(q) => {
            const clean = (q || searchInput).trim()
            setActiveCollection(null)
            setRoute('search')
            setSearchInput(clean)
            setSearchQuery(clean)
          }}
          onSelectSongSuggestion={(track) => {
            if (track?.id) startQueue([track], 0, { type: 'songs', id: track.id, name: 'Search' })
          }}
          onOpenCollection={openCollection}
          onSearchClear={() => {
            setSearchInput('')
            setSearchQuery('')
            syncUrl({ nextRoute: 'search', q: '', push: false })
          }}
          searchInputRef={searchInputRef}
          user={library.user}
          themePreference={themePreference}
          onSelectTheme={onSelectTheme}
          likesCount={library.likes.length}
          playlistsCount={library.playlists.length}
          historyCount={history.entries.length}
          onOpenShortcuts={() => setGlobalShortcutsOpen(true)}
          onSignOut={library.signOutUser}
        />

        <main id="main-content" className="container">
          <Suspense fallback={<PageFallbackSkeleton />}>
            {activeCollection ? (
              <LazyCollectionPage />
            ) : route === 'home' ? (
              <HomePage />
            ) : route === 'search' ? (
              <LazySearchPage />
            ) : route === 'library' ? (
              <LazyLibraryPage
                likes={library.likes}
                playlists={library.playlists}
                loading={library.libraryLoading}
                onOpenLiked={() => openCollection('liked', 'liked')}
                onPlayLiked={() => {
                  if (library.likes.length) startQueue(library.likes, 0, { type: 'liked', id: 'liked', name: 'Liked Songs' })
                }}
                onOpenPlaylist={(id) => openCollection(id, 'custom')}
                onPlayPlaylist={(pl) => playCollectionQuick(pl.id, 'custom')}
                onCreatePlaylist={() => openPlaylistPicker(null)}
              />
            ) : (
              <LazyHistoryPage
                entries={history.entries}
                isPaused={history.isPaused}
                currentTrackId={displayTrack?.id || ''}
                isPlaying={displayPlaying}
                likedIds={library.likedIds}
                onTogglePaused={history.togglePaused}
                onClearAll={history.clearAllHistory}
                onRemoveEntry={history.removeEntryWithUndo}
                onRemoveMany={history.removeManyEntries}
                onPlayEntry={(entry, filteredList) => playHistoryEntry(entry, filteredList, false)}
                onPlayNext={(entry) => {
                  const playable = entryToPlayableTrack(entry)
                  if (playable) playNextInPlaybackQueue(playable)
                }}
                onAddToQueue={(entry) => {
                  const playable = entryToPlayableTrack(entry)
                  if (playable) addToPlaybackQueue(playable)
                }}
                onAddToPlaylist={(entry) => {
                  const playable = entryToPlayableTrack(entry)
                  if (playable) openPlaylistPicker(playable)
                }}
                onToggleLike={(entry) => {
                  const playable = entryToPlayableTrack(entry)
                  if (playable) library.toggleLike(playable)
                }}
                onGoToArtist={goToArtist}
                onBrowseTrending={() => navigateRoute('home')}
              />
            )}
          </Suspense>
        </main>
      </div>

      {displayTrack && (
        <PlayerBar
          currentTrack={displayTrack}
          isPlaying={displayPlaying}
          isBuffering={player.isBuffering}
          shuffle={displayShuffle}
          repeat={displayRepeat}
          volume={displayVolume}
          queueCount={Math.max(0, displayQueue.length - displayIndex - 1)}
          isLiked={Boolean(displayTrack?.id && library.likedIds.has(displayTrack.id))}
          onTogglePlayPause={togglePlayback}
          onPlayPrev={playPrevious}
          onPlayNext={playNext}
          onToggleShuffle={toggleShuffle}
          onToggleRepeat={toggleRepeat}
          onSeek={seekPlayback}
          onVolumeChange={changeVolume}
          onToggleLike={(track) => library.toggleLike(track)}
          onOpenNowPlaying={() => openFullPlayer('artwork')}
          onOpenLyrics={() => openFullPlayer('lyrics')}
          onOpenQueue={() => openFullPlayer('queue')}
          onOpenDevices={playbackSync.openDevicePicker}
          onGoToArtist={goToArtist}
          onPreloadNowPlaying={preloadNowPlaying}
        />
      )}

      {(playerMounted || isFullScreen) && (
        <Suspense fallback={null}>
          <ConnectedFullScreenPlayer
            onCopyLyrics={handleCopyLyrics}
            onShareTrack={handleShareTrack}
            onGoToAlbum={goToAlbum}
            onGoToArtist={goToArtist}
          />
        </Suspense>
      )}

      {playbackSync.isDevicePickerOpen && (
        <Suspense fallback={null}>
          <LazyDevicePicker
            isOpen={playbackSync.isDevicePickerOpen}
            onClose={playbackSync.closeDevicePicker}
            deviceId={playbackSync.deviceId}
            devices={playbackSync.devices}
            activeDeviceId={playbackSync.session?.activeDeviceId || ''}
            transferringTo={playbackSync.transferringTo}
            hasPlayback={Boolean(playbackSync.session?.currentTrack || player.currentTrack)}
            onTransfer={async (targetDeviceId) => {
              const ok = await playbackSync.transferTo(targetDeviceId)
              if (ok) playbackSync.closeDevicePicker()
            }}
          />
        </Suspense>
      )}

      {globalShortcutsOpen && (
        <Suspense fallback={null}>
          <LazyShortcutsModal isOpen={globalShortcutsOpen} onClose={() => setGlobalShortcutsOpen(false)} />
        </Suspense>
      )}

      {playlistModal.open && (
        <Suspense fallback={null}>
          <LazyPlaylistModal
            isOpen={playlistModal.open}
            onClose={closePlaylistPicker}
            track={playlistModal.track}
            playlists={library.playlists}
            onAddToPlaylist={library.addTrackToPlaylist}
            onCreatePlaylist={library.createPlaylist}
          />
        </Suspense>
      )}
    </div>
  )
}
