import React, { useEffect, useState } from 'react'
import { X, Plus, ListMusic, Loader2 } from 'lucide-react'
import { FALLBACK_COVER, handleImageError } from '../utils/helpers.js'

export function PlaylistModal({
  isOpen,
  onClose,
  track = null,
  playlists = [],
  onCreatePlaylist,
  onAddTrackToPlaylist
}) {
  const [name, setName] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setName('')
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!name.trim() || creating) return
    setCreating(true)
    try {
      const created = await onCreatePlaylist(name.trim(), track)
      if (!created) return
      setName('')
      onClose()
    } finally {
      setCreating(false)
    }
  }

  const handleSelectPlaylist = async (plId) => {
    if (!track || busyId) return
    setBusyId(plId)
    try {
      const updated = await onAddTrackToPlaylist(plId, track)
      if (!updated) return
      onClose()
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div
        className="sheet-modal"
        role="dialog"
        aria-modal="true"
        aria-label={track ? 'Add to playlist' : 'New playlist'}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>{track ? 'Add to playlist' : 'New playlist'}</h2>
          <button type="button" className="drawer-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {track && (
            <div className="sheet-track-preview">
              <img src={track.image || FALLBACK_COVER} alt="" onError={handleImageError} />
              <div>
                <strong>{track.name}</strong>
                <span>{track.artist}</span>
              </div>
            </div>
          )}

          <form className="sheet-inline-create" onSubmit={handleCreate}>
            <input
              type="text"
              className="sheet-input"
              placeholder="New playlist name..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              autoFocus={!track || playlists.length === 0}
            />
            <button type="submit" className="btn-sheet-icon" disabled={!name.trim() || creating} aria-label="Create playlist">
              {creating ? <Loader2 size={16} className="spin" /> : <Plus size={17} />}
            </button>
          </form>

          {track && (
            <div className="sheet-playlist-list">
              {playlists.length === 0 ? (
                <p className="sheet-note">No playlists yet — create one above.</p>
              ) : (
                playlists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    className="sheet-playlist-row"
                    onClick={() => handleSelectPlaylist(pl.id)}
                    disabled={Boolean(busyId)}
                  >
                    <div className="sheet-pl-thumb">
                      {pl.cover ? (
                        <img src={pl.cover} alt="" onError={handleImageError} />
                      ) : (
                        <ListMusic size={16} />
                      )}
                    </div>
                    <div className="sheet-pl-info">
                      <strong>{pl.name}</strong>
                      <span>{pl.trackCount || 0} tracks</span>
                    </div>
                    {busyId === pl.id && <Loader2 size={15} className="spin" />}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
