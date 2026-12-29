# portolan

Browser-only map viewer for the play-by-email game **Eressea**: drop a computer
report (`.cr`) into the page, it is parsed in the browser (Web Worker, nothing
leaves your machine) and drawn as a hex map coloured by region terrain.

_Portolan_ meint die mittelalterlichen Seebücher des Mittelmeerraums
(_portolani_: Küsten, Häfen, Entfernungen); nach ihnen heißen die
**Portolankarten**, die man daneben benutzte — genaue Küsten, Namen senkrecht zur
Küste, ein Netz aus Peilungen, leeres Binnenland. Dieselbe Geste wie diese Karte.
Eigenes Projekt; CsMapFx ist nur die Format-Referenz, kein Fork.

Your reports, names, zones and pins stay in this browser. The app is installable
and runs offline after the first visit. Format and hex math are ported from
CsMapFx; [CHANGELOG.md](CHANGELOG.md) lists what changed (in German, like the UI).

## use

```
npm install
npm run dev        # http://localhost:5001
```

Open the page, then pick a `.cr` file with **Öffnen** or drag one onto the map.

### Map

- Drag to pan, wheel to zoom, click a hex to see its details, right-click it to
  copy coordinates, name, terrain or island.
- **Karten** lists the remembered maps: switch between them, close the open one,
  or delete one from the browser. Reopening the page brings back the last map,
  plane, zoom and pan.
- **Ansicht** picks one of three map styles (plain colours, classic graphics,
  sea chart), shows a coordinate ruler and switches animations, water shading, names,
  coordinates, the island highlight, the shipping overlays (harbours,
  lighthouses, ships, landing, lighthouse radius) and your zones and pins.
- The sidebar has a minimap (which can be popped out into its own window where
  Document Picture-in-Picture is supported), the
  island name, export, region details and a terrain count.
- The **Insel** field renames a whole landmass. The name is kept for this map
  and written into the `.cr` export; your file is never changed.

### Tools

- **Zonen:** click for one hex, drag for a radius; move a zone by its centre hex,
  resize it at the handle on its edge.
- **Pins:** labelled points.
- **Auswahl:** click or drag to mark regions; grow or invert the selection, turn
  it into a zone, or export it as PNG. It is not saved.

`Esc` or a right-click leaves a tool.

### Prompt box

The box at the bottom of the map takes a search, a route or a formula.

| input                            | effect                                                                                                        |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `/name`                          | find a region or island (umlaut- and typo-tolerant); `Enter` appends the way there, `Shift+Enter` jumps to it |
| `ROUTE O O NW` or `NACH …`       | draw a route from the selected hex; `PAUSE` marks the end of a turn                                           |
| `17*3`, `ans*2`, `REGION.Bauern` | calculate, also with values of the selected region                                                            |
| `$`                              | list variables and functions                                                                                  |

`Ctrl+F` focuses the box, `Ctrl+/` starts a search (`⌘` on macOS). With a hex
selected, holding `Shift` previews the way to the hovered one and `Shift+click`
appends it to the route; add `Alt` to go by sea. `Enter` keeps a result, `↑`/`↓`
walk through earlier lines.

### Export

- **Als CR** returns the report with your island names in it, in its original
  encoding. Without renamed islands it is byte-for-byte the file you opened.
- **Als PNG** paints the whole plane, the current view, the selected island or the
  marked regions, with a choice of zoom, background and labels. The size is shown
  before the file is made.

## develop

```
npm run test        # unit tests (vitest)
npm run test:e2e    # browser tests (Playwright; once: npx playwright install chromium)
npm run check       # Biome lint and format check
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
