# Music App Product Blueprint

## 1. Product direction

**Product:** a personal music discovery and listening space for finding tracks, building a library, and listening with lyrics. The experience should feel calm, tactile, and reliable: atmospheric artwork and restrained motion add warmth, while content and playback controls remain easy to understand.

**Design principles**

- Music and artwork lead; interface chrome stays quiet.
- One clear primary action per screen. Secondary tools stay available without competing for attention.
- Motion is slow and low amplitude. Playback can gently animate; navigation and text do not bounce or flash.
- Every screen works with touch, keyboard, narrow widths, loading states, errors, and empty libraries.
- The interface never starts audio or adds content to a user’s library without an intentional action.

## 2. Screen blueprint

| Screen | Purpose and layout | Primary actions |
| --- | --- | --- |
| Welcome | Simple brand header, short product promise, one clear sign-up action, and a quieter sign-in link. A soft color wash can add atmosphere without becoming a hero illustration. | Get started, sign in, choose theme |
| Discover | Persistent search at the top; a concise welcome heading; optional continue-listening shortcuts; a small set of editorial shelves grouped by mood, language, or release. | Search, open a collection, play a track |
| Search | Search field remains available; results are grouped into songs, albums, artists, and playlists. Song rows prioritize title and artist; sort and category filters stay compact. | Play, open, like, add to playlist |
| Collection | Artwork, collection name, creator/artist, and track count; Play is primary. Shuffle and download are secondary. Track list uses consistent row height and scan-friendly metadata. | Play all, shuffle, manage tracks |
| Library | Liked songs and personal playlists, with create, rename, and delete actions. Empty states explain how to add the first item. | Open, create, edit a playlist |
| Mini-player | Persistent on desktop and mobile while a track is selected. Artwork, title, artist, play/pause, progress, and an expand action remain visible. | Play/pause, seek, open full player |
| Full player | Focused artwork and track details, progress, previous/play/next. Lyrics, queue, like, download, and volume are accessible as secondary controls. On small screens, artwork and controls fit without scrolling where possible. | Control playback; open lyrics or queue |
| Queue and dialogs | Queue opens as a clear side panel or mobile sheet. Account, playlist, and confirmation dialogs use the same spacing, borders, and button hierarchy. | Reorder/remove queue items; confirm library changes |

### Responsive behavior

- **Wide desktop:** fixed navigation rail, centered content with a readable maximum width, optional docked queue, and bottom player.
- **Tablet:** navigation becomes a drawer; content shelves scroll horizontally; track metadata yields space before controls do.
- **Phone:** bottom Home/Search/Library navigation, full-width content, touch targets at least 44 px, compact mini-player, and safe-area padding. Search filters scroll horizontally without creating page overflow.

## 3. Feature set

### Core listening

- Discover feed with language filters and refresh.
- Search songs, albums, artists, and playlists; show a unified overview and paginated category results.
- Stream audio with seeking, previous/next, shuffle, repeat, volume, and an editable queue.
- Continuous similar-song radio, lyrics with synchronized scrolling, keyboard shortcuts, and system MediaSession controls.
- Expandable full player and sleep timer.

### Personal library

- Firebase sign-in with Google or email/password.
- Like/unlike tracks; create, rename, and delete personal playlists; add or remove tracks.
- Restore the last queue, selected track, and volume on the same signed-in device.
- Download M4A files to the user’s device, embedding cover art and available lyrics where possible.

### Product quality

- Clear loading, no-results, offline/error, and empty-library states.
- Accessible names and keyboard operation for all actions; visible focus; reduced-motion support.
- Responsive layout, image fallbacks, resilient playback errors, and user-visible download progress.
- Basic observability for API latency/errors, stream failures, and library write failures without logging private tokens.

## 4. System architecture

```mermaid
flowchart LR
  Browser[React + Vite app] -->|Firebase ID token| API[Hono API]
  Browser -->|Search, metadata, lyrics| API
  API -->|Verify token| Auth[Firebase Authentication]
  API -->|Likes, playlists, playlist tracks| DB[(MongoDB Atlas)]
  API -->|Catalog/search/stream metadata| Catalog[Music metadata provider]
  API -->|Lyrics lookup| Lyrics[Lyrics provider]
  Browser -->|Audio bytes via range requests| API
  Browser -->|M4A file with tags| Device[User device]
  Browser -->|Queue and volume| Local[Per-user localStorage]
```

**Responsibilities:** the React app owns presentation, audio playback, transient UI state, and client-side file tagging. The Hono API validates requests, verifies Firebase tokens for private library routes, proxies supported audio sources, and talks to the catalog/lyrics providers. MongoDB stores account-owned library data. Firebase Authentication is the identity provider; MongoDB uses the Firebase UID as the owner key.

## 5. Data and persistence

### What the current app stores today

| Information | Storage | Notes |
| --- | --- | --- |
| Account identity | Firebase Authentication | The app receives the signed-in user and sends a short-lived Firebase ID token to private API routes. |
| Liked tracks | MongoDB `liked_songs` | A track metadata snapshot is stored with `userId`, `trackId`, and `createdAt`; it is not an audio file. |
| Personal playlists | MongoDB `playlists` | Stores owner UID, name, cover URL, track count, and created/updated timestamps. |
| Playlist membership | MongoDB `playlist_tracks` | Stores owner UID, playlist ID, track ID, track snapshot, order, and added timestamp. |
| Playlist limit counter | MongoDB `user_library_counters` | One counter document per Firebase UID supports the playlist limit. |
| Current queue and volume | Browser `localStorage` | Key is scoped to the signed-in UID. Queue snapshots are capped at 30 tracks; stream URLs are stripped and re-resolved. This is device-local, not synced across devices. |
| Downloaded audio | User’s device | M4A is assembled/downloaded in the browser. Download history is not currently a server-side library record. |
| Listening history | Browser `IndexedDB` with a `localStorage` fallback | Scoped to the signed-in user on this device; capped at 500 plays, with pause, clear, remove/undo, and cross-tab updates. A play is recorded after 30 seconds or half of a shorter track. It is not synced across devices. |
| Discovery/search caches | API process memory and HTTP cache | Cached public catalog responses are temporary; they are not a durable user profile. |

### Current MongoDB document shapes

```js
// liked_songs
{
  userId: "firebase-uid",
  trackId: "catalog-track-id",
  track: { id, name, artist, album, duration, image, url, hasLyrics },
  createdAt: ISODate()
}

// playlists
{
  _id: ObjectId(), userId: "firebase-uid", name: "Late night",
  trackCount: 12, cover: "https://…", createdAt: ISODate(), updatedAt: ISODate()
}

// playlist_tracks
{
  playlistId: ObjectId(), userId: "firebase-uid", trackId: "catalog-track-id",
  track: { id, name, artist, album, duration, image, url },
  order: 1710000000000, addedAt: ISODate()
}
```

Existing indexes support unique likes by `(userId, trackId)`, likes ordered by owner/date, playlists ordered by owner/update date, and unique playlist membership plus ordered playlist reads. The API currently caps a user at 100 playlists, 500 tracks per playlist, and returns up to 500 likes and 100 playlists in the library summary.

See [MongoDB Data Blueprint](./DATABASE_BLUEPRINT.md) for a code-level assessment, listening-history sync design, index guidance, privacy/retention policy, and migration plan.

The target server-side history design, retention recommendations, indexes, and migration steps are documented in [MongoDB Data Blueprint](./DATABASE_BLUEPRINT.md). Avoid storing raw search history or audio files in MongoDB.

## 6. Private-data flow

1. User signs in through Firebase; the browser obtains an ID token.
2. For `/api/me/*`, the browser sends `Authorization: Bearer <token>` over HTTPS.
3. The API verifies the token and derives `userId` from the verified UID, never from a client-supplied owner field.
4. Each database query is scoped by that UID. Validate and limit submitted names, IDs, URLs, and track snapshots.
5. Return only the caller’s library. Mark private responses `Cache-Control: private, no-store`.
6. Keep MongoDB credentials and Firebase Admin credentials server-side. Never store credentials, private tokens, or expiring media URLs in the library.

## 7. API surface

Public endpoints provide the home feed, search overview/category results, collection metadata, lyrics, audio stream proxy, and download proxy. Authenticated library endpoints currently include:

- `GET /api/me/library`
- `POST /api/me/likes` and `DELETE /api/me/likes/:trackId`
- `POST /api/me/playlists`, `GET /api/me/playlists/:id`, `PATCH /api/me/playlists/:id`, `DELETE /api/me/playlists/:id`
- `POST /api/me/playlists/:id/tracks` and `DELETE /api/me/playlists/:id/tracks/:trackId`

The API should return consistent JSON errors, validate parameters at its boundary, and keep media proxy host allowlists in place to prevent proxying arbitrary URLs.

## 8. Delivery plan

1. **Foundation:** approve screen layouts, type scale, color tokens, component states, and mobile behavior.
2. **Core experience:** welcome/auth, discovery, search, collection, library, mini-player, and full-player implementation.
3. **Data and resilience:** verify authentication ownership checks, indexes, playback recovery, loading/empty/error states, and local persistence behavior.
4. **Polish:** review desktop/tablet/mobile layouts, keyboard and reduced-motion use, contrast, tap targets, and performance; then prepare deployment.

## 9. Acceptance checklist

- A first-time visitor can understand the app and create an account without visual clutter.
- A signed-in user can find a song, start playback, open lyrics/queue, and return to browsing without losing the current track.
- Likes and playlists persist after sign-out/sign-in and remain isolated by Firebase UID.
- Queue persistence is explained as device-local; downloaded files remain on the user’s device.
- Every primary flow works at phone and desktop widths, with no clipped controls or horizontal page scrolling.
- Reduced-motion settings stop ambient animation; normal motion remains slow and subtle.
- No private endpoint trusts a user ID supplied in the request body or URL as the authorization source.
