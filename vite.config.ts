import tailwindcss from '@tailwindcss/vite';
// vitest/config re-exportiert vite's defineConfig und bringt die Typen für das `test`-Feld mit.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  build: { target: 'es2022' },
  server: { port: 5001, host: true },
  // e2e/ gehört zu Playwright (npm run test:e2e), nicht Vitest.
  test: { exclude: ['e2e/**'] },
});
