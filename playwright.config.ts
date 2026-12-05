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
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
