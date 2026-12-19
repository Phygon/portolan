# portolan

Browser-only map viewer for the play-by-email game **Eressea**: drop a computer
report (`.cr`) into the page, it is parsed in the browser (Web Worker, nothing
leaves your machine) and drawn as a hex map coloured by region terrain.

_Portolan_ meint die mittelalterlichen Seebücher des Mittelmeerraums
(_portolani_: Küsten, Häfen, Entfernungen); nach ihnen heißen die
**Portolankarten**, die man daneben benutzte — genaue Küsten, Namen senkrecht zur
Küste, ein Netz aus Peilungen, leeres Binnenland. Dieselbe Geste wie diese Karte.
Eigenes Projekt; CsMapFx ist nur die Format-Referenz, kein Fork.

Status: MVP skeleton — parser, geometry, canvas renderer with the CsMapFx region
graphics, pan/zoom, hover/click inspect, name search, legend, plane selector, island labels,
and hovering a region marks its whole island. Format and hex math are ported
from CsMapFx.

## use

```
npm install
npm run dev        # http://localhost:5001
```

Open the page, pick a `.cr` file or drag one onto the map. Until one is loaded, a
faint generated island sits behind the drop hint as a placeholder
(`src/assets/ghost-map.svg`, built by `npm run ghost`).
Drag to pan, wheel to zoom, click a hex to inspect it, the _ganze Karte_ icon to recenter.
Hovering any region outlines the island it belongs to (a click keeps that mark
while the pointer is elsewhere). `Insel-Markierung` switches that outline off,
`Inseln` switches island names off, `Terrain-Bilder` switches the region graphics
off (flat terrain colours instead). The three checkboxes are remembered across
reloads (`localStorage`, key `portolan.view.v1`). In the sidebar, the **Terrain** heading
(the last block, behind the region detail) folds the legend away, and so does the app
remember (`terrainOpen` in the same key). The prompt box at the bottom of the map searches by name: a leading `/` (or a `/name` token inside a route line) finds any named region or island — umlaut- and typo-tolerant, Enter appends the route leg and Shift+Enter jumps to it and the map flies there. The
**Insel** field in the sidebar shows the name of that
region's island and can be edited: the disk button at the end of the field (or Enter)
renames the whole landmass on the map
and remembers it for this map (`localStorage`, key `portolan.island-names.v2`, keyed by
the island's anchor hex plus its plane, `<x>,<y>,<plane>`); an empty field hands the island
back to the name the report
carries. The names belong to the opened map: another `.cr` clears them, and so does
`Karte verwerfen`. The `.cr` file itself is never changed.

The opened map is remembered: reopening the page re-parses the last report and puts
the plane, the zoom and the pan back where they were (`localStorage`, keys
`portolan.report.v1` for the deflated report and `portolan.session.v1` for the view).
A whole-map report is ~7 MB and packs to ~2 MB, so a map that does not fit in storage is
simply not remembered — the status line says so. `Karte verwerfen` in the header throws
the opened map out of the viewer _and_ out of storage, so the next visit starts empty. Below 12 px per hex the region
graphics fall back to the pre-baked overview: tiles would only be a few pixels
wide there. While a report is read, parsed and drawn a
spinner with the current stage covers the map. Hovering the name in the header (or
focusing it with Tab) opens a short note on what portolan charts are.

**Export** sits under the island field. **Als .cr** gives the report back with the typed
island names written into it: `"Gresberg";Insel` in every REGION block of that island, in
the encoding the file came in (same `charset` tag, same line endings, other blocks
untouched); without any renamed island the file is byte-for-byte the one that was opened.
**Als PNG** paints a picture of the window chosen next to it — _ganze Karte_ (the whole
plane on screen, up to 25 megapixels: the 148,518-region map comes out 4975 × 5024 px),
_Ansicht_ (the map exactly as it looks, device pixels included), or _gewählte Insel_ (that
island alone at 64 px per hex, with its coastline marked). The size is shown before making
the file, and both are downloads: nothing in the browser or in the opened file is
overwritten.

## develop

```
npm run test        # parser, hex geometry, island and export tests (vitest)
npm run test:real   # parse the real reports in test/fixtures/real/ (gitignored, not public data)
npm run typecheck   # tsc --noEmit
npm run build       # static bundle in dist/
npm run inspect -- <file.cr>            # parser summary on the command line
npm run render -- --file <cr> --island 0,0 --rings 3 --out renders/w.svg   # SVG of a map window
npm run render -- --file <cr> --window -4,-4,5,5 --mark 0,0                # SVG with the hover mark
npm run island -- --algo grow --seed 1234 --cells 300 --sea 6   # a random island as .cr
npm run ghost    # rebuild the placeholder map fragment from its fixed seed
npm run colors   # print TERRAIN_COLORS, measured from the terrain tiles
```

Format grammar, terrain names, coordinate math and the open decisions are in
[DESIGN.md](DESIGN.md).

## deploy

`.github/workflows/pages.yml` builds on every push to `master` and hands `dist/`
to GitHub Pages; once under **Settings → Pages → Source: GitHub Actions** nothing
else has to be pushed. No `gh-pages` branch, no `.nojekyll` (Pages does not run
Jekyll for an Actions deployment), and each run appears under Settings → Pages →
Deployments, where an earlier version can be rolled back. `base: './'` in
`vite.config.ts` is what makes the built site work under `/portolan/`. The real
reports stay out of CI: `test/fixtures/real/` is gitignored and the tests that
read it skip when the folder is empty.

## Lizenz

ISC ([LICENSE](LICENSE)). [NOTICE](NOTICE) listet das Fremdmaterial und die
Herkunft.

## Bild und Text im Header

Der Infokasten am Namen zitiert den Leitabsatz des Wikipedia-Artikels
[Portolankarte](https://de.wikipedia.org/wiki/Portolankarte) (CC BY-SA 4.0) und
zeigt dessen erstes Bild: eine Portolankarte von Mittelmeer und Schwarzem Meer,
wahrscheinlich Genua, zwischen 1320 und 1350
([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Mediterranean_chart_fourteenth_century2.jpg),
gemeinfrei, Kredit Library of Congress), lokal als `public/portolan-chart.jpg`.
