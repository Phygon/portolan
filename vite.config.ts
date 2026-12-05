import tailwindcss from '@tailwindcss/vite';
import { execFileSync } from 'node:child_process';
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
  plugins: [tailwindcss()],
  build: { target: 'es2022' },
  server: { port: 5001, host: true },
  // e2e/ gehört zu Playwright (npm run test:e2e), nicht Vitest.
  test: { exclude: ['e2e/**'] },
  define: {
    __BUILD__: JSON.stringify(buildInfo()),
  },
});