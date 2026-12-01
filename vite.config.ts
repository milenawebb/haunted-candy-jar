import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    ...(process.env.VITEST
      ? []
      : [
          VitePWA({
            registerType: 'autoUpdate',
            injectRegister: 'script-defer',
            strategies: 'generateSW',
            devOptions: { enabled: false },
            includeAssets: [],
            workbox: {
              globPatterns: ['**/*.{js,css,html,woff2,png,txt}'],
              maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
              navigateFallback: '/index.html',
              navigateFallbackDenylist: [/^\/api\//],
              runtimeCaching: [{ urlPattern: ({ url }) => url.pathname.startsWith('/api/'), handler: 'NetworkOnly' }],
              cleanupOutdatedCaches: true,
              // A new build takes over at once instead of waiting for every tab to close,
              // so visitors never stay on an old version (see src/utils/serviceWorkerUpdate.ts).
              skipWaiting: true,
              clientsClaim: true,
            },
            manifest: {
              name: 'Haunted Candy Jar',
              short_name: 'Candy Jar',
              description: 'A CRM that haunts you. People and tasks are candies in a haunted jar that turn spooky when you forget them.',
              display: 'standalone',
              start_url: '/',
              scope: '/',
              theme_color: '#1a0a2e',
              background_color: '#0d0514',
              orientation: 'any',
              icons: [
                { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
                { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
                { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
              ],
            },
          }),
        ]),
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    passWithNoTests: true,
  },
})
