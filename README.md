# music

Minimal ASMR / Material 3 music player and M4A downloader with synced lyrics, embedded cover art, and continuous similar-song radio.

---

## Architecture

- **Backend (`/backend`)**: Node.js ES Modules Hono API with OpenAPI docs (`/docs`, `/swagger`), HTTP `206` byte-range streaming proxy (`/api/stream`), download proxy (`/api/download`), cached `/api/home` feed, intelligent `/api/search/overview` ranking, LRCLIB/JioSaavn lyrics lookup, and Firebase-authenticated MongoDB library endpoints (`/api/me/*`). The player can query LRCLIB directly if its backend lyrics request fails.
- **Frontend (`/frontend`)**: React + Vite SPA/PWA featuring monochrome light/dark theming, minimalist landing & responsive auth flow (Firebase Google + Email/Password + password reset), personal Liked Songs & custom playlists, local Listening History, synced lyrics, worker-based MP4 tagging (`.m4a` + embedded cover art + LRC lyrics), and `MediaSession` controls.
- **Deployment (`vercel.json`)**: Configured as a Vercel Services app, routing `/api/*`, `/docs`, and `/swagger` to the backend and other paths to the Vite frontend.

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

## Deploying to Vercel

Import the repository root as one Vercel project and select **Services** as its framework. Keep the repository-root `vercel.json`; it defines the frontend and backend services and their public routes. Add these environment variables in Vercel for **Production** (and Preview if you want preview deployments):

- Backend: `MONGODB_URI`, `MONGODB_DB`, `FIREBASE_PROJECT_ID`
- Frontend: `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`

Enable Google and Email/Password providers in Firebase Authentication, add the deployed site and any preview hostnames to Firebase's authorized domains, and allow Vercel server connections in MongoDB Atlas network access. Redeploy after changing environment variables. Do not put MongoDB credentials in any `VITE_` variable.

## Deployment safety

- Keep database credentials in Vercel environment variables, never in frontend `VITE_` variables or committed files. Rotate any credential shared publicly and update `MONGODB_URI` before redeploying.
- If MongoDB Atlas uses `0.0.0.0/0` for a Vercel Hobby deployment, use a unique database user with only the permissions the app needs.
- The built-in in-memory API limiter is per server instance, so use Vercel Firewall for production-wide protection. On Hobby, configure its single rate-limit rule for `/api/search/` by client IP (start at 60 requests per 60 seconds), observe it in log mode, then switch to rate limiting with a `429` action. Avoid applying that limit to `/api/stream` or `/api/download`, which can be requested repeatedly during normal playback. Vercel tracks counters per region, so this is not a single global counter.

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
