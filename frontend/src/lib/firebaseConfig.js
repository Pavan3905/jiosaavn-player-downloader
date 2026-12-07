export const firebaseConfig = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim()
}

export const isFirebaseConfigured = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId)
export const AUTH_HINT_KEY = 'music:authHint'
export const AUTH_USER_KEY = 'music:authUser'

export function readAuthHint() {
  try {
    return window.localStorage.getItem(AUTH_HINT_KEY) === '1'
  } catch {
    return false
  }
}

export function writeAuthHint(signedIn) {
  try {
    if (signedIn) window.localStorage.setItem(AUTH_HINT_KEY, '1')
    else {
      window.localStorage.removeItem(AUTH_HINT_KEY)
      window.localStorage.removeItem(AUTH_USER_KEY)
    }
  } catch {
    // Ignore storage restrictions
  }
}

export function readCachedSessionUser() {
  try {
    if (!readAuthHint()) return null
    const raw = window.localStorage.getItem(AUTH_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed?.uid ? parsed : null
  } catch {
    return null
  }
}

export function writeCachedSessionUser(user) {
  try {
    if (user?.uid) {
      window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || '',
        photoURL: user.photoURL || ''
      }))
    } else {
      window.localStorage.removeItem(AUTH_USER_KEY)
    }
  } catch {
    // Ignore storage restrictions
  }
}
