import React, { useEffect, useState } from 'react'
import { X, LogOut, Loader2, Heart, ListMusic } from 'lucide-react'

export function AccountModal({
  isOpen,
  onClose,
  isConfigured,
  user,
  likesCount,
  playlistsCount,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onSignOut
}) {
  const [mode, setMode] = useState('signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!isOpen) return
    setError('')
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      if (mode === 'signup') await onSignUpEmail(name, email, password)
      else await onSignInEmail(email, password)
      onClose()
    } catch (err) {
      setError(err?.message?.replace(/^Firebase:\s*/i, '') || 'Authentication failed')
    } finally {
      setBusy(false)
    }
  }

  const handleGoogle = async () => {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await onSignInGoogle()
      onClose()
    } catch (err) {
      setError(err?.message?.replace(/^Firebase:\s*/i, '') || 'Google sign-in failed')
    } finally {
      setBusy(false)
    }
  }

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
          <h2>{user ? 'Account' : mode === 'signup' ? 'Create account' : 'Sign in'}</h2>
          <button type="button" className="drawer-close-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {!isConfigured ? (
          <div className="sheet-body">
            <p className="sheet-note">
              Firebase client keys are not set yet. Add <code>VITE_FIREBASE_API_KEY</code>,{' '}
              <code>VITE_FIREBASE_AUTH_DOMAIN</code>, and <code>VITE_FIREBASE_PROJECT_ID</code> (plus backend{' '}
              <code>MONGODB_URI</code> and <code>FIREBASE_PROJECT_ID</code>) in <code>.env</code> to enable accounts and
              cloud playlists.
            </p>
          </div>
        ) : user ? (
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
        ) : (
          <div className="sheet-body">
            <p className="sheet-note">Save liked songs and custom playlists synced with your account.</p>

            <button type="button" className="btn-sheet-primary" onClick={handleGoogle} disabled={busy}>
              {busy ? <Loader2 size={15} className="spin" /> : null}
              <span>Continue with Google</span>
            </button>

            <div className="sheet-divider"><span>or</span></div>

            <form className="sheet-form" onSubmit={submit}>
              {mode === 'signup' && (
                <input
                  type="text"
                  className="sheet-input"
                  placeholder="Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                />
              )}
              <input
                type="email"
                className="sheet-input"
                placeholder="Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
              <input
                type="password"
                className="sheet-input"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              />

              {error && <p className="sheet-error">{error}</p>}

              <button type="submit" className="btn-sheet-secondary" disabled={busy}>
                {busy ? <Loader2 size={15} className="spin" /> : null}
                <span>{mode === 'signup' ? 'Create account' : 'Sign in with email'}</span>
              </button>
            </form>

            <button
              type="button"
              className="sheet-switch"
              onClick={() => {
                setMode((m) => (m === 'signin' ? 'signup' : 'signin'))
                setError('')
              }}
            >
              {mode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
