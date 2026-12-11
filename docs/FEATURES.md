# Features & Implementation Guide — Music Zone

This document maps every user-facing and system-level feature of **Music Zone** to its exact implementation across components, hooks, services, utilities, and browser APIs.

---

## Feature Index

1. [Guest Demo Mode vs. Google Drive Mode](#1-guest-demo-mode-vs-google-drive-mode)
2. [Google Drive OAuth 2.0 Authentication & Session Persistence](#2-google-drive-oauth-20-authentication--session-persistence)
3. [Google Drive Folder Scanning & Multi-Location Management](#3-google-drive-folder-scanning--multi-location-management)
4. [Filename Metadata Parsing](#4-filename-metadata-parsing)
5. [Audio Streaming, Background Preloading & Blob Cache](#5-audio-streaming-background-preloading--blob-cache)
6. [Audio Playback Controls, Shuffle, Repeat & Scrubbing](#6-audio-playback-controls-shuffle-repeat--scrubbing)
7. [Mobile Call Interruption Recovery & OS Media Controls](#7-mobile-call-interruption-recovery--os-media-controls)
8. [Library Search, Category Filtering & Sorting](#8-library-search-category-filtering--sorting)
9. [Favorites (Like / Heart) Persistence](#9-favorites-like--heart-persistence)
10. [Poetic Jaun Elia Shayari Display & Rotation](#10-poetic-jaun-elia-shayari-display--rotation)
11. [Responsive Views, Navigation & Floating Mini-Player](#11-responsive-views-navigation--floating-mini-player)
12. [Progressive Web App (PWA) & Offline Asset Caching](#12-progressive-web-app-pwa--offline-asset-caching)

---

## 1. Guest Demo Mode vs. Google Drive Mode

### Behavior
- By default, a configured Drive folder ID (`VITE_FOLDER_ID` or the built-in fallback `'1nx4Kh9RYMbz-oveDzui8k74t0NrjAK3w'`) activates Google Drive mode automatically without login or API keys.
- `DEFAULT_DEMO_TRACKS` is used only when `isDriveActive` is `false` (no OAuth session, no `VITE_GOOGLE_API_KEY`, and no `activeFolderId`).
- Whenever `isDriveActive` is `true`, demo tracks are hidden and blocked from playback; only tracks from the active Google Drive folder are displayed and playable.

### Implementation
- **Demo Catalog:** `DEFAULT_DEMO_TRACKS` in [src/utils/demoTracks.js](../src/utils/demoTracks.js) defines 9 tracks (`id` prefixed with `demo-`), all referencing `/demo-better-days.wav` and `/nusrat-all-songs.jpg`.
- **Track List Switching (`App.jsx`):** `currentTrackList` (`useMemo`) returns `driveTracks` when `isDriveActive` is `true`, otherwise `DEFAULT_DEMO_TRACKS`.
- **Demo Guardrails:**
  - `handleSelectTrack` (`App.jsx`): If `isDriveActive && track.isDemo`, logs a warning, clears `audioSrc`, and aborts.
  - `handleTogglePlay` (`App.jsx`): Returns early if `isDriveActive && activeTrack?.isDemo`.
  - `MiniPlayerBar.jsx`: Receives `isAuthenticated={isDriveActive}` and returns `null` if `isAuthenticated && activeTrack.isDemo`.
  - Drive sync effect (`App.jsx`): On `isDriveActive` transition to `true` (or `isAuthenticated` / `activeFolderId` change), clears any active demo track/stream and triggers `loadFolderTracks()`. On transition to `false`, clears `driveTracks` and audio cache and restores `DEFAULT_DEMO_TRACKS[0]`.

---

## 2. Zero-Key Public Drive Proxy, Optional API Key & Optional Google OAuth 2.0

### Behavior
- **Out-of-the-Box No-Login Playback (Public Proxy):** Opening the app immediately scans the configured public Google Drive folder (`"Anyone with the link"`) via `/api/drive-folder` and streams audio via `/api/drive-stream`—requiring **no login and no `.env` keys**.
- **Optional API Key Mode:** When `VITE_GOOGLE_API_KEY` is set, the browser calls Google Drive REST API v3 directly with `?key=...` instead of the proxy.
- **Optional Private Folder Access (OAuth 2.0):** Users can click `"Connect Google Drive"` in the Profile dropdown (`Navbar`) to authenticate via popup (`drive.readonly` scope) for accessing private Drive folders.
- Sessions survive page reloads without re-prompting, and OAuth access tokens automatically renew in the background before expiration.

### Implementation
- **Same-Origin Public Proxy ([api/_publicDrive.js](../api/_publicDrive.js), [api/drive-folder.js](../api/drive-folder.js), [api/drive-stream.js](../api/drive-stream.js), [vite.config.js](../vite.config.js)):**
  - `vite.config.js` (`publicDriveProxyPlugin`) mounts `/api/drive-folder` and `/api/drive-stream` on Vite dev and preview servers; `api/drive-folder.js` and `api/drive-stream.js` expose the same handlers as Vercel serverless functions (`vercel.json` excludes `/api/` from SPA rewrites; Workbox sets `navigateFallbackDenylist: [/^\/api\//]`).
  - `fetchPublicFolderAudioFiles(folderId)` fetches `https://drive.google.com/embeddedfolderview?id=<folderId>`, parses `flip-entry` blocks (with HTML entity decoding and 1-level subfolder fallback up to 15 subfolders), and returns `{ files }`.
  - `streamPublicDriveFile(fileId, req, res)` validates `fileId`, forwards `Range` headers, handles Drive's large-file confirmation HTML form if encountered, and pipes the `audio/*` stream directly to the response.
- **Client Drive Request Router ([src/services/driveService.js](../src/services/driveService.js)):**
  - `normalizeDriveAuth(auth)` inspects `{ token, apiKey, usePublicProxy }` and selects OAuth `Bearer` token -> API key `?key=` -> `/api/drive-*` proxy in priority order.
  - `parseAudioFileMetadata` normalizes both ASCII `|` and fullwidth `｜` (`\uFF5C`) delimiters.
- **GIS Loader:** `<script src="https://accounts.google.com/gsi/client" async defer>` in [index.html](../index.html).
- **Auth Hook:** `useGoogleDriveAuth` in [src/hooks/useGoogleDriveAuth.js](../src/hooks/useGoogleDriveAuth.js):
  - Polls every `100ms` (max `10s`) for `window.google?.accounts?.oauth2`.
  - Initializes `window.google.accounts.oauth2.initTokenClient` with `client_id` (`import.meta.env.VITE_GOOGLE_CLIENT_ID`) and `scope: 'https://www.googleapis.com/auth/drive.readonly'` (silently skipped if `clientId` is unset until `login()` is invoked).
  - **Persistence:** Stores `qw_gdrive_access_token_v1`, `qw_gdrive_token_expires_at_v1`, and `qw_gdrive_is_connected_v1` in `localStorage`.
  - **Graceful Boot Restoration:** `getSavedAuthState()` considers a stored token valid if `expiresAt > Date.now() + 60000`. If `isConnected === true` but the token is expired/absent, it auto-triggers `requestAccessToken({ prompt: '' })` once GIS initializes.
  - **Manual Login Fallback:** `login()` attempts silent `prompt: ''`; if GIS returns `error === 'interaction_required'`, the callback retries with `prompt: 'consent'`.
  - **Proactive Refresh:** Schedules a `setTimeout` at `(tokenExpiresAt - Date.now()) - 5 * 60 * 1000` (clamped to `>= 10000ms`) to call `requestAccessToken({ prompt: '' })`.
  - **Logout:** `logout()` calls `window.google.accounts.oauth2.revoke(currentToken)`, clears all `qw_gdrive_*` keys, and `App.jsx`'s `handleLogout()` removes `qw_cached_drive_tracks_v1` and `qw_active_track_id_v1`, clears `audioPreloader` cache, and either re-scans with `apiKey` (if `HAS_PUBLIC_DRIVE_KEY`) or resets to `DEFAULT_DEMO_TRACKS[0]`.

---

## 3. Google Drive Folder Scanning & Multi-Location Management

### Behavior
- Users can store multiple Google Drive folder locations (by pasting either a full Drive folder URL or a raw folder ID), switch between them, add new ones, or delete locations (keeping at least 1).
- Switching folders or clicking Refresh scans the Drive folder for audio files—including one level of subfolders if the root contains none.

### Implementation
- **Folder State (`App.jsx`):**
  - `locations` persisted in `localStorage` under `sonic_drive_locations_v2`. Seeds two built-in libraries (`loc-evergreen` `"Evergreen"` using `'1JlFZ-fhyX84Y4n2Lix-2Ns925LqcWPYY'`, and `loc-default` `"Nusrat Saab"` using `VITE_FOLDER_ID || '1nx4Kh9RYMbz-oveDzui8k74t0NrjAK3w'`) and merges missing built-in folder IDs into existing saved lists.
  - `activeLocationId` persisted under `sonic_active_location_id_v2` (defaults to `'loc-evergreen'`).
- **URL/ID Extraction (`src/services/driveService.js`):**
  - `extractDriveFolderId(input)` parses `/folders/<ID>`, `?id=<ID>` / `&id=<ID>`, or strips query params from raw IDs.
- **Direct UI Folder Switcher & Inline Add Form (`src/components/TrackList.jsx`):**
  - `TrackList` is the single UI location for choosing and adding Drive folders: it renders `.qw-folder-bar` showing clickable folder pills for every saved folder (1 click switches `activeLocationId`, scans the folder, and starts playing its tracks).
  - Clicking **`Add Folder Link`** expands an inline form (`.qw-inline-add-folder`) in `TrackList` where users can paste any Google Drive folder link/ID (with optional name) and click **`Add & Play`** immediately.
  - `TrackList` also includes a **`Manage`** (`Settings2`) icon button to open `DriveLocationModal` for deleting or managing folders.
- **Modal UI (`src/components/DriveLocationModal.jsx`):**
  - Lists configured locations, highlights the active one, allows optional folder names (defaulting to `Drive Folder (<prefix>)`), prevents duplicate `folderId` entries, and prevents deleting the last remaining location (`locations.length > 1`). Adding a folder selects it and closes the modal.
- **Folder Scanning (`fetchDriveAudioFiles` in `src/services/driveService.js`):**
  - Queries `https://www.googleapis.com/drive/v3/files` with `q: "'<folderId>' in parents and trashed = false"`, `pageSize: 1000`, `orderBy: 'name'`, `supportsAllDrives: true`, `includeItemsFromAllDrives: true`.
  - Filters items where `file.mimeType?.startsWith('audio/')` or filename matches `/\.(mp3|wav|m4a|aac|ogg|flac|opus|wma|aiff)$/i`.
  - **Subfolder Fallback:** If 0 audio files exist directly in root, filters `application/vnd.google-apps.folder` items and scans up to **15** subfolders concurrently via `Promise.all`.
  - Maps HTTP `401`, `403`, and `404` into descriptive user-facing error messages.
- **Track Caching (`App.jsx`):**
  - Successful scans persist to `qw_cached_drive_tracks_v1` in `localStorage` for instant list rendering on subsequent page loads.

---

## 4. Filename Metadata Parsing

### Behavior
- Derives clean song titles and artist names from messy YouTube/Drive filenames (e.g., removing `[Official HD Video]`, `(Lyrics)`, `.mp3`) across pipe (`|`), dash (`-`, `–`, `—`), and inline artist formats.

### Implementation
- **`cleanTrackTitle(fileName)` & `parseAudioFileMetadata(fileName)` in [src/services/driveService.js](../src/services/driveService.js):**
  1. Strips extensions `.mp3`, `.wav`, `.ogg`, `.m4a`, `.aac`, `.flac`.
  2. Removes parenthetical/bracketed tags like `(Official Video)`, `[HQ]`, `(OSA Official HD Video)`, etc., and trailing phrases like `lyrics in description`, `complete full version`.
  3. Detects artist vs. song across 3 strategies (stripping leading 1–3 digit track numbers like `01 - CHAND.mp3` and promotional tags):
     - Pipe-separated (`|` and fullwidth `｜`)
     - Dash-separated (`-`, `–`, `—`)
     - Inline matching against `knownArtists` (`Ustad Nusrat Fateh Ali Khan`, `Nusrat Fateh Ali Khan`, `Sabri Brothers`, `Rahat Fateh Ali Khan`, `Abida Parveen`, `Amjad Sabri`, `Aziz Mian Qawwal`)
  4. Leaves `artist`, `album`, `genre`, `year`, and `duration` blank (`''` / `0`) when not present—never inventing default placeholders—and sets `title: songName` and `cover: '/music-icon.png'`. Once a track's `<audio>` metadata loads in `App.jsx`, its real `duration` is saved back to `driveTracks` and `localStorage`.

---

## 5. Audio Streaming, Background Preloading & Blob Cache

### Behavior
- Selecting a Drive track streams its binary audio securely with OAuth Bearer authentication.
- While a track plays, the next track in sequence (or the pre-selected next shuffle track) is automatically preloaded in the background so track transitions occur with zero network latency.

### Implementation
- **Binary Fetch (`streamTrackAudio` in `src/services/driveService.js`):**
  - Fetches `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media` with `Authorization: Bearer ${accessToken}`.
  - Converts response to `Blob` and returns `URL.createObjectURL(audioBlob)`.
- **Preloader & LRU Cache (`src/services/audioPreloader.js`):**
  - `audioCache` (`Map`): Stores `trackId -> { blobUrl, isDemo, timestamp }`. Max capacity `MAX_CACHED_TRACKS = 4`.
  - `inFlightRequests` (`Map`): Deduplicates concurrent `preloadTrack(track, token)` calls for the same `trackId`.
  - `getTrackAudioUrl(track, token)`: Checks `audioCache`, awaits `inFlightRequests` if already downloading, or triggers `preloadTrack()`.
  - `evictOldBlobs(keepTrackIds)`: When `audioCache.size > 4`, sorts non-protected entries by oldest `timestamp`, calls `revokeAudioStream(item.blobUrl)`, and deletes them.
  - `clearAudioCache()`: Revokes all cached blob URLs and clears both maps.
- **Background Preload Effect (`App.jsx`):**
  - Watches `[activeTrack, currentTrackList, isShuffle, token]`.
  - Determines `nextTrack` (sequential wrap-around or pre-chosen `upcomingShuffleTrackRef.current`).
  - Waits `750ms` via `setTimeout`, then invokes `preloadTrack(nextTrack, token)`.
- **Instant Switch (`handleSelectTrack` in `App.jsx`):**
  - First checks `getCachedBlobUrl(track.id)`; if present, sets `audioSrc` synchronously without setting `isStreamLoading`.
  - Also saves `track.id` to `qw_active_track_id_v1` in `localStorage` for non-demo tracks.

---

## 6. Audio Playback Controls, Shuffle, Repeat & Scrubbing

### Behavior
- Full transport controls: Play/Pause, Next, Previous, Shuffle toggle, Repeat cycle (`off` → `all` → `one` → `off`), interactive progress scrub bar, and volume slider with mute toggle.

### Implementation
- **HTML5 Audio Element (`App.jsx`):** Single `<audio ref={audioRef} preload="auto" />` wired to `onTimeUpdate`, `onLoadedMetadata`, `onWaiting`, `onPlaying`, `onPlay`, `onPause`, `onEnded`, and `onError`.
- **Playback Hook (`src/hooks/useAudioPlayback.js`):**
  - Automatically calls `audio.play()` whenever `audioSrc` changes (catching autoplay policy rejections gracefully).
  - **Seek Handling:** `isSeekingRef` prevents `onTimeUpdate` from overwriting the slider while the user drags (`onSeekStart` / `onSeekChange` / `onSeekEnd`). `seek(time)` commits `audio.currentTime = time`.
  - **Volume & Mute:** Defaults to `0.85`; `toggleMute()` remembers `prevVolume` and syncs `audio.volume = isMuted ? 0 : volume`.
  - **Repeat & End Behavior (`handleTrackEnded`):**
    - `repeatMode === 'one'`: resets `audio.currentTime = 0` and replays.
    - Otherwise calls `onNextTrack(isShuffle)`. Note: in `App.jsx`, `handleNextTrack` wraps around via `(currentIndex + 1) % currentTrackList.length`, so `off` and `all` behave identically on next-track wrap-around.
  - **Shuffle (`App.jsx`):** Both `handleNextTrack(true)` and `handlePreviousTrack(true)` pick a random track excluding `activeTrack.id`. `handleNextTrack(true)` consumes `upcomingShuffleTrackRef.current` first so it matches the preloaded blob.
- **UI Controls (`src/components/HeroPlayer.jsx`):**
  - Renders separate `.desktop-hero-player` (with hover volume slider popup `.qw-volume-popup`) and `.mobile-hero-player` layouts.
  - Displays animated 3-bar equalizers when playing and `Loader2` spinner during `isLoadingTracks || isStreamLoading || isBuffering`.

---

## 7. Mobile Call Interruption Recovery & OS Media Controls

### Behavior
- Displays track title, artist, album, and cover art on mobile lock screens, notification shades, and Bluetooth/car displays with working hardware Play/Pause/Next/Prev/Seek controls.
- Automatically resumes playback after incoming phone calls or external audio focus interruptions once focus is restored.

### Implementation (`src/hooks/useAudioPlayback.js`)
- **Audio Session API:** Sets `navigator.audioSession.type = 'playback'` on mount if supported.
- **Media Session API:**
  - Sets `new MediaMetadata({ title, artist, album, artwork })` whenever `activeTrack` changes, and updates `navigator.mediaSession.playbackState` (`'playing'` / `'paused'`).
  - Registers action handlers for `'play'`, `'pause'`, `'previoustrack'`, `'nexttrack'`, and `'seekto'`.
- **Interruption Tracking & Recovery:**
  - `userInitiatedPauseRef` is set `true` only on explicit user/MediaSession pause or empty `audioSrc`; set `false` on play.
  - `handleAudioPause`: If `!audio.ended && !userInitiatedPauseRef.current`, sets `wasInterruptedRef.current = true` and starts `startInterruptionRecovery()`.
  - `startInterruptionRecovery`: Polls `audio.play()` every `1500ms` up to `40` attempts (`60s`) until playback succeeds or user manually pauses.
  - `AudioContext` `statechange`: Creates an `AudioContext` (or `webkitAudioContext`) to detect WebKit/iOS `'interrupted'` state and resume when returning to `'running'` or `'suspended'`.
  - Event listeners on `visibilitychange` (`visible`), `window.focus`, `window.pageshow`, plus one-tap fallback on `pointerdown` and `keydown`.

---

## 8. Library Search & Sorting

### Behavior
- Real-time filtering by search query and sorting across the track list (with no hardcoded genre/artist category filter pills).

### Implementation
- **Search Input (`src/components/Navbar.jsx` -> `App.jsx` -> `src/components/TrackList.jsx`):**
  - Desktop search pill (`.qw-search-bar`) and mobile toggleable search bar (`.qw-mobile-search-bar`) update `searchQuery` in `App.jsx`. Focusing desktop search outside `'home'`/`'explore'` switches to `'home'`.
  - `TrackList.jsx` filters `tracks` case-insensitively across `t.title`, `t.artist`, `t.album`, and `t.name`.
- **Sorting (`TrackList.jsx`):**
  - Dropdown menu sets `sortBy` to `'default'`, `'title'` (`localeCompare`), `'artist'` (`localeCompare`), or `'duration'` (descending).
- **Row Actions & Context Menu (`TrackList.jsx`):**
  - Clicking a row (or pressing `Enter` / `Space`) plays/pauses if active, or selects the track.
  - Three-dot menu (`MoreVertical`) opens `.qw-track-popup-menu` with `Play Now`, `Add/Remove Favorite`, and file size (`track.formattedSize` if available).

---

## 9. Favorites (Like / Heart) Persistence

### Behavior
- Users can toggle favorite status on any track from `HeroPlayer`, `TrackList`, or `MiniPlayerBar`, and filter the library by `Favorites`.

### Implementation
- State `favorites` in `App.jsx` is a `Set` initialized from `localStorage.getItem('qawwali_favorites')` (defaulting to `new Set(['demo-tere-ishq'])`).
- `handleToggleFavorite(trackId)` creates a new `Set`, toggles membership, and serializes `[...next]` back to `localStorage`.

---

## 10. Hero Section & Minimal Playback Launcher

### Behavior
- `HeroPlayer.jsx` presents a focused midnight-violet hero (`Connect on Music Zone`) with a primary `Turn on` / `Turn off` playback toggle and overlaid transport bar (with the poetic quote stage and extra header auth controls removed).

### Implementation
- **UI (`src/components/HeroPlayer.jsx`):** Renders `/hero-apollo.jpg` with violet radial vignette gradients, centered headline/subtitle, `Turn on` / `Turn off` CTA wired to `onTogglePlay`, and `.desktop-hero-player` / `.mobile-hero-player` playback controls.
- *(Note: [src/components/QuoteContainer.jsx](../src/components/QuoteContainer.jsx) and [src/utils/quotes.js](../src/utils/quotes.js) remain in the codebase as unused legacy modules.)*

---

## 11. Responsive Views, Navigation & Floating Mini-Player

### Behavior
- `Navbar` switches between `Home`, `Explore`, and opens the `About` modal (`AboutModal.jsx`) or `Drive Folders` modal (`DriveLocationModal.jsx`).
- On `Home`, users see both `HeroPlayer` and `TrackList`. On `Explore`, `HeroPlayer` is hidden and a floating `MiniPlayerBar` remains docked at the bottom of the screen on desktop as well as mobile. Clicking `MiniPlayerBar` returns to `Home`.

### Implementation
- **`App.jsx`:**
  - `activeTab === 'home'` renders `<HeroPlayer />` + `<TrackList />`.
  - `activeTab === 'explore' || activeTab === 'library'` renders `<TrackList />` only (note: [src/components/ExploreView.jsx](../src/components/ExploreView.jsx) exists in the repo but is not currently wired to `'explore'`).
  - Passes `showOnDesktop={activeTab !== 'home'}` and `onMaximize={() => setActiveTab('home')}` to `<MiniPlayerBar />`.
- **CSS Breakpoints (`src/App.css`):**
  - `@media (min-width: 769px)`: `.qw-mobile-bottom-bar.qw-show-desktop` reveals the centered floating mini-player when away from `Home`.
  - `@media (max-width: 768px)`: Hides `.qw-nav-links`, `.qw-search-bar`, `.desktop-hero-player`, `.qw-row-album`, and `.qw-row-more`; shows `.qw-mobile-search-toggle`, `.mobile-hero-player`, and `.qw-mobile-bottom-bar`.

---

## 12. Progressive Web App (PWA) & Offline Asset Caching

### Behavior
- The application is installable on mobile and desktop browsers as a standalone portrait app (`Qawwali Wala Music Player` / `Qawwali Player`) and caches static assets for fast repeat loads.

### Implementation
- **Manifest & Workbox (`vite.config.js`):** Configured via `VitePWA` with `registerType: 'autoUpdate'`, `display: 'standalone'`, `orientation: 'portrait'`, `theme_color: '#000000'`, and `workbox.globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,jpg,woff,woff2}']`.
- **iOS Meta Tags (`index.html`):** Includes `apple-touch-icon`, `apple-mobile-web-app-capable`, `apple-mobile-web-app-status-bar-style` (`black-translucent`), and `apple-mobile-web-app-title`.
