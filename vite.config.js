import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { handleDriveFolderRequest, handleDriveStreamRequest } from './api/_publicDrive.js'

function publicDriveProxyPlugin() {
  const attachMiddleware = (middlewares) => {
    middlewares.use('/api/drive-folder', (req, res) => {
      handleDriveFolderRequest(req, res);
    });
    middlewares.use('/api/drive-stream', (req, res) => {
      handleDriveStreamRequest(req, res);
    });
  };

  return {
    name: 'public-drive-proxy',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    publicDriveProxyPlugin(),
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'pwa-192x192.png', 'pwa-512x512.png', 'music-icon.png'],
      manifest: {
        name: 'Music Zone',
        short_name: 'Music Zone',
        description: 'Stream and organize your Google Drive music libraries',
        theme_color: '#06030D',
        background_color: '#06030D',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        orientation: 'portrait',
        icons: [
          {
            src: '/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp,jpg,woff,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true, // Guarantees http://localhost:5173 for Google OAuth origin whitelist
    allowedHosts: true, // Disables Vite host checks and allows all incoming tunnel/domain requests
  },
})
