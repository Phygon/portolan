import { execFileSync } from 'node:child_process';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
// vitest/config re-exportiert vite's defineConfig und bringt die Typen für das `test`-Feld mit.
import { defineConfig } from 'vitest/config';

/**
 * Build-Stempel (SHA + Datum), der im Info-Card unten angezeigt wird.
 * In GitHub Actions kommt die SHA aus `GITHUB_SHA` (die ersten 7 Zeichen
 * stimmen mit `git rev-parse --short` überein); lokal wird git befragt.
 * Ohne git und ohne CI: „dev“.
 */
function buildInfo(): { sha: string; date: string } {
  let sha = (process.env['GITHUB_SHA'] ?? '').slice(0, 7);
  if (!sha) {
    try {
      sha = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .toString()
        .trim();
    } catch {
      sha = 'dev';
    }
  }
  const date = process.env['GIT_DATE'] ?? new Date().toISOString().slice(0, 10);
  return { sha, date };
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    // Offline-App: der Build precacht die komplette App-Shell (JS/CSS/HTML,
    // Terrain-PNGs, Karte), danach läuft alles ohne Netzwerk. Das Register-Script
    // wird nur in den Build injiziert; im Dev bleibt der Service Worker aus.
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'portolan-chart.jpg'],
      manifest: {
        name: 'portolan — Eressea-Kartenansicht',
        short_name: 'portolan',
        description:
          'Browser-only Eressea-Kartenansicht: CR-Datei ablegen, Karte sehen. Die Daten verlassen den Browser nie.',
        lang: 'de',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        background_color: '#17120d',
        theme_color: '#17120d',
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,woff2}'],
        // Ohne navigateFallback erzeugt Workbox keinen fetch-Handler — und
        // Chrome verlangt genau einen für die Installierbarkeit. Dazu ist der
        // Fallback der Offline-Navigation (Reload ohne Netz zeigt die App).
        navigateFallback: 'index.html',
      },
    }),
  ],
  build: { target: 'es2022' },
  server: {
    port: 5001,
    host: true,
    allowedHosts: ['.local'],
    // Den App-Einstieg vortransformieren, damit der erste Browser-Request
    // nicht den kompletten Cold-Start-Transformations-Wasserfall bezahlt.
    warmup: { clientFiles: ['./src/main.tsx'] },
  },
  // e2e/ gehört zu Playwright (npm run test:e2e), nicht Vitest. Vitest 5 ersetzt
  // damit die Default-Excludes, also sind die hier mitgelistet.
  test: {
    exclude: [
      'e2e/**',
      '**/node_modules/**',
      '**/dist/**',
      '.{pnpm-store,cache}/**',
    ],
  },
  define: {
    __BUILD__: JSON.stringify(buildInfo()),
  },
});
