# portolan

Browser-only map viewer for the play-by-email game **Eressea**: drop a computer
report (`.cr`) into the page, it is parsed in the browser (Web Worker, nothing
leaves your machine) and drawn as a hex map coloured by region terrain.

*Portolan* meint die mittelalterlichen Seebücher des Mittelmeerraums
(*portolani*: Küsten, Häfen, Entfernungen); nach ihnen heißen die
**Portolankarten**, die man daneben benutzte — genaue Küsten, Namen senkrecht zur
Küste, ein Netz aus Peilungen, leeres Binnenland. Dieselbe Geste wie diese Karte.
Eigenes Projekt; CsMapFx ist nur die Format-Referenz, kein Fork.

Status: MVP skeleton — parser, geometry, canvas renderer with the CsMapFx region
graphics, pan/zoom, hover/click inspect, legend, plane selector, island labels,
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
Drag to pan, wheel to zoom, click a hex to inspect it, `fit` to recenter.
Hovering any region outlines the island it belongs to (a click keeps that mark
while the pointer is elsewhere). `Insel-Markierung` switches that outline off,
`Inseln` switches island names off, `Terrain-Bilder` switches the region graphics
off (flat terrain colours instead). The three checkboxes are remembered across
reloads (`localStorage`, key `portolan.view.v1`). Below 12 px per hex the region
graphics fall back to the pre-baked overview: tiles would only be a few pixels
wide there. While a report is read, parsed and drawn a
spinner with the current stage covers the map. Hovering the name in the header (or
focusing it with Tab) opens a short note on what portolan charts are.

## develop

```
npm run test        # parser + hex geometry tests (vitest)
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
