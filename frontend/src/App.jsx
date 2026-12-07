import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Music2 } from 'lucide-react'
import { Toast } from './components/Toast.jsx'
import { isFirebaseConfigured, readAuthHint, readCachedSessionUser } from './lib/firebaseConfig.js'

const loadLandingPage = () => import('./components/LandingPage.jsx')
if (!readAuthHint()) loadLandingPage()
const LazyLandingPage = lazy(() => loadLandingPage().then((m) => ({ default: m.LandingPage })))
const loadAuthView = () => import('./components/AuthView.jsx')
const loadAuthActions = () => import('./lib/authActions.js')
const LazyAuthView = lazy(() => loadAuthView().then((m) => ({ default: m.AuthView })))
const LazyWorkspaceShell = lazy(() => import('./components/WorkspaceShell.jsx'))

function BootSplash() {
  return (
    <div className="auth-boot" aria-busy="true" aria-label="Loading">
      <div className="auth-boot-orb">
        <Music2 size={24} />
      </div>
    </div>
  )
}

export default function App() {
  const [themePreference, setThemePreference] = useState(() => {
    try {
      const saved = localStorage.getItem('music:theme')
      return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system'
    } catch {
      return 'system'
    }
  })

  const [systemTheme, setSystemTheme] = useState(() => (
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  ))

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e) => setSystemTheme(e.matches ? 'dark' : 'light')
    mql.addEventListener?.('change', onChange)
    return () => mql.removeEventListener?.('change', onChange)
  }, [])

  const theme = themePreference === 'system' ? systemTheme : themePreference

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0b0b0e' : '#fafafb')
  }, [theme])

  const selectTheme = useCallback((mode) => {
    const next = mode === 'light' || mode === 'dark' || mode === 'system' ? mode : 'system'
    setThemePreference(next)
    try {
      localStorage.setItem('music:theme', next)
    } catch {}
  }, [])

  const [toast, setToast] = useState({ message: '', isError: false, isVisible: false, actionLabel: '', onAction: null })
  const toastTimerRef = useRef(null)
  const dismissToast = useCallback(() => {
    clearTimeout(toastTimerRef.current)
    setToast((p) => ({ ...p, isVisible: false }))
  }, [])

  const showToast = useCallback((message, isErrorOrOpts = false, extraOpts = {}) => {
    clearTimeout(toastTimerRef.current)
    const opts = typeof isErrorOrOpts === 'object' && isErrorOrOpts !== null
      ? isErrorOrOpts
      : { isError: Boolean(isErrorOrOpts), ...extraOpts }
    const duration = opts.actionLabel ? 4500 : 3000
    setToast({
      message,
      isError: Boolean(opts.isError),
      isVisible: true,
      actionLabel: opts.actionLabel || '',
      onAction: opts.onAction
        ? () => {
            opts.onAction()
            dismissToast()
          }
        : null
    })
    toastTimerRef.current = setTimeout(() => setToast((p) => ({ ...p, isVisible: false })), duration)
  }, [dismissToast])

  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  const [authScreen, setAuthScreen] = useState(null)
  const [shouldCheckSession] = useState(() => isFirebaseConfigured && readAuthHint())
  const [session, setSession] = useState(() => {
    const cachedUser = isFirebaseConfigured ? readCachedSessionUser() : null
    return {
      ready: !shouldCheckSession || Boolean(cachedUser),
      user: cachedUser
    }
  })

  // Load Firebase Auth only when user already has a session hint or enters the auth flow.
  const needsAuthListener = isFirebaseConfigured && (shouldCheckSession || Boolean(authScreen) || Boolean(session.user))

  useEffect(() => {
    if (!needsAuthListener) return undefined
    let active = true
    let unsub = () => {}
    let cancelDefer = null

    const startListener = () => {
      loadAuthActions().then(({ subscribeAuthState }) => {
        if (!active) return
        unsub = subscribeAuthState((nextUser) => {
          if (!active) return
          setSession({ ready: true, user: nextUser })
          if (nextUser) setAuthScreen(null)
        })
      }).catch(() => {
        if (active) setSession({ ready: true, user: null })
      })
    }

    if (session.user && !authScreen && typeof window !== 'undefined') {
      if (typeof window.requestIdleCallback === 'function') {
        const idleId = window.requestIdleCallback(startListener, { timeout: 900 })
        cancelDefer = () => window.cancelIdleCallback(idleId)
      } else {
        const timer = window.setTimeout(startListener, 0)
        cancelDefer = () => window.clearTimeout(timer)
      }
    } else {
      startListener()
    }

    return () => {
      active = false
      cancelDefer?.()
      unsub()
    }
  }, [needsAuthListener, Boolean(authScreen)])

  const preloadAuth = useCallback(() => {
    loadAuthView()
    if (isFirebaseConfigured) loadAuthActions()
  }, [])

  const handleSignInGoogle = useCallback(async () => {
    const { signInWithGoogle } = await loadAuthActions()
    const signedIn = await signInWithGoogle()
    showToast(`Signed in as ${signedIn.displayName || signedIn.email}`)
    return signedIn
  }, [showToast])

  const handleSignInEmail = useCallback(async (email, password) => {
    const { signInWithEmail } = await loadAuthActions()
    const signedIn = await signInWithEmail(email, password)
    showToast(`Signed in as ${signedIn.displayName || signedIn.email}`)
    return signedIn
  }, [showToast])

  const handleSignUpEmail = useCallback(async (name, email, password) => {
    const { signUpWithEmail } = await loadAuthActions()
    const signedIn = await signUpWithEmail(name, email, password)
    showToast(`Welcome, ${name?.trim() || signedIn.email}`)
    return signedIn
  }, [showToast])

  const handleResetPassword = useCallback(async (email) => {
    const { resetPassword } = await loadAuthActions()
    await resetPassword(email)
    showToast('Password reset link sent to your email')
  }, [showToast])

  const toggleTheme = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    selectTheme(next)
  }, [theme, selectTheme])

  if (!session.ready) {
    return (
      <>
        <BootSplash />
        <Toast
          message={toast.message}
          isError={toast.isError}
          isVisible={toast.isVisible}
          actionLabel={toast.actionLabel}
          onAction={toast.onAction}
        />
      </>
    )
  }

  if (!session.user) {
    return (
      <>
        {authScreen ? (
          <Suspense fallback={<BootSplash />}>
            <LazyAuthView
              initialMode={authScreen}
              isConfigured={isFirebaseConfigured}
              onBack={() => setAuthScreen(null)}
              onSignInGoogle={handleSignInGoogle}
              onSignInEmail={handleSignInEmail}
              onSignUpEmail={handleSignUpEmail}
              onResetPassword={handleResetPassword}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<BootSplash />}>
            <LazyLandingPage
              theme={theme}
              themePreference={themePreference}
              onSelectTheme={selectTheme}
              onToggleTheme={toggleTheme}
              onOpenAuth={(mode) => setAuthScreen(mode)}
              onPreloadAuth={preloadAuth}
            />
          </Suspense>
        )}
        <Toast
          message={toast.message}
          isError={toast.isError}
          isVisible={toast.isVisible}
          actionLabel={toast.actionLabel}
          onAction={toast.onAction}
        />
      </>
    )
  }

  return (
    <>
      <Suspense fallback={<BootSplash />}>
        <LazyWorkspaceShell
          user={session.user}
          theme={theme}
          themePreference={themePreference}
          onSelectTheme={selectTheme}
          onToggleTheme={toggleTheme}
          showToast={showToast}
          onRequireAuth={() => setAuthScreen('signin')}
        />
      </Suspense>
      <Toast
        message={toast.message}
        isError={toast.isError}
        isVisible={toast.isVisible}
        actionLabel={toast.actionLabel}
        onAction={toast.onAction}
      />
    </>
  )
}
