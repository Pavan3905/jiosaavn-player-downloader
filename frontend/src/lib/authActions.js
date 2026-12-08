import {
  browserPopupRedirectResolver,
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile
} from 'firebase/auth'
import { auth, googleProvider, isFirebaseConfigured } from './firebase.js'
import { writeAuthHint, writeCachedSessionUser } from './firebaseConfig.js'

const JUST_LOGGED_IN_KEY = 'music:just-logged-in'
let cachedIdToken = ''
let cachedTokenExpiryMs = 0

function decodeTokenExpiry(token) {
  try {
    const parts = String(token || '').split('.')
    if (parts.length < 2) return 0
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload = JSON.parse(atob(b64))
    return Number.isFinite(payload?.exp) ? payload.exp * 1000 - 90_000 : 0
  } catch {
    return Date.now() + 45 * 60 * 1000
  }
}

function cacheToken(token) {
  cachedIdToken = token || ''
  cachedTokenExpiryMs = cachedIdToken ? (decodeTokenExpiry(cachedIdToken) || Date.now() + 45 * 60 * 1000) : 0
  return cachedIdToken
}

const markInteractiveLogin = () => {
  try {
    sessionStorage.setItem(JUST_LOGGED_IN_KEY, String(Date.now()))
  } catch {}
}

export function consumeInteractiveLogin(maxAgeMs = 20000) {
  try {
    const raw = sessionStorage.getItem(JUST_LOGGED_IN_KEY)
    if (!raw) return false
    sessionStorage.removeItem(JUST_LOGGED_IN_KEY)
    const ts = Number(raw)
    return Number.isFinite(ts) && Date.now() - ts <= maxAgeMs
  } catch {
    return false
  }
}

export function getCachedIdToken() {
  return cachedIdToken
}

const toSessionUser = (fbUser) => (fbUser ? {
  uid: fbUser.uid,
  email: fbUser.email || '',
  displayName: fbUser.displayName || '',
  photoURL: fbUser.photoURL || ''
} : null)

export function subscribeAuthState(onUser) {
  if (!isFirebaseConfigured || !auth) {
    onUser(null)
    return () => {}
  }
  return onIdTokenChanged(auth, (nextUser) => {
    if (!nextUser) {
      cacheToken('')
    } else {
      nextUser.getIdToken().then((token) => cacheToken(token)).catch(() => {})
    }
    const sessionUser = toSessionUser(nextUser)
    writeAuthHint(Boolean(sessionUser))
    writeCachedSessionUser(sessionUser)
    onUser(sessionUser)
  })
}

export async function getCurrentIdToken(forceRefresh = false) {
  if (!forceRefresh && cachedIdToken && Date.now() < cachedTokenExpiryMs) {
    return cachedIdToken
  }
  if (!auth) throw new Error('Sign in required')
  await auth.authStateReady?.()
  const activeUser = auth.currentUser
  if (!activeUser) throw new Error('Sign in required')
  const token = await activeUser.getIdToken(forceRefresh)
  return cacheToken(token)
}

export async function signInWithGoogle() {
  if (!auth || !googleProvider) throw new Error('Firebase is not configured yet')
  markInteractiveLogin()
  const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver)
  await cred.user.getIdToken().then(cacheToken).catch(() => {})
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function signInWithEmail(email, password) {
  if (!auth) throw new Error('Firebase is not configured yet')
  markInteractiveLogin()
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password)
  await cred.user.getIdToken().then(cacheToken).catch(() => {})
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function signUpWithEmail(name, email, password) {
  if (!auth) throw new Error('Firebase is not configured yet')
  markInteractiveLogin()
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
  if (name?.trim()) {
    await updateProfile(cred.user, { displayName: name.trim() }).catch(() => {})
  }
  await cred.user.getIdToken().then(cacheToken).catch(() => {})
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function resetPassword(email) {
  if (!auth) throw new Error('Firebase is not configured yet')
  await sendPasswordResetEmail(auth, email.trim())
}

export async function signOutUser() {
  cacheToken('')
  writeAuthHint(false)
  if (!auth) return
  await signOut(auth)
}
