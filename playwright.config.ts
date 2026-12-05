import { defineConfig } from '@playwright/test';

// Ein einziger Chromium-Lauf reicht: die App ist eine statische Seite.
// Eigener fester Port (strictPort), damit ein laufender Dev-Server auf 5001
// oder ein hängender Prozess die Tests nie blockiert.
const PORT = 59173;

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  webServer: {
    // --bypass-lock: Vite 8 verweigert einen zweiten Dev-Server, während
    // einer läuft (command-lock) — für die Tests ist das egal.
    command: `npm run dev -- --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
