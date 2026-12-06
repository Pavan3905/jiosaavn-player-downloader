import React, { useEffect, useRef, useState } from 'react'
import { Keyboard, LogOut, Monitor, Moon, Sun, User } from 'lucide-react'

const THEME_MODES = [
  { id: 'light', label: 'Light', Icon: Sun },
  { id: 'dark', label: 'Dark', Icon: Moon },
  { id: 'system', label: 'System', Icon: Monitor }
]

export function ProfileMenu({
  user = null,
  themePreference = 'system',
  onSelectTheme,
  likesCount = 0,
  playlistsCount = 0,
  historyCount = 0,
  onOpenShortcuts,
  onSignOut
}) {
  const [open, setOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    setAvatarFailed(false)
  }, [user?.photoURL])

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true
      requestAnimationFrame(() => {
        menuRef.current?.querySelector('button')?.focus()
      })
    } else if (!open && wasOpenRef.current) {
      wasOpenRef.current = false
      triggerRef.current?.focus?.()
    }
  }, [open])

  useEffect(() => {
    if (!open) return undefined
    const onOutside = (e) => {
      if (menuRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onEsc = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onOutside)
    window.addEventListener('keydown', onEsc, true)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      window.removeEventListener('keydown', onEsc, true)
    }
  }, [open])

  const displayName = user?.displayName?.trim() || user?.email?.split('@')[0] || 'Listener'
  const initial = displayName.charAt(0).toUpperCase()

  return (
    <div className="profile-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="avatar-trigger-btn"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Profile menu for ${displayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={displayName}
      >
        {user?.photoURL && !avatarFailed ? (
          <img
            src={user.photoURL}
            alt={displayName}
            className="avatar-trigger-img"
            referrerPolicy="no-referrer"
            onError={() => setAvatarFailed(true)}
          />
        ) : user ? (
          <span className="avatar-trigger-initial">{initial}</span>
        ) : (
          <User size={18} />
        )}
      </button>

      {open && (
        <div
          ref={menuRef}
          className="profile-popover"
          role="dialog"
          aria-modal="false"
          aria-label="Account and settings"
        >
          <div className="profile-pop-head">
            {user?.photoURL && !avatarFailed ? (
              <img
                src={user.photoURL}
                alt=""
                className="profile-pop-avatar"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
              />
            ) : (
              <span className="profile-pop-avatar is-initial">{initial}</span>
            )}
            <div className="profile-pop-identity">
              <strong>{displayName}</strong>
              {user?.email && <span>{user.email}</span>}
            </div>
          </div>

          <div className="profile-pop-stats">
            <span>{likesCount} liked</span>
            <span aria-hidden="true">·</span>
            <span>{playlistsCount} playlists</span>
            <span aria-hidden="true">·</span>
            <span>{historyCount} plays</span>
          </div>

          <div className="profile-pop-section">
            <span className="profile-pop-label">Theme</span>
            <div className="profile-theme-switch" role="radiogroup" aria-label="Theme">
              {THEME_MODES.map(({ id, label, Icon }) => {
                const selected = themePreference === id
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={label}
                    title={label}
                    className={`profile-theme-btn ${selected ? 'is-active' : ''}`}
                    onClick={() => onSelectTheme?.(id)}
                  >
                    <Icon size={13} />
                  </button>
                )
              })}
            </div>
          </div>

          <div className="profile-pop-actions">
            {onOpenShortcuts && (
              <button
                type="button"
                className="profile-menu-item profile-menu-item-shortcuts"
                onClick={() => {
                  setOpen(false)
                  onOpenShortcuts()
                }}
              >
                <Keyboard size={15} />
                <span>Keyboard shortcuts</span>
                <kbd className="profile-kbd">?</kbd>
              </button>
            )}

            {user && onSignOut && (
              <button
                type="button"
                className="profile-menu-item is-danger"
                onClick={async () => {
                  setOpen(false)
                  await onSignOut()
                }}
              >
                <LogOut size={15} />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
