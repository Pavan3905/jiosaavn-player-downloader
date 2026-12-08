import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { CollectionHero } from '../components/CollectionHero.jsx'
import { TrackRow } from '../components/TrackRow.jsx'
import { useRouterContext } from '../state/RouterContext.jsx'
import { useLibraryContext } from '../state/LibraryContext.jsx'
import { usePlaybackContext } from '../state/PlaybackContext.jsx'
import { useVirtualList } from '../hooks/useVirtualList.js'
import '../styles/collection.css'

export function CollectionPage() {
  const {
    activeCollection,
    setActiveCollection,
    collectionTracks,
    setCollectionTracks,
    collectionLoading,
    setRoute,
    openCollection,
    navigateRoute,
    syncUrl
  } = useRouterContext()
  const {
    library,
    openPlaylistPicker,
    downloadingIds,
    downloadedIds,
    isDownloadingAll,
    handleDownload,
    handleDownloadAll,
    cancelBatchDownload
  } = useLibraryContext()
  const {
    displayTrack,
    displayPlaying,
    displayShuffle,
    player,
    startQueue,
    togglePlayback,
    toggleShuffle,
    addToPlaybackQueue,
    playNextInPlaybackQueue
  } = usePlaybackContext()

  const [filter, setFilter] = useState('')
  const listRef = useRef(null)

  useEffect(() => {
    setFilter('')
    cancelBatchDownload()
  }, [activeCollection?.id, cancelBatchDownload])

  const filteredEntries = useMemo(() => {
    const entries = collectionTracks.map((track, idx) => ({ track, idx }))
    if (!filter.trim()) return entries
    const q = filter.trim().toLowerCase()
    return entries.filter(({ track }) =>
      (track.name || '').toLowerCase().includes(q) || (track.artist || '').toLowerCase().includes(q)
    )
  }, [collectionTracks, filter])

  const trackWindow = useVirtualList({
    items: filteredEntries,
    itemHeight: 60,
    threshold: 60,
    mode: 'window',
    containerRef: listRef
  })

  if (!activeCollection) return null

  const handleRename = async (playlistId, name) => {
    const updated = await library.renamePlaylist(playlistId, name)
    if (updated) {
      setActiveCollection((prev) => (prev && prev.id === playlistId ? { ...prev, name: updated.name } : prev))
    }
    return Boolean(updated)
  }

  const handleDelete = async (playlistId) => {
    const ok = await library.deletePlaylist(playlistId)
    if (!ok) return
    setActiveCollection(null)
    setCollectionTracks([])
    setRoute('library')
    syncUrl({ nextRoute: 'library', push: false })
  }

  const handleRemoveTrack = async (track) => {
    if (!activeCollection.isCustom || !track?.id) return
    const updated = await library.removeTrackFromPlaylist(activeCollection.id, track.id)
    if (updated) setCollectionTracks((prev) => prev.filter((t) => t.id !== track.id))
  }

  return (
    <section className="collection-page" aria-label={activeCollection.name}>
      <CollectionHero
        collection={activeCollection}
        onPlayAll={() => {
          if (!collectionTracks.length) return
          startQueue(collectionTracks, 0, { type: activeCollection.type, id: activeCollection.id, name: activeCollection.name || '' })
        }}
        onShuffleAll={() => {
          if (!collectionTracks.length) return
          if (!displayShuffle) toggleShuffle()
          startQueue(
            collectionTracks,
            Math.floor(Math.random() * collectionTracks.length),
            { type: activeCollection.type, id: activeCollection.id, name: activeCollection.name || '' }
          )
        }}
        onDownloadAll={() => handleDownloadAll(collectionTracks)}
        onCancelDownloadAll={cancelBatchDownload}
        isDownloadingAll={isDownloadingAll}
        onRenameCollection={handleRename}
        onDeleteCollection={handleDelete}
      />

      {collectionLoading && collectionTracks.length === 0 && (
        <div className="skeletons">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="sk-line" style={{ width: `${70 - n * 6}%`, height: 48, borderRadius: 12 }} />
          ))}
        </div>
      )}

      {collectionTracks.length > 0 && (
        <div className="track-table-bar">
          <div className="track-table-cols" aria-hidden="true">
            <span>#</span>
            <span>Title</span>
            <span>Time</span>
          </div>
          <div className="collection-filter">
            <Search size={13} />
            <input
              type="search"
              placeholder="Filter tracks"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label="Filter tracks"
            />
            {filter && (
              <button type="button" className="icon-btn-sm" onClick={() => setFilter('')} aria-label="Clear filter">
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {filteredEntries.length > 0 && (
        <div ref={listRef} className="track-list">
          {trackWindow.offsetTop > 0 && <div style={{ height: trackWindow.offsetTop }} aria-hidden="true" />}
          {trackWindow.visibleItems.map(({ track, idx }) => (
            <TrackRow
              key={`${track.id}-${idx}`}
              track={track}
              index={idx}
              hideAlbum
              isCurrent={displayTrack?.id === track.id}
              isPlaying={displayPlaying}
              isBuffering={player.isBuffering}
              onPlay={(t, realIdx) => {
                if (displayTrack?.id === t.id) togglePlayback()
                else startQueue(collectionTracks, realIdx, { type: activeCollection.type, id: activeCollection.id, name: activeCollection.name || '' })
              }}
              onAddToQueue={addToPlaybackQueue}
              onPlayNextInQueue={playNextInPlaybackQueue}
              onDownload={handleDownload}
              onAlbumClick={(id) => openCollection(id, 'albums')}
              isDownloading={downloadingIds.has(track.id)}
              isDownloaded={downloadedIds.has(track.id)}
              isLiked={library.likedIds.has(track.id)}
              onToggleLike={library.toggleLike}
              onAddToPlaylist={openPlaylistPicker}
              onRemoveFromPlaylist={activeCollection.isCustom ? handleRemoveTrack : undefined}
            />
          ))}
          {trackWindow.virtualized && (
            <div style={{ height: Math.max(0, trackWindow.totalHeight - trackWindow.endIndex * 60) }} aria-hidden="true" />
          )}
        </div>
      )}

      {!collectionLoading && collectionTracks.length === 0 && (
        <div className="empty-state">
          <h3>{activeCollection.type === 'liked' ? 'No liked songs yet' : 'This playlist is empty'}</h3>
          <p>
            {activeCollection.type === 'liked'
              ? 'Tap the heart on any song to save it here.'
              : 'Search for tracks and add them to this playlist.'}
          </p>
          <button type="button" className="empty-action-btn" onClick={() => navigateRoute('search', { focusSearch: true })}>
            <Search size={14} />
            <span>Search music</span>
          </button>
        </div>
      )}
    </section>
  )
}
