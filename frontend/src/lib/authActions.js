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
  return activeUser.getIdToken()
}

export function getCurrentUid() {
  return auth?.currentUser?.uid || ''
}

export async function signInWithGoogle() {
  if (!auth || !googleProvider) throw new Error('Firebase is not configured yet')
  const cred = await signInWithPopup(auth, googleProvider, browserPopupRedirectResolver)
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function signInWithEmail(email, password) {
  if (!auth) throw new Error('Firebase is not configured yet')
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password)
  writeAuthHint(true)
  writeCachedSessionUser(toSessionUser(cred.user))
  return cred.user
}

export async function signUpWithEmail(name, email, password) {
  if (!auth) throw new Error('Firebase is not configured yet')
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password)
  if (name?.trim()) {
    await updateProfile(cred.user, { displayName: name.trim() }).catch(() => {})
  }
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
  writeAuthHint(false)
  await signOut(auth)
}
