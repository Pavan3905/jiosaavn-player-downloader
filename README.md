# music

Minimal ASMR / Material 3 music player and M4A downloader with synced lyrics, embedded cover art, and continuous similar-song radio.

---

## Architecture

- **Backend (`/backend`)**: Node.js ES Modules Hono API with OpenAPI docs (`/docs`, `/swagger`), HTTP `206` byte-range streaming proxy (`/api/stream`), download proxy (`/api/download`), cached `/api/home` feed, intelligent `/api/search/overview` ranking, synced lyrics fallback, and Firebase-authenticated MongoDB library endpoints (`/api/me/*`).
- **Frontend (`/frontend`)**: React + Vite SPA/PWA featuring monochrome light/dark theming, minimalist ASMR landing & responsive auth flow (Firebase Google + Email/Password + password reset), personal Liked Songs & custom playlists, synced lyrics view, worker-based MP4 tagging (`.m4a` + embedded cover art + LRC lyrics), and `MediaSession` controls.
- **Deployment (`vercel.json`)**: Pre-configured for unified Vercel deployment (`/api/*` -> Node serverless backend, `/*` -> Vite frontend).

---

## Running Locally

```bash
# 1. Configure environment variables
cp .env.example .env

# 2. Install dependencies
npm install
npm --prefix frontend install

# 3. Start backend on http://localhost:3000
npm run dev

# 4. Start frontend dev server on http://localhost:5173 (in a second terminal)
npm run dev:frontend
```

Enable **Google** and **Email/Password** in Firebase Authentication -> Sign-in method, and provide `MONGODB_URI`, `MONGODB_DB`, `FIREBASE_PROJECT_ID`, and `VITE_FIREBASE_*` in `.env` (or Vercel project settings).

## Scripts

- `npm run dev` — Start the Node.js API server on port `3000`
- `npm run dev:frontend` — Start the Vite dev server on port `5173`
- `npm run build` — Build the production frontend bundle (`frontend/dist`)
- `npm test` — Run backend & helper test suite (`node --test backend/test/*.test.js`)

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `/` | Focus Search Bar |
| `←` / `→` | Seek -5s / +5s |
| `↑` / `↓` | Volume Up / Down |
| `M` | Mute / Unmute |
| `L` | Toggle Lyrics |
| `F` | Toggle Full-Screen Player |
| `Q` | Toggle Play Queue |
| `S` | Toggle Shuffle |
| `R` | Toggle Repeat |
| `Esc` | Close Full-Screen Player / Queue Drawer |
