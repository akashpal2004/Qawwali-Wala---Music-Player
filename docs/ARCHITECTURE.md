# System Architecture & Design — Music Zone

This document provides a technical reference of the **Music Zone** web application's architecture, system design, state management, data flows, external integrations, and implementation details so any engineer or AI agent can understand, navigate, and modify the codebase accurately.

---

## 1. High-Level Overview

**Music Zone** is a **Single Page Application (SPA)** and **Progressive Web App (PWA)** built with **React 19** and **Vite 8**. It supports **three Drive access tiers** so public folders stream immediately without login or `.env` keys, while private folders can still be accessed via optional OAuth 2.0:
1. **Zero-Key Public Proxy (`/api/drive-folder` & `/api/drive-stream`):** Built-in Vite dev/preview middleware + Vercel serverless functions ([api/_publicDrive.js](../api/_publicDrive.js)) that parse `"Anyone with the link"` Drive folders and stream audio files with no API key or user login.
2. **Google Drive API v3 via API Key (`VITE_GOOGLE_API_KEY`):** Optional direct browser requests to `googleapis.com/drive/v3/files` for public folders.
3. **Google Identity Services (GIS) OAuth 2.0:** Optional user sign-in via the Profile dropdown for private folders.

If no folder is configured, the app falls back to a static guest demo catalog (`DEFAULT_DEMO_TRACKS`).

### Tech Stack & Runtime Dependencies

| Layer | Technology / Library | Purpose | Reference |
| :--- | :--- | :--- | :--- |
| UI Framework | `react` (`^19.3.1`), `react-dom` (`^19.3.1`) | Component rendering & hooks | [package.json](../package.json) |
| Build Tool | `vite` (`^8.3.4`), `@vitejs/plugin-react` (`^6.1.2`) | Bundling & dev server (`localhost:5173`, `strictPort: true`) | [vite.config.js](../vite.config.js) |
| PWA & Caching | `vite-plugin-pwa` (`^2.0.0`) | Auto-updating Workbox service worker & web manifest | [vite.config.js](../vite.config.js) |
| Icons | `lucide-react` (`^1.61.0`) | Vector UI icons | [package.json](../package.json) |
| Linter | `oxlint` (`^1.88.0`) | Static analysis (`react/rules-of-hooks`, `react/only-export-components`) | [.oxlintrc.json](../.oxlintrc.json) |
| Auth | Google Identity Services (`https://accounts.google.com/gsi/client`) | Browser-based OAuth 2.0 implicit token client | [index.html](../index.html) |
| Storage / Media | Google Drive API v3 (`https://www.googleapis.com/drive/v3/files`) | Folder scanning & binary audio streaming | [src/services/driveService.js](../src/services/driveService.js) |
| Hosting | Vercel SPA routing (`"/((?!api/).*)" -> /index.html`) + Serverless Functions (`api/`) | Client-side route fallback + public Drive proxy | [vercel.json](../vercel.json) |

### Environment Configuration

Defined in [.env.example](../.env.example) and read via `import.meta.env`:
- `VITE_GOOGLE_API_KEY`: Google Cloud API Key for reading and streaming **publicly shared** ("Anyone with the link") Google Drive folders without requiring user login.
- `VITE_GOOGLE_CLIENT_ID`: Google Cloud OAuth 2.0 Web Client ID (optional when `VITE_GOOGLE_API_KEY` is used; allows users to sign in via the Profile dropdown to access private folders).
- `VITE_FOLDER_ID`: Default Google Drive folder ID or share URL. If unset, `App.jsx` falls back to `'1nx4Kh9RYMbz-oveDzui8k74t0NrjAK3w'`.

> **OAuth Origin Constraint:** `vite.config.js` sets `server.port: 5173` and `server.strictPort: true` to guarantee a consistent `http://localhost:5173` origin for Google Cloud Console OAuth origin whitelisting. Commit `9d2da5d` also notes COOP headers were intentionally omitted so the GIS OAuth popup can communicate cleanly.

---

## 2. Directory & Module Map

```text
.
├── index.html                        # Entry HTML, Google Fonts, GIS <script>
├── package.json                      # Dependencies and npm scripts (dev, build, lint, preview)
├── vite.config.js                    # Vite + VitePWA Workbox + publicDriveProxyPlugin middleware
├── vercel.json                       # SPA rewrite excluding /api/*
├── .oxlintrc.json                    # Oxlint React/Oxc rules
├── .env.example                      # Optional env vars (VITE_GOOGLE_API_KEY, VITE_GOOGLE_CLIENT_ID, VITE_FOLDER_ID)
├── api/
│   ├── _publicDrive.js               # Shared public Drive folder HTML parser & audio stream proxy
│   ├── drive-folder.js               # Vercel serverless endpoint: GET /api/drive-folder?id=<folderId>
│   └── drive-stream.js               # Vercel serverless endpoint: GET /api/drive-stream?id=<fileId>
├── public/                           # Static images, demo audio (/demo-better-days.wav), PWA icons
└── src/
    ├── main.jsx                      # ReactDOM.createRoot + StrictMode
    ├── index.css                     # CSS custom properties (design tokens), scrollbar & base styles
    ├── App.jsx                       # Root orchestrator: global state, Drive sync, preloading, <audio>
    ├── App.css                       # Full component & responsive stylesheet (breakpoint: 768px)
    ├── components/
    │   ├── Navbar.jsx                # Sticky header: logo, tabs, search, account/Drive dropdown
    │   ├── HeroPlayer.jsx            # Cinematic hero, rotating Jaun Elia shayari, desktop & mobile players
    │   ├── TrackList.jsx             # Search/tag/sort library list, skeletons, error/empty states
    │   ├── MiniPlayerBar.jsx         # Floating bottom bar (always mobile; desktop when not on 'home')
    │   ├── DriveLocationModal.jsx    # Switch/add/delete Google Drive folder locations
    │   ├── AboutModal.jsx            # Static informational modal
    │   ├── AudioPlayer.jsx           # [UNUSED] Legacy standalone bottom player component
    │   ├── ExploreView.jsx           # [UNUSED] Legacy curated collection grid component
    │   └── QuoteContainer.jsx        # [UNUSED] Legacy standalone quote rotator component
    ├── hooks/
    │   ├── useGoogleDriveAuth.js     # GIS OAuth2 token lifecycle, persistence, silent/proactive refresh
    │   └── useAudioPlayback.js       # HTML5 <audio> control, MediaSession, AudioSession, call recovery
    ├── services/
    │   ├── driveService.js           # Drive v3 API queries, subfolder fallback, filename parser, Blob fetch
    │   └── audioPreloader.js         # LRU in-memory Blob URL cache & concurrent request deduplication
    └── utils/
        ├── demoTracks.js             # 9 static demo tracks (all point to /demo-better-days.wav)
        ├── quotes.js                 # 18 Jaun Elia couplets (SUFI_MUSIC_QUOTES) + getRandomQuote()
        └── formatters.js             # formatTime(seconds) -> "MM:SS"
```

---

## 3. System Architecture Diagram

```mermaid
flowchart TB
    subgraph Browser["Browser Runtime (SPA + Service Worker)"]
        UI["UI Layer<br/>Navbar, HeroPlayer, TrackList,<br/>MiniPlayerBar, Modals"]
        App["App.jsx<br/>Root State & Orchestration"]
        AuthHook["useGoogleDriveAuth.js<br/>GIS Token Client + Refresh Timer"]
        PlayHook["useAudioPlayback.js<br/>&lt;audio&gt; Element + Interruption Recovery"]
        Preloader["audioPreloader.js<br/>In-Memory Blob Cache (max 4)<br/>&amp; In-Flight Dedup"]
        DriveSvc["driveService.js<br/>REST v3 Client + Filename Parser"]
        LS[("localStorage<br/>Tokens, Locations,<br/>Favorites, Cached Tracks")]
        OS["Browser / OS APIs<br/>MediaSession, AudioSession,<br/>AudioContext"]
    end

    subgraph External["External Google Services"]
        GIS["Google Identity Services<br/>accounts.google.com/gsi/client"]
        DriveAPI["Google Drive REST API v3<br/>googleapis.com/drive/v3/files"]
    end

    UI <--> App
    App --> AuthHook
    App --> PlayHook
    App --> Preloader
    App --> DriveSvc
    App <--> LS
    AuthHook <--> LS
    AuthHook <--> GIS
    Preloader --> DriveSvc
    DriveSvc <--> DriveAPI
    PlayHook <--> OS
```

---

## 4. State Ownership & Persistence Model

`App.jsx` acts as the single source of truth for application state, delegating specialized concerns to `useGoogleDriveAuth` and `useAudioPlayback`. There is no Redux, Zustand, or React Context provider; state flows top-down via props and callbacks.

### React State Breakdown

| State Owner | State Keys | Purpose |
| :--- | :--- | :--- |
| `App.jsx` | `activeTab` (`'home' \| 'explore' \| 'library'`), `searchQuery`, `isAboutModalOpen`, `isLocationModalOpen` | Navigation, search input, modal visibility |
| `App.jsx` | `favorites` (`Set<string>`) | Track IDs starred by the user |
| `App.jsx` | `locations` (`Array`), `activeLocationId` (`string`) | Configured Google Drive folders and selected folder |
| `App.jsx` | `driveTracks` (`Array`), `isLoadingTracks`, `tracksError` | Track metadata fetched from active Drive folder |
| `App.jsx` | `activeTrack`, `audioSrc`, `isStreamLoading` | Currently selected track and resolved `blob:` or static audio URL |
| `useGoogleDriveAuth` | `token`, `tokenExpiresAt`, `isDriveConnected`, `isLoading`, `isGsiReady`, `error` | OAuth 2.0 Bearer token & GIS readiness |
| `useAudioPlayback` | `isPlaying`, `isBuffering`, `currentTime`, `duration`, `volume`, `isMuted`, `repeatMode`, `isShuffle` | Real-time HTML5 audio state |

### `localStorage` Persistence Schema

| Storage Key | Defined In | Type / Format | Lifecycle & Behavior |
| :--- | :--- | :--- | :--- |
| `qw_gdrive_access_token_v1` | `useGoogleDriveAuth.js` | Raw OAuth access token string | Written on token grant; cleared on expiry/logout |
| `qw_gdrive_token_expires_at_v1` | `useGoogleDriveAuth.js` | Epoch ms string | Checked with a **60s safety grace period** on startup |
| `qw_gdrive_is_connected_v1` | `useGoogleDriveAuth.js` / `App.jsx` | `'true'` or absent | Survives token expiry so expired sessions trigger silent refresh; also gates initial cached Drive track hydration in `App.jsx` |
| `sonic_drive_locations_v2` | `App.jsx` | JSON array of `{ id, name, folderId, isDefault }` | Defaults to 2 built-in folders (`loc-evergreen`: `"Evergreen"` using `'1JlFZ-fhyX84Y4n2Lix-2Ns925LqcWPYY'`, and `loc-default`: `"Nusrat Saab"` using `VITE_FOLDER_ID` or `'1nx4Kh9RYMbz-oveDzui8k74t0NrjAK3w'`); merges missing built-ins into saved entries |
| `sonic_active_location_id_v2` | `App.jsx` | Location ID string | Defaults to `'loc-evergreen'` |
| `qawwali_favorites` | `App.jsx` | JSON array of track ID strings | Hydrated into a `Set`; defaults to `new Set(['demo-tere-ishq'])` |
| `qw_cached_drive_tracks_v1` | `App.jsx` | JSON array of Drive track objects | Hydrated immediately on boot if `qw_gdrive_is_connected_v1 === 'true'`; cleared on logout |
| `qw_active_track_id_v1` | `App.jsx` | Track ID string | Persists last selected non-demo track ID across refreshes; cleared on logout |

---

## 5. Core System Flows

### 5.1 Three-Tier Drive Auth & Token Lifecycle

`App.jsx` computes `hasPublicDriveAccess = HAS_PUBLIC_DRIVE_KEY || Boolean(activeFolderId)`, `isDriveActive = isAuthenticated || hasPublicDriveAccess`, and `driveAuth = { token, apiKey: DRIVE_API_KEY, usePublicProxy: true }`:
- **OAuth Mode (Highest Priority):** When signed in (`token` present), `driveService.js` sends `Authorization: Bearer <token>` to Google Drive REST API v3 (supports private and shared folders).
- **API Key Mode:** When `VITE_GOOGLE_API_KEY` is set and no OAuth token is present, `driveService.js` appends `?key=<apiKey>` to Drive REST API v3 requests.
- **Zero-Key Public Proxy Mode (Default Fallback):** When neither `token` nor `apiKey` is present, `driveService.js` requests `/api/drive-folder?id=<folderId>` and `/api/drive-stream?id=<fileId>` (served by Vite middleware locally and `api/drive-*.js` on Vercel), allowing `"Anyone with the link"` folders to load and play immediately without login or `.env` keys.

1. **GIS Script Polling:** `index.html` loads `https://accounts.google.com/gsi/client` asynchronously. `useGoogleDriveAuth` polls every `100ms` (up to `10s` timeout) until `window.google.accounts.oauth2` is available.
2. **Client Initialization:** Calls `window.google.accounts.oauth2.initTokenClient` with `client_id` (`import.meta.env.VITE_GOOGLE_CLIENT_ID`) and `scope: 'https://www.googleapis.com/auth/drive.readonly'` (only when `clientId` is set; missing `clientId` does not error on boot and only surfaces if `login()` is clicked).
3. **Session Restoration:** On startup, `getSavedAuthState()` checks `localStorage`. If `isConnected` is `'true'` and `expiresAt > Date.now() + 60000`, `token` is restored immediately (zero-flicker authenticated state). If `isConnected` is `'true'` but the token is expired/missing, the hook immediately invokes `requestAccessToken({ prompt: '' })` for silent renewal.
4. **Interactive Fallback:** When `login()` is called, it sets `isManualLoginRef.current = true` and requests a token with `prompt: ''`. If GIS returns `error === 'interaction_required'`, the callback automatically retries with `requestAccessToken({ prompt: 'consent' })`.
5. **Proactive Background Renewal:** Whenever a valid token is active, a `setTimeout` is scheduled for `Math.max(10000, (tokenExpiresAt - Date.now()) - 5 * 60 * 1000)` (5 minutes before expiry) to silently refresh the token.
6. **Logout:** Revokes the token via `window.google.accounts.oauth2.revoke`, clears all `qw_gdrive_*` keys, and `App.jsx` clears `qw_cached_drive_tracks_v1`, `qw_active_track_id_v1`, and the blob cache—falling back to API key mode if `HAS_PUBLIC_DRIVE_KEY` is true, or `DEFAULT_DEMO_TRACKS[0]` otherwise.

### 5.2 Drive Folder Scanning & Binary Blob Streaming

HTML5 `<audio src="...">` elements cannot attach custom `Authorization: Bearer` headers to HTTP requests. To stream private Drive files securely from the browser:

```mermaid
sequenceDiagram
    participant App as App.jsx
    participant Drive as driveService.js
    participant API as Google Drive API v3
    participant Cache as audioPreloader.js
    participant Audio as HTML5 &lt;audio&gt;

    App->>Drive: fetchDriveAudioFiles(folderId, token)
    Drive->>API: GET /files?q='folderId' in parents and trashed=false
    alt No direct audio files in root
        Drive->>API: Scan up to 15 subfolders in parallel
    end
    Drive-->>App: Normalized track list (cached to localStorage)

    App->>Cache: getTrackAudioUrl(track, token)
    alt In audioCache Map
        Cache-->>App: Existing blob: URL (0ms latency)
    else In inFlightRequests Map
        Cache-->>App: Awaits active preload promise
    else Cache miss
        Cache->>Drive: streamTrackAudio(track.id, token)
        Drive->>API: GET /files/{id}?alt=media (Bearer token)
        API-->>Drive: Audio binary stream -> Blob
        Drive-->>Cache: URL.createObjectURL(blob)
        Cache-->>App: blob: URL
    end
    App->>Audio: Set audioSrc -> audio.src = blobUrl -> audio.play()
```

### 5.3 Background Preloading & Memory Eviction (`audioPreloader.js`)

- **Trigger:** In `App.jsx`, a `useEffect` watches `[activeTrack, currentTrackList, isShuffle, token]`. Whenever the active track changes (and `currentTrackList.length > 1`), it waits **750ms** (so current playback starts uncontended) and calls `preloadTrack(nextTrack, token)`.
- **Shuffle Consistency:** In shuffle mode, `App.jsx` picks the next random track ahead of time, stores it in `upcomingShuffleTrackRef.current`, preloads it, and uses that exact reference when `handleNextTrack(true)` runs—ensuring the preloaded track matches the next played track.
- **LRU Eviction:** `audioCache` holds up to `MAX_CACHED_TRACKS = 4` entries (`{ blobUrl, isDemo, timestamp }`). On track switch, `evictOldBlobs([track.id])` revokes (`URL.revokeObjectURL`) and deletes the oldest cached entries beyond 4 that are not in `keepTrackIds`.
- **Full Teardown:** `clearAudioCache()` revokes all cached blob URLs on logout, location switch, or root unmount.

### 5.4 Playback & Call/Focus Interruption Recovery (`useAudioPlayback.js`)

Mobile browsers pause `<audio>` during incoming phone calls or external audio interruptions. `useAudioPlayback` distinguishes user pauses from OS interruptions using `userInitiatedPauseRef` and `wasInterruptedRef`:

1. **OS Audio Routing:** Sets `navigator.audioSession.type = 'playback'` (where supported, e.g., iOS Safari).
2. **Lock Screen / Hardware Controls:** Registers `MediaMetadata` and 5 `navigator.mediaSession` action handlers (`play`, `pause`, `previoustrack`, `nexttrack`, `seekto`).
3. **Interruption Detection:**
   - Native `onPause` (`handleAudioPause`): If `!audio.ended && !userInitiatedPauseRef.current`, marks `wasInterruptedRef.current = true` and starts recovery polling.
   - WebKit/Safari `AudioContext` `statechange`: Watches for `audioCtx.state === 'interrupted'` and attempts `audioCtx.resume()` + `audio.play()` when state returns to `'running'` or `'suspended'`.
4. **Multi-Vector Resumption:**
   - **Polling loop:** Retries `audio.play()` every **1.5s** for up to **40 attempts (60s)**.
   - **Lifecycle listeners:** `document.visibilitychange` (`visible`), `window.focus`, `window.pageshow`.
   - **User gesture fallback:** `window.pointerdown` and `window.keydown` resume immediately if browser autoplay policy blocked background resume.

---

## 6. UI Architecture & Responsive Strategy

- **Theme Tokens (`src/index.css`):** Midnight Violet & Electric Blue/Cyan palette inspired by the Apollo Music Hero Figma design (`--color-bg-base: #06030D`, `--color-bg-secondary: #0E081C`, `--color-accent: #006BFF`, `--color-accent-cyan: #00D8F0`, `--color-text-main: #FFFFFF`) with `Plus Jakarta Sans` UI typography and `Playfair Display` editorial cyan brand wordmark.
- **Desktop (`> 768px`):**
  - Sticky `Navbar` with cyan editorial serif `"Music Zone"` wordmark, `Home` / `Explore` / `About` links, and expandable search pill.
  - On `Home`: `HeroPlayer` renders a centered white headline (`Connect on Music Zone`) + subtitle + electric-blue `Turn on` / `Turn off` CTA over `/hero-apollo.jpg` with moody royal-violet gradients and a glassmorphic `.desktop-hero-player` dock, followed by `TrackList` below (with the single Folder Switcher & Add Folder Link bar and `/music-icon.png` track icons).
  - On `Explore` / `Library`: `HeroPlayer` is unmounted; `TrackList` renders full-width and `MiniPlayerBar` receives `showOnDesktop={true}` so playback controls remain docked at bottom center.
- **Mobile (`<= 768px`):**
  - `Navbar` hides `.qw-nav-links` and `.qw-search-bar`, revealing `.qw-mobile-search-toggle` which expands `.qw-mobile-search-bar`.
  - `HeroPlayer` hides `.desktop-hero-player` and displays `.mobile-hero-player` (stacked header, transport row, full-width scrub slider).
  - `TrackList` hides the Album and More Options columns.
  - `MiniPlayerBar` becomes visible at the bottom of the viewport regardless of active tab.

---

## 7. Known Implementation Quirks & Dead Code (Important for AI Maintainers)

1. **Blank Metadata When Unavailable (`driveService.js` & `TrackList.jsx`):**
   Drive folder listings do not include audio duration, album, or separate artist ID3 tags. `parseAudioFileMetadata` extracts `songName` (assigned to `title`) and `artistName` (assigned to `artist`) when genuinely present in the filename, and leaves `artist`, `album`, `genre`, `year`, and `duration` blank (`''` / `0`) otherwise. Once a track loads in `<audio>`, `App.jsx` (`onLoadedMetadata`) captures its real `duration` and caches it in `driveTracks` and `localStorage`.
2. **Demo vs. Drive Mode Isolation:**
   When `isDriveActive` (`isAuthenticated || hasPublicDriveAccess`) is `true`, demo tracks (`isDemo: true`) are strictly blocked from display (`currentTrackList`), selection (`handleSelectTrack`), toggling (`handleTogglePlay`), and `MiniPlayerBar` rendering.
3. **Unused Components in `src/components/`:**
   `AudioPlayer.jsx`, `ExploreView.jsx`, and `QuoteContainer.jsx` are not imported anywhere in `App.jsx`. The active `'explore'` tab renders `<TrackList />` directly rather than `ExploreView`.
4. **MediaSession Next/Previous Ignore Shuffle State:**
   In `useAudioPlayback.js`, the `previoustrack` and `nexttrack` MediaSession handlers invoke `onPreviousTrack()` / `onNextTrack()` without arguments, so `isShuffleMode` defaults to `false` for hardware/lock-screen skips (unlike `HeroPlayer` UI buttons and `handleTrackEnded`, which pass `isShuffle`).
5. **Local Demo Audio Asset:**
   All 9 entries in `DEFAULT_DEMO_TRACKS` (`src/utils/demoTracks.js`) share `src: '/demo-better-days.wav'` and `cover: '/music-icon.png'`.
