import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Precache only the app shell + icons (NOT the large PDFs/images in public/).
      includeAssets: [
        'apple-touch-icon.png',
        'rockwell_icon_192.png',
        'rockwell_icon_512.png',
        'rockwell_icon_maskable_512.png',
        'rockwell_icon.svg',
      ],
      manifest: {
        name: 'Rockota',
        short_name: 'Rockota',
        description: 'Rockota — tasks, schedule, and calendar',
        theme_color: '#008080',
        background_color: '#ffffff',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/m',
        scope: '/',
        icons: [
          { src: '/rockwell_icon_192.png', sizes: '192x192', type: 'ima ge/png', purpose: 'any' },
          { src: '/rockwell_icon_512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/rockwell_icon_maskable_512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Shell only — keeps the precache small and fast.
        globPatterns: ['**/*.{js,css,html}'],
        // Main bundle is >2 MiB (CodeMirror + KaTeX + markdown); raise the
        // precache ceiling so the PWA service-worker build doesn't fail.
        maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
        navigateFallback: '/index.html',
        // Live data from the backend: network-first so tasks/schedule/calendar are fresh,
        // with a short cache fallback if offline.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.origin === 'https://rockota-backend.onrender.com',
            handler: 'NetworkFirst',
            options: {
              cacheName: 'rockota-api',
              networkTimeoutSeconds: 10,
              expiration: { maxEntries: 120, maxAgeSeconds: 60 * 60 * 24 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
})
