# portolan — design notes

Browser-only viewer for an Eressea computer report (CR): you pick or drop a `.cr`
file, it is parsed in the browser (Web Worker) and rendered as a hex map of
terrain types. Nothing is uploaded to a server; there is no backend.

Name: after the *portolani*, the medieval Mediterranean pilot books; the charts
used beside them carry the name (coastlines drawn accurately, coastal names written
perpendicular to the shore, a mesh of rhumb lines, empty interior). Independent project —
not a fork or a successor of CsMapFx, only its format reader's successor.

The reference implementation for the file format and the map geometry is
**CsMapFx** (`github.com/Phygon/csmapfx`, snapshot of `ennorehling/csmapfx` at
`19e1ed8`, 2020-10-24). We ported its grammar and coordinate math instead of
guessing.

## 1. CR grammar (as csmapfx reads it)

Line-oriented text. After optional indentation a line is one of:

| form | example | meaning |
| --- | --- | --- |
| block header | `REGION 3 7`, `UNIT 100`, `VERSION 69` | starts `A–Z`, no `"` in the line; text after the first space is the block's info string; `;` truncates the line (comment) |
| tag | `"Ozean";Terrain`, `1647557959;id`, `6000;Bauern` | starts with `"`, `-` or a digit; `"value";Key` (quoted) or `123;Key` (numeric). The key separator is the **last** `;` that has no `"` after it |
| comment | `; ...` | ignored |

Info string of a `REGION` header: `<x> <y> [plane]` (csmapfx: `datablock::infostr`
parses up to three integers; the third is the plane, `0` = surface). Region name,
island and id come from tags, not from the header.

Interesting tags for later features: `Name`, `Terrain`, `Insel`, `id`, `Runde`
(turn, in `VERSION`), `Spiel` (game name), `charset` (`UTF-8` ⇒ file is UTF-8).

### Planes in real reports

`<redacted>.cr` (a csmapfx export — `"CSMapFX:Map";Konfiguration`,
`"Hex";Koordinaten`) has four planes, and the parser keeps them separate:

| plane | regions | what it is |
| --- | --- | --- |
| 0 | 148,347 | the world map, x −275…250, y −133…516 |
| 1 | 408 | fog: `Nebel` 360, `Dichter Nebel` 46, `Unbekannt` 2, x −44…20, y −7…47. 406 of them sit on cells that plane 0 also has, so it is an overlay, not extra geography |
| 2000 | 7 | one hex island `Weihnachtsinsel` (Wald) at exactly (0,0) — on top of Xorlosch — with `"0";Insel` |
| 59034966 | 171 | private island map (`"210";Insel` …) stored at odd coordinates, x −11…8761, y −3634…11 |

So the plane selector is not cosmetic: drawing plane 1 over plane 0 is how the
"unexplored" layer will be shown later.

### Encoding

Three cases, in this order (see `src/cr/decode.ts`):

1. UTF-8 BOM `EF BB BF` → UTF-8.
2. `"UTF-8";charset` tag in the `VERSION` block → UTF-8.
3. otherwise ISO-8859-15.

If this is wrong, `Wüste` becomes `W?ste` and the terrain lookup fails — that is
the single most likely silent bug in a port.

### Terrain names

Terrain strings in a CR are German and literal (`datafile.cpp`, `parseTerrain`).
Measured over five real reports (turns 1237, 1430, 1474): `Ozean, Ebene, Sumpf, Wald,
Hochland, Berge, Wüste, Gletscher, Vulkan, Aktiver Vulkan, Wand, Gang, Feuerwand,
Mahlstrom, Eisberg, Halle` — plus `Rauchender Vulkan`, `Packeis`, `Eisscholle`
that only older (E1/E2) reports use. **`Halle` is not in the 2020 csmapfx table**
and appears in current reports, so the table here is a superset of csmapfx's.
`<redacted>.cr` added `Nebel` (360), `Dichter Nebel` (46) and
`Unbekannt` (2) — those exist only on the fog plane (see below); csmapfx maps
neither of the three.
Anything unknown is kept as `terrainRaw` and drawn `unknown` (gray); the real-data
test below fails loudly if a new name shows up.

### Region visibility (for a later milestone)

Personal reports tag each region with `"…";visibility`; the value is how the region
is known. Observed in `<redacted>.cr` (5903 regions): `lighthouse` 2249,
`neighbour` 2405, `travel` 434, and **no tag at all** for the 815 regions the
faction actually sees. Regions seen only as `neighbour` usually have no `Name`
either (4311 of 5088). A full-map export (`<redacted>.cr`) has no
`visibility` tags at all.

### Island names (`Insel`)

`Insel` is **not** server output (`src/creport.c` never writes it): csmapfx adds it
through its "Insel benennen…" dialog, which stores the name on one region of the
selection (`map.cpp`, `POPUP_SETISLAND`). csmapfx then floods it
(`datafile.cpp`, `floodIslandNames`): the name spreads over neighbouring regions,
and only `Ozean`, `Mahlstrom` and `Feuerwand` stop it — `Wand`, `Gang`, `Eisberg`
and `Packeis` count as land. Labels are drawn centered in each named landmass's
bounding box, at a fixed font size whatever the zoom (`paintIslandNames`), and
csmapfx calls the string style "Vorlage-style"; integer `Insel` ids plus separate
`ISLAND` blocks are "Magellan-style". `src/render/islands.ts` reproduces the
flood, `map-view.ts` draws the labels in screen space (10–24 px, cream with a dark
outline) behind the `Inseln` checkbox in the header.

Because the flood rule *is* the landmass rule, `resolveIslands()` does one flood
pass over the plane and gets both: every land cell mapped to its landmass
(`islandAt`, `landmassOf`), and one label per named landmass (`labels`, `nameAt`).
`landmassEdges()` returns the hex edges with no cell of the same island behind
them, which is what the hover highlight strokes: hovering any region marks its
whole island (warm fill + coastline, `map-view.ts`), a click keeps it marked while
the pointer is elsewhere, and the label of the marked island turns warmer. Sea and
firewall cells belong to no island. The `Insel-Markierung` checkbox
(`view.showHighlight`) turns the outline off and leaves names, labels and the
status line alone. Cost: ~170 ms for a 148k-region plane, once per plane switch;
highlight paths are built on first use and cached.

Renaming an island happens in the sidebar: the **Insel** block under *terrain* holds the
name of the landmass the **selected** region belongs to (not the hovered one, which
would keep resetting the field) in a plain text input, and `speichern` or Enter applies
it. A typed-in name is keyed by `islandKey()` — the anchor hex of that landmass (leftmost
column, lowest row) plus its plane, as `<x>,<y>,<plane>` — so it survives a plane switch
and finds the same landmass however the report orders its regions; `resolveIslands()` claims those names
before the tags, so a rename outranks the report for that island and every hex of it
reports the new name. Emptying the field drops the override and the report's own name
comes back. Renames live in `localStorage` under `portolan.island-names.v2`, tagged with
the report id (`<file name>#<turn>`) because the same anchor hex is a different island in
a different map. Nothing is written back to the `.cr`: the parsed report keeps its tags and
the rename stays in the browser.

Example: `<redacted>.cr` names the 21-hex landmass around (0,0)
**Ritus** — the tag sits on region Ritus (2,-1), nothing else on that island has
one, and `<redacted>.cr` has no `Insel` tags at all (hovering still
marks it, the status bar then says "unbenannte Insel (21 Hex)").

### What the browser keeps (`src/settings.ts`, `src/cr/persist.ts`)

Four keys, all in `localStorage`, all optional: `portolan.view.v1` (the three header
checkboxes plus whether the terrain legend is folded), `portolan.island-names.v2`
(`{report, names}`: the typed-in island names of the opened report),
`portolan.session.v1` (report id + plane + scale + offsetX/offsetY) and
`portolan.report.v1` (the report's own bytes). On startup `main.ts` unpacks the stored
report and runs it through the same worker a drop uses, then re-applies the stored view;
`MapView.setView` clamps the scale to the same `MIN_SCALE`/`MAX_SCALE` the wheel is under,
so stale or hand-edited numbers cannot break the paint.

The report is stored as its original bytes, deflated and base64'd (`CompressionStream`):
7 MB of CR text is 1.7 MB deflated, 2.3 M characters base64'd, and Chrome's storage holds
about 5 M of them (measured: 4 980 736 characters fit, the next 256 KB block throws).
Keeping the bytes rather than the parsed regions means `decodeCr` and `parseCr` see
exactly what a drop hands them, so encoding detection and every tag behave the same way.
Ceilings: `MAX_REPORT_BYTES` before packing, `MAX_REPORT_CHARS` after; over either, the
map is used but not remembered and the status line says why. The view is a separate key
because it changes on every pan and zoom, and a 2 MB string does not belong in a write at
pointer-up speed — the view write is debounced 400 ms behind `MapView.onView`. The first
write of an opened map happens inside the paint that fits it, not from the packing that
runs beside that paint: packed bytes land before a 148 000-region bake finishes, and a
view saved from there is the one from before that fit.

`Karte verwerfen` (header) clears the map keys and the typed island names, and empties
the viewer. The names travel with one map rather than outliving it: the report id is
stored beside them, `readIslandNames` drops them when it is asked for another report, and
the same anchor hex is a different island in a different map.

## 2. Hex geometry (`src/render/hex.ts`)

Verified against csmapfx `map.cpp` (`GetScreenFromHexX/Y`) **and** against the
shipped 64×64 terrain tiles (measured: 2 px at the top row, full 64 px at mid
height → pointy top/bottom hexagon with flat left/right sides).

World units, scale 1:

```
cell (x, y) box origin:  px = 64·x + 32·y      py = -48·y
hexagon (relative):      (32,0) (64,16) (64,48) (32,64) (0,48) (0,16)
neighbours:              (+1,0) (0,+1) (-1,+1) (-1,0) (0,-1) (+1,-1)
```

Row step is 48 px while the drawn hexagon is 64 px tall — that overlap is what
makes the hexes interlock; the boxes are not a rectangle grid. The overlap is
right for the **tiles** (their corners are transparent) but wrong for flat
fills: stroking 64×64 hexagons that overlap 16 px draws their outlines across
each other, which reads as cubes with dark wedges. Flat fills and coastlines
therefore use `HEX_TILE_VERTICES`, the Voronoi cell of the cell centres
(`(32,-8/3) (64,56/3) (64,136/3) (32,200/3) (0,136/3) (0,56/3)`): 64 wide,
69⅓ tall, shares both endpoints with every neighbour (`test/hex.test.ts` checks
that), so its strokes form one grid with neither gap nor overlap. Sprites and
the selection outline stay on the 64×64 art hexagon. CR `y` grows
north, canvas `y` grows down, hence the sign flip.

Pixel → cell uses csmapfx's inverse directly:

```ts
const fy = py / 48; let row = Math.floor(fy);
const fx = px / 64 + row / 2 + 0.5;
if (fy - row < 0.3 - 0.6 * Math.abs(fx - Math.floor(fx) - 0.5)) row--;
const y = -row;
const x = Math.floor(px / 64 - y / 2);
```

`NEIGHBOUR_EDGES[k]` is the hex edge shared with `NEIGHBOURS[k]` (`east → v1-v2`,
`north-east → v0-v1`, …); island outlines skip the seam between two cells of the
same island, so it is checked by comparing each edge midpoint with the midpoint of
the two cell centres.

`test/hex.test.ts` round-trips centres and edge points for 81×81 cells, so a
regression here fails loudly.

## 3. Code layout

```
src/model.ts             Terrain union, German name table, colours, Region
src/cr/decode.ts         byte → text, encoding detection
src/cr/parse.ts          text → CrSummary { regions, planes, turn, game, blockCounts }
src/cr/persist.ts        report bytes ⇄ deflate + base64, for storage
src/render/hex.ts        pure geometry (no canvas, unit-testable)
src/render/islands.ts    landmasses + Insel names (csmapfx flood rule): islandAt, nameAt,
                         labels, landmassEdges (coastline), islandKey (rename anchor)
src/render/map-view.ts   canvas 2D renderer: cull, hexagon fill+stroke, labels,
                         pan (pointer drag), zoom (wheel, around cursor), hit test
src/settings.ts          header checkboxes + typed-in island names, read from / written to
                         localStorage
src/worker/parse-worker.ts  decode + parse off the main thread
src/main.ts              DOM wiring: file input, drag&drop, legend, plane select, island
                         name editor, detail panel, loading indicator
index.html, src/styles.css
public/favicon.svg       header/tab icon (Lucide compass)
public/portolan-chart.jpg  header info card: 600x438 JPEG (q82, progressive) of the
                         Commons file "Mediterranean chart fourteenth century2.jpg",
                         which is 1280x935 (public domain, credit Library of Congress).
                         The card paints it 284x208 css px — 568 device px at dpr 2 —
                         so the smaller file loses nothing on screen and costs 68 KB
                         instead of 432 KB: `Image.open(...).resize((600, 438), LANCZOS)`
                         then `save(..., quality=82, optimize=True, progressive=True)`.
                         The card text quotes the lead of de.wikipedia.org/wiki/Portolankarte
                         (CC BY-SA 4.0)
scripts/inspect.ts       CLI: parse summary for one CR
scripts/render-window.ts CLI: SVG of a map window (--island x,y|--window …, --overlay n,
                         --mark x,y for the hover highlight), same hex.ts geometry and
                         model.ts colours and the same islands.ts as the canvas
scripts/make-island.ts   CLI: random island as a .cr (--algo noise|grow), see §4
scripts/build-ghost-map.ts CLI: the placeholder fragment in the empty view (Halmos,
                         same flags as test/fixtures/synthetic/halmos-grow-9042.cr)
scripts/build-terrain-sprites.py  csmapfx GIF tiles -> public/terrain/*.png + manifest
scripts/terrain-colors.py         TERRAIN_COLORS measured from those tiles
```

`tsconfig.json` extends `@tsconfig/strictest` (pinned to 2.0.9: a preset bump would
silently change what `npm run typecheck` accepts) and adds the Vite/Node plumbing on
top — `lib` with `DOM.Iterable`, `moduleResolution: bundler`, `allowImportingTsExtensions`,
`types: ["vite/client", "node"]`, because a preset replaces arrays instead of merging
them. `erasableSyntaxOnly` is on: `scripts/*.ts` run straight through Node's type
stripping, so enums and parameter properties would fail at runtime anyway.

Rendering is imperative canvas drawing on purpose: the map is one big bitmap-ish
scene, and a UI framework would only own the sidebar. No framework is used.

Drawing strategy: nothing is repainted per frame at whole-map scale. There are
three paint paths, picked by the on-screen hex size `tilePx`:

| `tilePx` | what is drawn |
| --- | --- |
| `< 12` | one whole-plane overview bake (`ensureBase`), shown as a single scaled blit |
| `12 … 63` | blocks of hexes baked into chunk canvases (`bakeChunk`), shown as blits |
| `≥ 64` | tiles drawn per hex, a screenful is only a few hundred hexes |

The overview bake is at most 2048 px on its long side — about 4 px per hex on a
whole Eressea map, which is what a fitted map needs — so panning and zooming at
that scale is one `drawImage`. Chunks are blocks of hexes (48 × 96, shrunk only
to stay under `CHUNK_MAX_AREA`), keyed by plane + bucket + block, so a pan bakes
only the new edge blocks. Measured cost on the 148,518-region map: bake 1.3 s
once per plane (behind the loading spinner), then ~60 ms per frame in a software
rendered browser, with pan frames reusing every chunk.

Why nothing is batched into a big `Path2D`: Chrome builds `Path2D` quadratically
in the number of subpaths — measured 1k hexes 13 ms, 2k 43 ms, 4k 162 ms, 8k
600 ms, so 148k hexes never finishes and the map looked frozen. Drawing one hex
as its own path is linear (~3.5 µs/hex), `fillRect` is ~1 µs. Labels stay
viewport-culled per frame and are capped at `MAX_LABELS` (4000). `MIN_SCALE` is
0.01 because a whole Eressea map is about 525 × 650 cells ≈ 31,000 × 31,000
world px and needs ~0.02 to fit a laptop window.

Coordinate convention, because it has bitten once: `scale`/`offsetX`/`offsetY` are
**CSS px** per world px, the canvas is `dpr` times bigger in device px, and every
paint path sets `setTransform(dpr, …)` so it can use CSS numbers. A path that
leaves the transform at identity (or sizes a shape in device px while positioning
it in CSS px) draws the map in the top-left quarter or as overlapping hexes —
that was the flat-colour mode before this was fixed.

Terrain graphics (`Terrain-Bilder`, `src/render/sprites.ts`): the 64×64 tiles
under `public/terrain/` are pre-scaled into a bucket ladder (`pickBucket`) and
cached, so a chunk bake blits already-scaled bitmaps instead of resampling the
source per hex. Below `DETAIL_MIN_PX` (12) the tiles are replaced by flat
terrain colours, and the island outline mark is off there too — at that size it
is neither visible nor cheap.

Loading indicator (`#loading`): reading the file, the worker parse and the
main-thread build each get a stage line under a spinner. Because path building
and the island flood block the main thread, `afterPaint()` starts them one
painted frame after the stage text is set — in the same task the spinner would
never be drawn. Plane switches use the same helper.

## 4. Sample data

`test/fixtures/tiny.cr` — synthetic fixture, committed (UTF-8, umlaut, unknown
terrain, plane 7, CRLF variants, comments, non-region blocks).

### Generated islands (`scripts/make-island.ts`)

For a map that is not anyone's private data, the generator writes a whole report:
`VERSION` block with `charset`, `Runde`, then one `REGION x y` per cell with
`Terrain`, a handful of `Name` tags and one `Insel` tag.

Two shape algorithms, both seeded (mulberry32 + hashed value noise), and both
reproducible because the flags that produced a file are written into it as a
comment line:

- **noise** — one shape field over the window (three octaves: wavelength 16 places
  the islands, 6 their arms and bays, 2 the inlets and spits); land is the top
  `--cells` cells of that field, with `0.01 · landNeighbours` subtracted so the
  mass does not fatten itself, then a connectivity pass that keeps the main body
  and the islets. `--share` (default 0.25) says how much of the window is land.
- **grow** — start from one cell and repeatedly add the best candidate, scored by
  noise + a random drift axis + land neighbours, with the neighbour weight kept
  low so arms stay 1–3 cells wide. Exact cell count, long winding outlines.

Terrain comes from the shape, not the other way round: a BFS from the coast gives
each land cell its distance to the sea, but the altitude field is mostly noise
(0.85 fbm + 0.15 inland) because on the real map mountains sit at the shore as
often as inland - a purely distance-layered island looks like a wedding cake.
Ebene on the shore, Wald, then Hochland, Berge, Wüste or Sumpf where the wetness
field says so, and optionally one `Aktiver Vulkan` on the highest cell ringed by
`Vulkan`. `(x, y)` in the map's coordinates are axial hex coordinates —
`NEIGHBOURS` is exactly the six axial neighbours — so the hex distance is
`(|dx| + |dy| + |dx+dy|) / 2`.

The cut-out is a rectangle **as the map draws it**, not in axial coordinates: a
rectangle in `(x, y)` renders as a slanted parallelogram, because every hex row is
offset by 32 px. The generator takes a padded box in world pixels around the land
and emits every cell whose centre falls inside it, so the outline reads as a
map window. The padding is `--sea` rings of ocean on each side (default 6), which
keeps the island below half the map instead of filling it.

Both algorithms are calibrated against the real full map (`<redacted>.cr`,
plane 0, 1688 landmasses): coast edges per √land-hex 10,8 (10-24 hex islands) →
17,1 (100-199), single outliers up to 44, and 76-80 % of land cells touch the sea.
The fixtures land in the same band (16-42 edges/√hex, 48-82 % coast), with a
similar spread of island sizes instead of one fat blob per file.

Committed fixtures: five per algorithm under `test/fixtures/synthetic/`, named
`<island>-<algo>-<seed>.cr` — `karrim-noise-42` (140 land hexes) up to
`ossfard-noise-31214` (560), `lordun-grow-771` (120) up to `quirdur-grow-2318`
(420), three of them with a volcano. `test/make-island.test.ts` parses every one of
them back, requires one connected landmass named by its `Insel` tag, no unknown
terrain, ocean on the whole map border, a window whose left and right edge stay
within one cell width across all rows (a rectangle on screen, not a parallelogram)
with sea on more than half of it, regenerates each file from its own comment line,
and insists there are five fixtures per algorithm.

`test/fixtures/real/*.cr` — **gitignored, do not commit**: these are real player
reports and are not public data. Any file you drop there is picked up by the
`real reports in test/fixtures/real` test (`npm run test:real`), which parses
each one and fails if any terrain name is unknown.

Provenance: the hex geometry and the CR grammar below were worked out against
the csmapfx sources (`github.com/ennorehling/csmapfx`, GPL-3.0-or-later,
Copyright 2004-2010 Thomas J. Gritzan, 2020-2026 Enno Rehling). csmapfx is the
author's own earlier program, so portolan is released under ISC; see LICENSE and
NOTICE.

Parsing all five takes ~0.7 s on this machine (Node, single pass).

## 5. Known gaps / next decisions

- **`*.cr.bz2`**: many players get bz2-compressed reports. Browsers cannot
  decompress bzip2 natively; needs a WASM decoder (or ask users to unpack).
  gzip/zip would be trivial with `fflate`, but that is not the common format.
- **CR dialects**: only the current Eressea server output is covered. Older E1/E2
  reports and csmapfx's own saved "map CRs" may need fixture coverage.
- Region **ids** are base36 in some dialects; we keep the tag value verbatim.
- Duplicate (x,y,plane) regions (merged reports) currently both draw; last one
  wins for hit testing. Real scale: the 1474 full-map report has 111 such cells.
- Later milestones: region names at zoom (done), island labels (done, from `Insel`
  tags — unnamed islands have no name to show) and hover marking of a whole
  island (done), streets and travel arrows, unexplored shading, unit/faction
  overlays, minimap, region detail panel reading raw tags, order export (out of
  scope for a viewer).
- Deploy: static build (`npm run build`) is pages-friendly; `base: './'` already
  set.
