# MongoDB Data Blueprint

## Scope and current state

This is a code-level review of the MongoDB model in this repository. It does not inspect the live Atlas cluster or its records. The app uses Firebase Authentication for identity and MongoDB for account-owned library and playback data; the Firebase UID is the owner key.

The current collections are:

| Collection | Current purpose | Assessment |
| --- | --- | --- |
| `liked_songs` | A per-user track snapshot and save time | Good small library record. Keep a unique `(userId, trackId)` key. |
| `playlists` | Playlist owner, name, cover, counters, timestamps | Good metadata document. Keep tracks in a separate collection. |
| `playlist_tracks` | Track snapshot, playlist/user IDs, position and add time | Appropriate for ordered lists. Keep all reads and writes scoped by both owner and playlist. |
| `user_library_counters` | Playlist count used for the account cap | Useful for enforcing limits, but it is derived data and should be reconciled periodically. |
| `playback_sessions` | Current device, queue, position and playback state | Ephemeral coordination state; apply a short expiry and keep only the current queue snapshot. |
| `playback_devices` | Device heartbeat and display details | Ephemeral. Add TTL cleanup so old browser/device records do not accumulate. |
| `playback_commands` | Short-lived remote playback commands | Correctly transient; the existing `expiresAt` TTL index is appropriate. |

Listening history is currently stored in browser IndexedDB with a localStorage fallback. It is not written to MongoDB and does not sync as a durable account history between devices. Downloaded audio is stored on the listener's device and should stay there.

## Recommended target model

Keep the catalog as an external source of metadata. Store only stable catalog IDs and a small fallback snapshot in user data; never copy audio or temporary stream URLs into MongoDB.

### `listening_events` — source of truth for history

Write one record for a qualified listening session (for example, after 30 seconds listened or 50% of a short track). Use an event/session ID generated on the client so retries are idempotent.

```js
{
  _id: ObjectId(),
  userId: "firebase-uid",
  eventId: "uuid-from-client",
  trackId: "catalog-track-id",
  track: { name, artist, albumId, albumName, artworkUrl }, // small fallback snapshot
  startedAt: ISODate(),
  endedAt: ISODate(),
  playedAt: ISODate(), // when this listening event is finalized
  listenedMs: 184000,
  durationMs: 213000,
  completed: true, // app definition, e.g. listened to >= 90%
  context: { type: "playlist", id: "catalog-id", name: "Evening Mix" },
  deviceId: "ephemeral-device-uuid",
  schemaVersion: 1
}
```

Do not write a database update for every `timeupdate` event. Accumulate listened time in memory and flush on pause, track change, periodic coarse checkpoint, and page exit where possible. Use `$setOnInsert`/upsert keyed by `(userId, eventId)` so network retries cannot double-count. Treat position as optional resume state with a short retention window; it is separate from listening duration.

### `listening_daily` — fast personal listening-time views

Maintain a bounded aggregate per `(userId, localDate)` with `listenedMs`, qualified `playCount`, `completedCount`, and `updatedAt`. Store the user's timezone or an explicit timezone offset policy so “today” has consistent meaning. Apply event deltas idempotently using the source event ID or a processed-event marker; do not increment aggregates twice on retry.

If per-track rankings are needed, add `listening_track_daily` keyed by `(userId, localDate, trackId)` with play count and listened milliseconds. Add this only when the product needs that query; avoid embedding an unbounded track array in the daily document.

### `user_preferences` — small account settings

Use one document per user for language preferences, theme, history pause state, privacy/retention preferences, and a `schemaVersion`. Keep this separate from activity events so preferences are cheap to read and update.

### Existing library collections

Continue using `liked_songs`, `playlists`, and `playlist_tracks`. Consider trimming track snapshots to stable display metadata and adding a `schemaVersion` when changing their shape. Preserve playlist ordering with a sortable `position` value that can be rewritten in batches; do not use timestamps as the only ordering model when frequent reorders are expected.

### Playback coordination collections

Keep `playback_sessions`, `playback_devices`, and `playback_commands` operational and short-lived. Use `expiresAt` for session and command TTL cleanup, plus a `lastSeenAt` TTL policy (around two minutes) for device heartbeats. TTL deletion is asynchronous, so API queries must continue filtering by active/expiry timestamps. Device IDs are ephemeral identifiers, not permanent account identity.

## Index plan

Create indexes through a versioned migration, not only opportunistically on application startup once the database grows.

```js
// History: chronological account view and idempotent writes
{ userId: 1, playedAt: -1, _id: -1 }
{ userId: 1, eventId: 1 } // unique

// Daily summaries and track rankings
{ userId: 1, localDate: -1 } // unique for listening_daily
{ userId: 1, localDate: 1, trackId: 1 } // unique for listening_track_daily
{ userId: 1, localDate: -1, listenedMs: -1 } // track daily ranking

// Existing library and playback
{ userId: 1, trackId: 1 } // unique likes
{ userId: 1, updatedAt: -1 } // playlists
{ playlistId: 1, trackId: 1 } // unique membership
{ playlistId: 1, position: 1, _id: 1 } // ordered playlist reads
{ userId: 1, lastSeenAt: -1 } // online device list
{ userId: 1, targetDeviceId: 1, seq: 1 } // remote command polling
{ expiresAt: 1 } // TTL on short-lived commands/sessions
```

Use explain plans on the actual API queries before adding more compound indexes. Every extra index costs storage and slows writes.

## Privacy, retention, and account lifecycle

- Make listening history account-scoped and private; derive `userId` only from the verified Firebase token.
- Provide history pause, delete-one, clear-all, and account export/delete paths. Propagate delete-all to event and aggregate collections.
- Choose a visible, configurable retention period before enabling server history (a conservative starting point is 12 months); TTL old raw events while retaining only explicitly consented aggregate totals if desired.
- Do not store raw searches, IP addresses, precise location, authentication tokens, audio bytes, or expiring media URLs as listening history.
- Keep operational logs free of track-level activity unless needed for a short-lived support incident; redact identifiers and define log retention separately.
- Send API responses for user history and library with `Cache-Control: private, no-store`.

## Migration and delivery plan

1. Add a schema migration/version marker and validate the existing indexes against the deployed database.
2. Implement authenticated history endpoints and the idempotent event write path; keep local IndexedDB usable as an offline outbox.
3. Backfill only when the user opts in or when local history is explicitly uploaded. Do not silently upload old device history.
4. Add daily rollups and history pagination using a stable `(playedAt, _id)` cursor; avoid offset pagination for an ever-growing event set.
5. Add export/delete workflows, retention cleanup, operational metrics, and reconciliation for counters/rollups.
6. Load-test write bursts, concurrent retries, account deletion, and history queries before enabling server-side sync for all accounts.

This design is inspired by common scalable listening-service patterns. Spotify's internal database schema is not public, so this is not a claim about its private implementation.
