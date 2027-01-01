# Instructions for AI agents

## What this project is

Browser-only Eressea map viewer. Stack (decided 2026-12-03): **Vite +
TypeScript + Canvas 2D**, UI-Shell in React 19 mit Base UI und Jotai
(decided 2026-12-29, `DESIGN.md`), Vitest for tests, Tailwind v4 for
styles (new styles go into Tailwind utilities), Biome for lint/format,
Playwright for e2e tests, Lucide for UI icons, PWA (vite-plugin-pwa:
the build precaches the whole app shell, so it runs offline). No backend — the
CR never leaves the browser. Sprache: UI-Texte und Commit-Meldungen auf
Deutsch; Code und Kommentare dürfen gemischt sein.

## Hard constraints

- **No server, no uploads.** Any feature needing a backend is out of scope unless
  the user reopens that decision.
- Keep `src/cr/` and `src/render/hex.ts` free of DOM/canvas dependencies: they are
  pure and unit-tested, and they are the ported part of CsMapFx. Do not "simplify"
  the CR grammar or the hex math without updating `DESIGN.md` — both were verified
  against the original C++ and against real report data.
- Do not commit someone else's report data. Real CR fixtures go in
  `test/fixtures/real/` (gitignored).
- Map rendering is imperative canvas code on purpose; React owns the shell and
  sidebar, not the canvas paint loop.

## Read first

`DESIGN.md` — CR grammar, encoding rules (UTF-8 BOM / `charset` tag /
ISO-8859-15), terrain name table, hex geometry constants, layout, open decisions.

Änderst du dokumentiertes Verhalten, aktualisiere die passende §-Sektion in
derselben Änderung; Produktentscheidungen tragen ein Datum (Muster der
§10–§12).

Reference implementation for the format: `github.com/Phygon/csmapfx` (C++, Fox
Toolkit). Its `datafile.cpp` (`datakey::parse`, `datablock::parse`,
`parseTerrain`) and `map.cpp` (hex coordinate math) are the spec we follow.

## Commands

`npm run dev` · `npm run test` · `npm run test:e2e` · `npm run typecheck` · `npm run check` (Biome) · `npm run build`

Vor dem Abgeben von Code-Änderungen müssen `typecheck`, `check` und `test` grün
sein (`build` zusätzlich bei App-Shell-/PWA-Änderungen). E2E: nur die Specs, die
die Änderung berührt (`npx playwright test <name>`), auch vor einem Commit. Den
vollen Lauf nie von sich aus starten — nur auf Anfrage oder vor einem Deployment
(Push auf `master`), dann im Hintergrund (decided 2026-12-31).

`check` meldet nur, er repariert nicht — Format-Fixing:
`npx biome check --write <Dateien>`.

`npm run test:e2e` baut und startet `vite preview` auf Port 59173
(`--strictPort`) — damit ein laufender Dev-Server auf 5001 die Tests nie
blockiert. React-Entwicklungswarnungen sieht man so nur im Dev-Server.
Chromium muss einmal installiert sein: `npx playwright install chromium`.

PWA: der Service Worker (`dist/sw.js`) entsteht nur im Build — im Dev-Server
läuft bewusst kein SW (keine alten Caches beim Entwickeln). Die e2e-Tests
laufen gegen den Build, jeder Test in einem frischen Browser-Kontext.
Manifest-Icons (`public/pwa-192.png`, `pwa-512.png`) stammen aus
`favicon.svg` (inkscape); nach Icon-Änderungen neu rastern.

## Code-Graph

`graphify query "<question>"`, `graphify explain "<symbol>"` und `graphify affected "<symbol>"` antworten aus einem
Code-Index in `graphify-out/` (nicht in Git). Führe `graphify update .` aus, wenn sich der Code geändert hat.

## Commits

Deutsch, nach den üblichen Git-Vorschlägen — gilt für neue Commits; die
bestehende Historie wird nur auf ausdrücklichen Wunsch umgeschrieben:

- Titel im **Imperativ** (deutsch: „Füge … hinzu", „Korrigiere …"), maximal
  **50 Zeichen**, **kein Punkt** am Ende.
- Freies Themen-Präfix dahinter ist erlaubt, aber nicht Pflicht
  (`Benutzer-Zonen: …`).
- Body nach einer Leerzeile, **bei 72 Zeichen** umgebrochen: was sich ändert
  und **warum** (nicht wie — das steht im Code). Testzahlen nur wenn
  relevant. Keine Issue-/PR-Referenzen im Text.
- Ein Thema pro Commit; mehrere verwandte Themen gehen in einen Commit, wenn
  sich ihre Hunks berühren (dann darf der Titel länger werden — die 50 sind
  ein Soft-Limit).
