import React, { useEffect } from 'react'
import { X, LogOut, Heart, ListMusic } from 'lucide-react'

export function AccountModal({
  isOpen,
  onClose,
  user,
  likesCount,
  playlistsCount,
  onSignOut
}) {
  useEffect(() => {
    if (!isOpen) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen || !user) return null

  return (
    <div className="modal-overlay" onClick={onClose} role="presentation">
      <div
        className="sheet-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Account"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>Account</h2>
          <button type="button" className="drawer-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          <div className="account-profile">
            {user.photoURL ? (
              <img src={user.photoURL} alt="" className="account-avatar" />
            ) : (
              <div className="account-avatar fallback">
                {(user.displayName || user.email || 'U')[0].toUpperCase()}
              </div>
            )}
            <div className="account-info">
              <strong>{user.displayName || 'Listener'}</strong>
              <span>{user.email}</span>
            </div>
          </div>

          <div className="account-stats">
            <div className="account-stat">
              <Heart size={15} />
              <span>{likesCount} liked</span>
            </div>
            <div className="account-stat">
              <ListMusic size={15} />
              <span>{playlistsCount} playlists</span>
            </div>
          </div>

          <button
            type="button"
            className="btn-sheet-secondary"
            onClick={async () => {
              await onSignOut()
              onClose()
            }}
          >
            <LogOut size={15} />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  )
}
