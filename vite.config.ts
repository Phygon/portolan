import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [tailwindcss()],
  build: { target: 'es2022' },
  server: { port: 5001, host: true },
  // e2e/ gehört zu Playwright (npm run test:e2e), nicht Vitest.
  test: { exclude: ['e2e/**'] },
});
