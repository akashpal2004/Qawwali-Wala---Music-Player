# Music Zone — Google Drive Music Player

A client-side **React 19 + Vite 8** Progressive Web App (PWA) for streaming Sufi & Qawwali audio libraries directly from **Google Drive**—supporting public Drive folders out of the box with zero login or API keys via a built-in proxy, plus optional Google API key and OAuth 2.0 support for private folders.

## Documentation

- **[System Architecture & Design](docs/ARCHITECTURE.md)** — Tech stack, directory/module map, state & `localStorage` schema, 3-tier Drive access (zero-key public proxy, API key, optional OAuth), blob cache lifecycle, interruption recovery, and known implementation quirks.
- **[Features & Implementation Guide](docs/FEATURES.md)** — Feature-by-feature breakdown mapping every capability to its exact files, hooks, components, services, and browser APIs.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Optional environment variables (`.env`):**
   Public Google Drive folders (including the default `VITE_FOLDER_ID` fallback) work immediately with **no `.env` file required**. To customize the folder or enable direct Drive v3 / private-folder OAuth access, copy `.env.example` to `.env`:
   ```env
   # Optional: Google Cloud API Key for direct Drive v3 requests on public folders
   VITE_GOOGLE_API_KEY=your_google_drive_api_key

   # Optional: OAuth 2.0 Web Client ID (allows users to log in for private Drive folders)
   VITE_GOOGLE_CLIENT_ID=your_oauth_client_id.apps.googleusercontent.com

   # Optional: Default Google Drive Folder ID containing your audio files
   VITE_FOLDER_ID=your_google_drive_folder_id
   ```
   > For optional OAuth login, add `http://localhost:5173` to your Google Cloud OAuth 2.0 Web Client's Authorized JavaScript Origins. `vite.config.js` enforces `port: 5173` with `strictPort: true`.
3. **Run development server:**
   ```bash
   npm run dev
   ```
4. **Lint & build:**
   ```bash
   npm run lint
   npm run build
   ```
