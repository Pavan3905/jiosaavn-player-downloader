import React, { useEffect, useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  Music2,
  Sun,
  User
} from 'lucide-react'

function formatFirebaseError(err) {
  const code = err?.code || ''
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return ''
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password.'
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists.'
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters.'
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.'
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.'
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error. Please check your connection.'
  }
  return err?.message?.replace(/^Firebase:\s*/i, '').replace(/\s*\(auth\/[^)]+\)\.?/i, '') || 'Authentication failed'
}

export function AuthView({
  initialMode = 'signin',
  theme,
  onToggleTheme,
  isConfigured,
  onBack,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onResetPassword
}) {
  const [mode, setMode] = useState(initialMode === 'signup' ? 'signup' : 'signin')
  const [forgotMode, setForgotMode] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [resetSent, setResetSent] = useState(false)

  useEffect(() => {
    setMode(initialMode === 'signup' ? 'signup' : 'signin')
    setForgotMode(false)
    setError('')
    setResetSent(false)
  }, [initialMode])

  const switchMode = (nextMode) => {
    setMode(nextMode)
    setForgotMode(false)
    setError('')
    setResetSent(false)
  }

  const handleGoogle = async () => {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await onSignInGoogle()
    } catch (err) {
      const msg = formatFirebaseError(err)
      if (msg) setError(msg)
    } finally {
      setBusy(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    setError('')
    setResetSent(false)
    setBusy(true)
    try {
      if (forgotMode) {
        await onResetPassword(email)
        setResetSent(true)
      } else if (mode === 'signup') {
        await onSignUpEmail(name, email, password)
      } else {
        await onSignInEmail(email, password)
      }
    } catch (err) {
      const msg = formatFirebaseError(err)
      if (msg) setError(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-shell">
      <div className="landing-aura" aria-hidden="true" />

      <header className="auth-topbar">
        <button type="button" className="auth-back-btn" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>Home</span>
        </button>

        <button
          type="button"
          className="theme-btn"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        >
          {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
        </button>
      </header>

      <main className="auth-stage">
        <section className="auth-card" aria-label="Authentication">
          <aside className="auth-showcase">
            <div className="auth-showcase-brand">
              <span className="brand-dot"><Music2 size={16} /></span>
              <span className="brand-text-always">music</span>
            </div>

            <div className="auth-showcase-orb" aria-hidden="true">
              <span className="orb-ring r1" />
              <span className="orb-ring r2" />
              <span className="orb-core"><Music2 size={26} /></span>
            </div>

            <div className="auth-showcase-copy">
              <h2>Your quiet music space.</h2>
              <p>Sign in once to sync liked tracks, custom playlists, and listening sessions cleanly.</p>
              <ul className="auth-perks">
                <li><CheckCircle2 size={14} /> <span>320kbps AAC playback & M4A downloads</span></li>
                <li><CheckCircle2 size={14} /> <span>Synced meditative lyrics mode</span></li>
                <li><CheckCircle2 size={14} /> <span>Personal playlists & favorites in cloud</span></li>
              </ul>
            </div>
          </aside>

          <div className="auth-panel">
            <div className="auth-mobile-brand">
              <span className="brand-dot"><Music2 size={16} /></span>
              <span className="brand-text-always">music</span>
            </div>

            {!isConfigured ? (
              <div className="auth-panel-body">
                <h1>Sign-in setup required</h1>
                <p className="auth-sub">
                  Add your Firebase keys (`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`,
                  `VITE_FIREBASE_PROJECT_ID`, `FIREBASE_PROJECT_ID`) in <code>.env</code> to enable user accounts.
                </p>
              </div>
            ) : forgotMode ? (
              <div className="auth-panel-body">
                <div className="auth-heading">
                  <h1>Reset password</h1>
                  <p className="auth-sub">Enter your account email and we will send a recovery link.</p>
                </div>

                <form className="auth-form" onSubmit={handleSubmit}>
                  <label className="auth-field" htmlFor="auth-reset-email">
                    <span className="auth-label">Email address</span>
                    <div className="auth-input-wrap">
                      <Mail size={16} className="auth-input-ico" />
                      <input
                        id="auth-reset-email"
                        name="email"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        autoComplete="email"
                        autoFocus
                      />
                    </div>
                  </label>

                  {error && <p className="auth-feedback error" role="alert">{error}</p>}
                  {resetSent && (
                    <p className="auth-feedback ok" role="status">
                      Reset link sent. Check your inbox and spam folder.
                    </p>
                  )}

                  <button type="submit" className="auth-submit-btn" disabled={busy}>
                    {busy ? <Loader2 size={16} className="spin" /> : null}
                    <span>Send reset link</span>
                  </button>
                </form>

                <button
                  type="button"
                  className="auth-link-btn"
                  onClick={() => {
                    setForgotMode(false)
                    setError('')
                    setResetSent(false)
                  }}
                >
                  Back to sign in
                </button>
              </div>
            ) : (
              <div className="auth-panel-body">
                <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signin'}
                    className={`auth-tab ${mode === 'signin' ? 'active' : ''}`}
                    onClick={() => switchMode('signin')}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signup'}
                    className={`auth-tab ${mode === 'signup' ? 'active' : ''}`}
                    onClick={() => switchMode('signup')}
                  >
                    Create account
                  </button>
                </div>

                <div className="auth-heading">
                  <h1>{mode === 'signup' ? 'Create your space' : 'Welcome back'}</h1>
                  <p className="auth-sub">
                    {mode === 'signup'
                      ? 'Save your favorite tracks and build personal playlists.'
                      : 'Sign in to access your music player and synced library.'}
                  </p>
                </div>

                <button type="button" className="auth-google-btn" onClick={handleGoogle} disabled={busy}>
                  <svg className="google-mark" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 6.7 2.4 2.4 6.7 2.4 12s4.3 9.6 9.6 9.6c5.5 0 9.2-3.9 9.2-9.4 0-.6-.1-1.1-.2-1.6H12z" />
                    <path fill="#34A853" d="M3.5 7.4l3.2 2.3C7.6 7.9 9.6 6.6 12 6.6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.4 12 2.4 8.3 2.4 5.1 4.5 3.5 7.4z" />
                    <path fill="#FBBC05" d="M12 21.6c2.5 0 4.7-.8 6.3-2.3l-2.9-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.9-1.7-5.7-4.1l-3.2 2.5C4.8 19.4 8.1 21.6 12 21.6z" />
                    <path fill="#4285F4" d="M21.2 12.2c0-.6-.1-1.1-.2-1.6H12v3.9h5.4c-.3 1.3-1 2.4-2 3.1l2.9 2.4c1.7-1.6 2.9-4.1 2.9-7.8z" />
                  </svg>
                  <span>Continue with Google</span>
                </button>

                <div className="auth-divider"><span>or with email</span></div>

                <form className="auth-form" onSubmit={handleSubmit}>
                  {mode === 'signup' && (
                    <label className="auth-field" htmlFor="auth-name">
                      <span className="auth-label">Your name</span>
                      <div className="auth-input-wrap">
                        <User size={16} className="auth-input-ico" />
                        <input
                          id="auth-name"
                          name="name"
                          type="text"
                          placeholder="Alex"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          autoComplete="name"
                        />
                      </div>
                    </label>
                  )}

                  <label className="auth-field" htmlFor="auth-email">
                    <span className="auth-label">Email address</span>
                    <div className="auth-input-wrap">
                      <Mail size={16} className="auth-input-ico" />
                      <input
                        id="auth-email"
                        name="email"
                        type="email"
                        placeholder="you@example.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                        autoComplete="email"
                      />
                    </div>
                  </label>

                  <label className="auth-field" htmlFor="auth-password">
                    <div className="auth-label-row">
                      <span className="auth-label">Password</span>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          className="auth-forgot-btn"
                          onClick={() => {
                            setForgotMode(true)
                            setError('')
                          }}
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="auth-input-wrap">
                      <Lock size={16} className="auth-input-ico" />
                      <input
                        id="auth-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="At least 6 characters"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        required
                        minLength={6}
                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                      />
                      <button
                        type="button"
                        className="auth-eye-btn"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </label>

                  {error && <p className="auth-feedback error" role="alert">{error}</p>}

                  <button type="submit" className="auth-submit-btn" disabled={busy}>
                    {busy ? <Loader2 size={16} className="spin" /> : null}
                    <span>{mode === 'signup' ? 'Create account' : 'Sign in'}</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}
