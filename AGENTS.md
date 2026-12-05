# Instructions for AI agents

## What this project is

Browser-only Eressea map viewer. Stack (decided 2026-12-03): **Vite +
TypeScript + Canvas 2D, no UI framework**, Vitest for tests, Tailwind v4 for
styles (new styles go into Tailwind utilities), Biome for lint/format,
Playwright for the e2e smoke test, Lucide for UI icons. No backend — the CR
never leaves the browser.

## Hard constraints

- **No server, no uploads.** Any feature needing a backend is out of scope unless
  the user reopens that decision.
- Keep `src/cr/` and `src/render/hex.ts` free of DOM/canvas dependencies: they are
  pure and unit-tested, and they are the ported part of CsMapFx. Do not "simplify"
  the CR grammar or the hex math without updating `DESIGN.md` — both were verified
  against the original C++ and against real report data.
- Do not commit someone else's report data. Real CR fixtures go in
  `test/fixtures/real/` (gitignored).
- Rendering is imperative canvas code on purpose; do not add React/Vue/Svelte for
  sidebar work without asking.

## Read first

`DESIGN.md` — CR grammar, encoding rules (UTF-8 BOM / `charset` tag /
ISO-8859-15), terrain name table, hex geometry constants, layout, open decisions.

Reference implementation for the format: `github.com/Phygon/csmapfx` (C++, Fox
Toolkit). Its `datafile.cpp` (`datakey::parse`, `datablock::parse`,
`parseTerrain`) and `map.cpp` (hex coordinate math) are the spec we follow.

## Commands

`npm run dev` · `npm run test` · `npm run test:e2e` · `npm run typecheck` · `npm run check` (Biome) · `npm run build`

`npm run test:e2e` startet einen eigenen Vite auf Port 59173 (`--strictPort`) —
damit ein laufender Dev-Server auf 5001 die Tests nie blockiert. Chromium muss
einmal installiert sein: `npx playwright install chromium`.
