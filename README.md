# music

Minimal ASMR / Material 3 music player and M4A downloader with synced lyrics, embedded cover art, and continuous similar-song radio.

---

## Architecture

- **Backend (`/backend`)**: Node.js ES Modules Hono API with OpenAPI docs (`/docs`, `/swagger`), HTTP `206` byte-range streaming proxy (`/api/stream`), download proxy (`/api/download`), cached `/api/home` feed, intelligent `/api/search/overview` ranking, and synced lyrics fallback.
- **Frontend (`/frontend`)**: React + Vite SPA/PWA featuring monochrome light/dark theming, responsive mobile-first player & full-screen backdrop lyrics view, horizontal marquee titles, worker-based MP4 tagging (`.m4a` + embedded cover art + LRC lyrics), and background `MediaSession` controls.
- **Deployment (`vercel.json`)**: Pre-configured for unified Vercel deployment (`/api/*` -> Node serverless backend, `/*` -> Vite frontend).

---

## Running Locally

```bash
# Install root/backend and frontend dependencies
npm install
npm --prefix frontend install

# Start backend on http://localhost:3000
npm run dev

# Start frontend dev server on http://localhost:5173 (in a second terminal)
npm run dev:frontend
```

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
