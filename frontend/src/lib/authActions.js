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
      cachedIdToken = ''
    } else {
      nextUser.getIdToken().then((token) => {
        cachedIdToken = token || ''
      }).catch(() => {})
    }
    const sessionUser = toSessionUser(nextUser)
    writeAuthHint(Boolean(sessionUser))
    writeCachedSessionUser(sessionUser)
    onUser(sessionUser)
  })
}

export async function waitForAuthUid() {
  if (!auth) return ''
  await auth.authStateReady?.()
  return auth.currentUser?.uid || ''
}

export async function getCurrentIdToken() {
  if (!auth) throw new Error('Sign in required')
  await auth.authStateReady?.()
  const activeUser = auth.currentUser
  if (!activeUser) throw new Error('Sign in required')
  const token = await activeUser.getIdToken()
  cachedIdToken = token || ''
  return token
}

export function getCurrentUid() {
  return auth?.currentUser?.uid || ''
}

export async function signInWithGoogle() {
  if (!auth || !googleProvider) throw new Error('Firebase is not configured yet')
  markInteractiveLogin()
  const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver)
  cachedIdToken = await cred.user.getIdToken().catch(() => cachedIdToken)
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function signInWithEmail(email, password) {
  if (!auth) throw new Error('Firebase is not configured yet')
  markInteractiveLogin()
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password)
  cachedIdToken = await cred.user.getIdToken().catch(() => cachedIdToken)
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
  cachedIdToken = await cred.user.getIdToken().catch(() => cachedIdToken)
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function resetPassword(email) {
  if (!auth) throw new Error('Firebase is not configured yet')
  await sendPasswordResetEmail(auth, email.trim())
}

export async function signOutUser() {
  if (!auth) return
  cachedIdToken = ''
  writeAuthHint(false)
  await signOut(auth)
}
