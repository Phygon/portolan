import { defineConfig } from '@playwright/test';

// Ein einziger Chromium-Lauf reicht: die App ist eine statische Seite.
// Eigener fester Port (strictPort), damit ein laufender Dev-Server auf 5001
// oder ein hängender Prozess die Tests nie blockiert.
const PORT = 59173;

export default defineConfig({
  testDir: './e2e',
  // jeder Test hat seinen eigenen Browser-Kontext, also auch eigene Daten
  fullyParallel: true,
  workers: 4,
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  webServer: {
    // gegen den Build: deutlich schneller als der Dev-Server, und getestet
    // wird, was ausgeliefert wird. Nie wiederverwenden — ein liegengebliebener
    // Preview-Server zeigte einen alten Stand.
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
