import React, { createContext, useCallback, useContext, useRef, useState } from 'react'
import { useAuthLibrary } from '../hooks/useAuthLibrary.js'

const LibraryContext = createContext(null)

/** Provides user likes, custom playlists, playlist modal trigger, and tagged track download state. */
export function LibraryProvider({ user, showToast, onRequireAuth, children }) {
  const library = useAuthLibrary({ user, showToast, onRequireAuth })
  const [playlistModal, setPlaylistModal] = useState({ open: false, track: null })
  const [downloadingIds, setDownloadingIds] = useState(() => new Set())
  const [downloadedIds, setDownloadedIds] = useState(() => new Set())
  const [isDownloadingAll, setIsDownloadingAll] = useState(false)
  const batchAbortRef = useRef(null)

  const openPlaylistPicker = useCallback((track = null) => {
    if (!library.ensureSignedIn()) return
    setPlaylistModal({ open: true, track })
  }, [library])

  const closePlaylistPicker = useCallback(() => {
    setPlaylistModal({ open: false, track: null })
  }, [])

  const handleDownload = useCallback(async (track) => {
    if (!track?.id || downloadingIds.has(track.id)) return
    setDownloadingIds((p) => new Set(p).add(track.id))
    showToast(`Downloading “${track.name}”...`)
    try {
      const { downloadTrackWithMetadata } = await import('../utils/audioTagger.js')
      const result = await downloadTrackWithMetadata(
        track,
        'embed',
        (stage) => showToast(`${track.name}: ${stage}`),
        '320kbps'
      )
      setDownloadedIds((p) => new Set(p).add(track.id))
      showToast(
        result.metadataEmbedded ? `Saved “${track.name}”` : `Saved “${track.name}” without metadata`,
        !result.metadataEmbedded
      )
    } catch (err) {
      showToast(err.message || 'Download failed', true)
    } finally {
      setDownloadingIds((p) => {
        const next = new Set(p)
        next.delete(track.id)
        return next
      })
    }
  }, [downloadingIds, showToast])

  const cancelBatchDownload = useCallback(() => {
    batchAbortRef.current?.abort()
  }, [])

  const handleDownloadAll = useCallback(async (tracks = []) => {
    if (!tracks.length || isDownloadingAll) return
    batchAbortRef.current?.abort()
    const ctrl = new AbortController()
    batchAbortRef.current = ctrl
    setIsDownloadingAll(true)
    let ok = 0
    let done = 0
    let idx = 0
    try {
      const { downloadTrackWithMetadata } = await import('../utils/audioTagger.js')
      const worker = async () => {
        while (idx < tracks.length && !ctrl.signal.aborted) {
          const track = tracks[idx++]
          setDownloadingIds((p) => new Set(p).add(track.id))
          try {
            await downloadTrackWithMetadata(track, 'embed', () => {}, '320kbps', ctrl.signal)
            if (!ctrl.signal.aborted) {
              setDownloadedIds((p) => new Set(p).add(track.id))
              ok++
            }
          } catch (err) {
            if (err?.name === 'AbortError') break
          } finally {
            if (!ctrl.signal.aborted) {
              done++
              showToast(`Saved ${done}/${tracks.length} tracks`)
            }
            setDownloadingIds((p) => {
              const next = new Set(p)
              next.delete(track.id)
              return next
            })
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(2, tracks.length) }, worker))
      if (!ctrl.signal.aborted) showToast(`Finished ${ok}/${tracks.length} tracks`)
    } finally {
      if (batchAbortRef.current === ctrl) {
        batchAbortRef.current = null
        setIsDownloadingAll(false)
      }
    }
  }, [isDownloadingAll, showToast])

  const value = {
    library,
    playlistModal,
    openPlaylistPicker,
    closePlaylistPicker,
    downloadingIds,
    downloadedIds,
    isDownloadingAll,
    handleDownload,
    handleDownloadAll,
    cancelBatchDownload,
    showToast
  }

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

export function useLibraryContext() {
  const ctx = useContext(LibraryContext)
  if (!ctx) throw new Error('useLibraryContext must be used inside LibraryProvider')
  return ctx
}
