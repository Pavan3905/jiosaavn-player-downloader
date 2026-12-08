import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Music2 } from 'lucide-react'
import { Toast } from './components/Toast.jsx'
import { isFirebaseConfigured, readAuthHint, readCachedSessionUser } from './lib/firebaseConfig.js'
import { prefetchHomeFeed } from './lib/queryCache.js'
import { loadAccountBootstrap } from './lib/bootstrapCache.js'

const loadLandingPage = () => import('./components/LandingPage.jsx')
const loadAuthView = () => import('./components/AuthView.jsx')
const loadAuthActions = () => import('./lib/authActions.js')
const loadAuthenticatedWorkspace = async () => {
  const [{ AppProviders }, { AppShell }] = await Promise.all([
    import('./state/AppProviders.jsx'),
    import('./components/shell/AppShell.jsx')
  ])
  return {
    default: function AuthenticatedWorkspace({ user, showToast, onRequireAuth, themePreference, onSelectTheme }) {
      return (
        <AppProviders user={user} showToast={showToast} onRequireAuth={onRequireAuth}>
          <AppShell themePreference={themePreference} onSelectTheme={onSelectTheme} />
        </AppProviders>
      )
    }
  }
}

// Kick off chunk, home feed, and account bootstrap fetches in parallel on boot before components mount
if (readAuthHint()) {
  const cached = isFirebaseConfigured ? readCachedSessionUser() : null
  loadAuthenticatedWorkspace()
  prefetchHomeFeed()
  if (cached?.uid) {
    loadAccountBootstrap(cached.uid).catch(() => {})
  }
} else {
  loadLandingPage()
}

const LazyLandingPage = lazy(() => loadLandingPage().then((m) => ({ default: m.LandingPage })))
const LazyAuthView = lazy(() => loadAuthView().then((m) => ({ default: m.AuthView })))
const LazyAuthenticatedWorkspace = lazy(loadAuthenticatedWorkspace)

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
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d0e11' : '#f7f7f5')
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

    // Initialize Firebase Auth immediately so ID tokens & UID resolution never stall behind idle timeouts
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

    return () => {
      active = false
      unsub()
    }
  }, [needsAuthListener])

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
        <LazyAuthenticatedWorkspace
          user={session.user}
          themePreference={themePreference}
          onSelectTheme={selectTheme}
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
