import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const CANONICAL_UPDATE_URL = 'https://officecontent.netlify.app/';
const APP_VERSION = '1.0.0';
const APP_BUILD_ID = new Date().toISOString().replace(/[:.]/g, '-');

export default defineConfig(() => {
  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
      __APP_BUILD_ID__: JSON.stringify(APP_BUILD_ID),
      __CANONICAL_UPDATE_URL__: JSON.stringify(CANONICAL_UPDATE_URL),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeAssets: [
          'icon.svg',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'version.json',
        ],
        manifest: {
          id: '/',
          name: 'Kantor AI 3D — Studio Agen Otonom',
          short_name: 'Kantor AI',
          description:
            'Simulasi kantor agen AI 3 lantai interaktif dengan alur produksi YouTube otomatis untuk PC dan Android.',
          theme_color: '#0f172a',
          background_color: '#dce5ec',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['productivity', 'utilities'],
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
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          navigateFallbackDenylist: [/^\/api\//, /^\/version\.json$/],
          runtimeCaching: [
            {
              urlPattern: /\/version\.json$/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Stamps dist/version.json on every production build so installed PC & Android
      // PWAs detect new Netlify deployments at https://officecontent.netlify.app/.
      {
        name: 'stamp-build-version',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          if (fs.existsSync(distDir)) {
            const payload = {
              version: APP_VERSION,
              buildId: APP_BUILD_ID,
              updateUrl: CANONICAL_UPDATE_URL,
              builtAt: new Date().toISOString(),
            };
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify(payload, null, 2) + '\n',
              'utf-8'
            );
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Vite HMR is a development-only channel. Never advertise a local reload
      // WebSocket from a production/Netlify build; Firestore remains responsible
      // for application data synchronization.
      hmr: process.env.NODE_ENV !== 'production' && process.env.DISABLE_HMR !== 'true',
      // Also stop the dev file watcher when running in production.
      watch:
        process.env.NODE_ENV === 'production' || process.env.DISABLE_HMR === 'true'
          ? null
          : {},
    },
  };
});
