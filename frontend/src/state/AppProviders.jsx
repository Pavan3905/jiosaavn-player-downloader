import React from 'react'
import { LibraryProvider } from './LibraryContext.jsx'
import { PlaybackProvider } from './PlaybackContext.jsx'
import { HistoryProvider } from './HistoryContext.jsx'
import { RouterProvider } from './RouterContext.jsx'

/** Composes domain-isolated state providers so playback/sync ticks never force app-wide re-renders. */
export function AppProviders({ user, showToast, onRequireAuth, children }) {
  return (
    <LibraryProvider user={user} showToast={showToast} onRequireAuth={onRequireAuth}>
      <PlaybackProvider>
        <HistoryProvider>
          <RouterProvider>{children}</RouterProvider>
        </HistoryProvider>
      </PlaybackProvider>
    </LibraryProvider>
  )
}
