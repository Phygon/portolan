# portolan — design notes

Browser-only viewer for an Eressea computer report (CR): you pick or drop a `.cr`
file, it is parsed in the browser (Web Worker) and rendered as a hex map of
terrain types. Nothing is uploaded to a server; there is no backend.

Name: after the _portolani_, the medieval Mediterranean pilot books; the charts
used beside them carry the name (coastlines drawn accurately, coastal names written
perpendicular to the shore, a mesh of rhumb lines, empty interior). Independent project —
not a fork or a successor of CsMapFx, only its format reader's successor.

The reference implementation for the file format and the map geometry is
**CsMapFx** (`github.com/Phygon/csmapfx`, snapshot of `ennorehling/csmapfx` at
`19e1ed8`, 2020-10-24). We ported its grammar and coordinate math instead of
guessing.

## 1. CR grammar (as csmapfx reads it)

Eressea ships two report formats: the **CR** (Computer Report) — the
machine-readable one this project parses — and the **NR**, a human-readable
text report. Party and unit numbers differ between them: **base 10 in the CR**,
**base 36 in the NR and in its messages**. The CR parser needs no conversion;
anything cross-referenced from NR text or message logs does (base 36 → 10).

Line-oriented text. After optional indentation a line is one of:

| form         | example                                           | meaning                                                                                                                                        |
| ------------ | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| block header | `REGION 3 7`, `UNIT 100`, `VERSION 69`            | starts `A–Z`, no `"` in the line; text after the first space is the block's info string; `;` truncates the line (comment)                      |
| tag          | `"Ozean";Terrain`, `1647557959;id`, `6000;Bauern` | starts with `"`, `-` or a digit; `"value";Key` (quoted) or `123;Key` (numeric). The key separator is the **last** `;` that has no `"` after it |
| comment      | `; ...`                                           | ignored                                                                                                                                        |

Info string of a `REGION` header: `<x> <y> [plane]` (csmapfx: `datablock::infostr`
parses up to three integers; the third is the plane, `0` = surface). Region name,
island and id come from tags, not from the header.

Interesting tags for later features: `Name`, `Terrain`, `Insel`, `id`, `Runde`
(turn, in `VERSION`), `Spiel` (game name), `charset` (`UTF-8` ⇒ file is UTF-8).
Numeric tags beyond those stay on the region as `Region.tags` (`Bauern`,
`Silber`, …) — the calculator reads them as `REGION.<Attribut>` (§6).

### Planes in real reports

`<redacted>.cr` (a csmapfx export — `"CSMapFX:Map";Konfiguration`,
`"Hex";Koordinaten`) has four planes, and the parser keeps them separate:

| plane    | regions | what it is                                                                                                                                                       |
| -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0        | 148,347 | the world map, x −275…250, y −133…516                                                                                                                            |
| 1        | 408     | fog: `Nebel` 360, `Dichter Nebel` 46, `Unbekannt` 2, x −44…20, y −7…47. 406 of them sit on cells that plane 0 also has, so it is an overlay, not extra geography |
| 2000     | 7       | one hex island `Weihnachtsinsel` (Wald) at exactly (0,0) — on top of Xorlosch — with `"0";Insel`                                                                 |
| 59034966 | 171     | private island map (`"210";Insel` …) stored at odd coordinates, x −11…8761, y −3634…11                                                                           |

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
and only `Ozean`, `Mahlstrom` and `Feuerwand` stop it. Portolan stops earlier
(decided 2027-01-02, `NOT_LAND`): `Eisberg`, `Packeis`, `Wand`,
`Dichter Nebel` and `Unbekannt` are not part of any island either. Only for the
coastal water they still count as land. Labels are drawn centered in each named landmass's
bounding box, at a fixed font size whatever the zoom (`paintIslandNames`), and
csmapfx calls the string style "Vorlage-style"; integer `Insel` ids plus separate
`ISLAND` blocks are "Magellan-style". `src/render/islands.ts` reproduces the
flood, `map-view.ts` draws the labels in screen space (10–24 px, cream with a dark
outline) behind the `Inseln` checkbox in the header.

**Several names on one landmass** (decided 2026-12-31): the landmass is split the
way csmapfx's flood splits it — a breadth-first flood from all tagged hexes at
once, each hex taking the name it reaches first over land; a tie goes to the tag
with the lower (x, y), not to report order. Each name on a landmass is an island
of its own for labels, hover, outline, search, renaming and territories; hexes of
one name stay one island. Renames never move the border (only report tags do).
The `.cr` export writes as few tags as the flood needs (decided 2026-12-31): one
for a renamed whole landmass, and on a split landmass one on every hex bordering
another part, so it reads back the same. Old tags of a renamed island are removed. Stored renames and territory marks of a
formerly whole landmass stay with the part holding their anchor hex.

Because the flood rule _is_ the landmass rule, `resolveIslands()` does one flood
pass over the plane (plus one over each split landmass) and gets both: every land cell mapped to its landmass
(`islandAt`, `landmassOf`), and one label per named landmass (`labels`, `nameAt`).
`landmassEdges()` returns the hex edges with no cell of the same island behind
them, which is what the hover highlight strokes: hovering any region marks its
whole island (warm fill + coastline, `map-view.ts`), a click keeps it marked while
the pointer is elsewhere, and the label of the marked island turns warmer. Sea and
firewall cells belong to no island. The `Insel-Markierung` checkbox
(`view.showHighlight`) turns the outline off and leaves names, labels and the
status line alone. Cost: ~170 ms for a 148k-region plane, once per plane switch;
highlight paths are built on first use and cached.

Renaming an island happens in the sidebar: the **Insel** block below the _Übersicht_ minimap holds the
name of the landmass the **selected** region belongs to (not the hovered one, which
would keep resetting the field) in a plain text input, and `speichern` or Enter applies
it. A typed-in name is keyed by `islandKey()` — the anchor hex of that landmass (leftmost
column, lowest row) plus its plane, as `<x>,<y>,<plane>` — so it survives a plane switch
and finds the same landmass however the report orders its regions; `resolveIslands()` claims those names
over the tags, so a rename outranks the report for that island and every hex of it
reports the new name. Emptying the field removes the name, the report's too
(decided 2027-01-01): the entry has an empty `name`, the island shows as unnamed, the
`.cr` export drops its `Insel` tags, and „im Bericht: X · wiederherstellen“ brings
the report's name back. On land that carries a second name the export cannot say
„unnamed“, so a re-read of the file spreads that name over the part. Renames live in `localStorage` under `portolan.island-names.v4`, one page per
game (§17).

A rename holds only while the report names the island as it did when the name was
typed (decided 2026-12-31): the entry is `{name, was}`, `was` listing the report
names it applies to (`''` for unnamed). A report with another name wins, one with
no name at all does not (server output has no `Insel` tags). Nothing is deleted,
so older reports still show the typed name; the editor offers „früher: X ·
übernehmen“, which adds the new report name to `was`. Plain strings stored before
this always apply. Nothing is written back to the `.cr`: the parsed report keeps its tags and
the rename stays in the browser.

Example: `<redacted>.cr` names the 21-hex landmass around (0,0)
**Ritus** — the tag sits on region Ritus (2,-1), nothing else on that island has
one, and `<redacted>.cr` has no `Insel` tags at all (hovering still
marks it, the status bar then says "unbenannte Insel (21 Hex)").

### What the browser keeps (`src/settings.ts`, `src/cr/persist.ts`)

Three keys in `localStorage`, all optional: `portolan.view.v1` (the header
checkboxes plus whether the sidebar panels are folded), `portolan.island-names.v4`
(game → the typed-in island names) and
`portolan.session.v1` (report id + plane + scale + offsetX/offsetY, the Taschenrechner text, the selected region `{x, y, plane}` — restored via `selectRegion` when it still sits on the plane on screen — and the committed answer stack (`ansStack` — `{line, value}` pairs, oldest first, newest last), restored as a whole).
The report library lives in **IndexedDB** (`idb-keyval`): each entry has a
`portolan.map.v4.<report id>` record with the original bytes deflated and an
optional compact binary; `portolan.maps.v1` holds the metadata for the **Karten**
popover. The older v3, v2 and v1 single-report formats are migrated once. On
startup the React shell restores the exact report named by the session; missing
binary data goes through the same worker as a drop, then the stored view is
re-applied. `MapView.setView` clamps the scale to the same `MIN_SCALE`/`MAX_SCALE`
the wheel is under, so stale or hand-edited numbers cannot break the paint.

Keeping the bytes rather than the parsed regions means `decodeCr` and `parseCr` see
exactly what a drop hands them, so encoding detection and every tag behave the same way.
Ceiling: `MAX_REPORT_BYTES` (20 M); over it the map is used but not remembered and the
status line says why. The view is a separate key because it changes on every pan and
zoom, and a 2 MB string does not belong in a write at pointer-up speed — the view write
is debounced 400 ms behind `MapView.onView`. The first write of an opened map happens
inside the paint that fits it, not from a write that runs beside that paint.

In der React-Shell schließt **Karte schließen** nur die aktuelle Ansicht und löscht
die Session; der Bibliothekseintrag bleibt. **Karten** listet gespeicherte Karten zum
Umschalten und Löschen; das Schließen bleibt im Datei-Menü. Löschen entfernt Bytes
und Indexeintrag einschließlich
der Inselnamen; bei der offenen Karte wird zusätzlich die Ansicht geleert. Die Namen
gehören zu einer Karte: die Bericht-ID ist ihnen zugeordnet, `readIslandNames`
verwirft sie für einen anderen Bericht, und derselbe Anchor-Hex ist in einer anderen
Karte eine andere Insel.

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
makes the hexes interlock; the boxes are not a rectangle grid. Everything that
draws uses the 64×64 art hexagon: sprites, the selection outline, the flat
fallback fills and the island coastline alike. The art hexagon tiles the 64x48
grid exactly — each neighbour shares a full edge with it, so flat-fill strokes
form one grid with neither gap nor overlap — and it is the shape the tile art
actually shows (verified against the PNG alphas), so the coastline sits on the
visible tile edges. `HEX_TILE_VERTICES` is the Voronoi cell of the cell centres
(`(32,-8/3) (64,56/3) (64,136/3) (32,200/3) (0,136/3) (0,56/3)`, 64 wide,
69⅓ tall, `test/hex.test.ts` checks its tiling): it is the region
`pixelToCell` maps to a cell, kept as a named shape, but no longer used for
any drawing — on it the coastline stood up to 8/3 px off the tile corners.
CR `y` grows north, canvas `y` grows down, hence the sign flip.

Pixel → cell uses csmapfx's inverse directly:

```ts
const fy = py / 48;
let row = Math.floor(fy);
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
src/cr/persist.ts        report bytes ⇄ deflate + base64 — only the v1→IndexedDB migration reads this now
src/cr/export-cr.ts      text → text: write `Insel` tags into REGION blocks (pure, no DOM)
src/render/hex.ts        pure geometry (no canvas, unit-testable)
src/route/route.ts       Taschenrechner route grammar (csmapfx sendRouteCmds): parseRoute,
                         ROUTE_DIRS; pure, no DOM, unit-tested
src/route/expr.ts        the calculator half: a small arithmetic parser instead of TinyJS;
                         REGION.<Attribut> reads Region.tags (§6)
src/render/islands.ts    landmasses + Insel names (csmapfx flood rule): islandAt, nameAt,
                         labels, landmassEdges (coastline), islandKey (rename anchor)
src/search/search.ts     name search: buildSearchIndex over named regions + island labels,
                         umlaut-folded substring match (pure, unit-tested)
src/changelog.ts         CHANGELOG.md → Abschnitte/Punkte mit **fett**/[Text](Link)-Spans
                         (pure, unit-tested); das DOM entsteht in
                         src/ui/react/ChangelogDialog.tsx (§13)
src/render/map-view.ts   canvas 2D renderer: cull, hexagon fill+stroke, labels,
                         pan (pointer drag), zoom (wheel, around cursor), hit test
src/render/map-style.ts  die drei Kartenstile: Flächenfarben, Farben und Schrift der
                         Overlays (pure Daten, §15)
src/render/chart.ts      der Stil „Seekarte“: Papier, Windnetz, Kompassrose, Zellen (§15)
src/render/chart-signs.ts Hafen, Leuchtturm und Schiffe der „Seekarte“ (§15)
src/render/frame.ts      Koordinatenrand und Kartusche (§15)
src/render/banner.ts     Inselname als Band neben der Insel (§15)
src/render/region-labels.ts  Regionsnamen + Koordinaten: Umbruch, Kürzung, heller Rand;
                         gemeinsam für Karte und PNG
src/settings.ts          header checkboxes + typed-in island names + session in localStorage; the report
                         in IndexedDB (idb-keyval), incl. the one-shot v1 migration
src/export/export.ts     the way out: renames → patches → patched .cr, window → PNG,
                         plus the download helper and the file name rule
src/render/export-image.ts  OffscreenCanvas re-paint of a window at export resolution
src/worker/parse-worker.ts  decode + parse off the main thread
src/ui/dom.ts            DOM element lookup (vom Calculator-Controller genutzt)
src/ui/calculator.ts     prompt/calculator logic: input, history, answer stack,
                         route/search/help popovers and route previews
src/ui/react/CalculatorPanel.tsx
                         React-Markup und Controller-Lebenszyklus der Prompt-Box
src/ui/react/PngExportDialog.tsx
                         React-PNG-Dialog mit Base UI
src/main.tsx             React-Einstieg
src/App.tsx              React-Shell: Layout und Verdrahtung
src/ui/react/TopBar.tsx  Datei-Menü, Sidebar-Schalter (Ansicht: ViewMenu.tsx)
src/ui/react/ToolBar.tsx Werkzeugspalte links neben der Karte
src/ui/react/LoadedMap.tsx geladene Karte und Ebenenauswahl in der Kopfzeile
src/ui/react/useReports.ts
                         Parser-Worker, Laden, Wiederherstellen, Kartenbibliothek
src/MapCanvas.tsx        Canvas-Ref, Renderer-Lebenszyklus und Drop-Zone
                         (src/ui/react/: useFileDrop, ContextMenu, useOverlays)
src/state.ts             Jotai-Atome für Bericht, Auswahl, Ebene, Viewport und Settings
src/ui/react/            Base-UI-Primitive mit Tailwind-Klassen; Varianten über
                         `cva`, Klassen-Merge über `cn` (primitives.tsx)
index.html, src/styles.css (Tailwind + Legacy-Styles)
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
                         same flags as test/fixtures/synthetic/halmos-grow-9042.cr,
                         ocean ring cells included; Seekarte paper, wind net,
                         and compass rose)
scripts/build-terrain-sprites.py  csmapfx GIF tiles -> public/terrain/*.png + manifest
scripts/terrain-colors.py         TERRAIN_COLORS measured from those tiles
```

**Topbar und Kartenmetadaten (decided 2026-12-21):** Die Topbar zeigt nur
kurzlebige Statusmeldungen. Die dauerhafte Kartenmetadatenzeile steht als
`#reportmeta` oben in der Sidebar; ihr voller Text bleibt im `title` verfügbar.
Sie nennt Datei, Regionenzahl und Runde, dazu nur Störungen (fehlende
Geländebilder, nicht gemerkte Karte) — keine Technik wie Blockzahl, Zeichensatz
oder Ladezeit (decided 2026-12-23).
„Schließen" liegt im Datei-Menü; das Karten-Menü aktualisiert sich nach dem
Merken, und das Mülleimersymbol in einer Zeile löscht den Eintrag aus der
Bibliothek. Kleine Dateien werden in KB statt als „0,0 MB" angezeigt.

`tsconfig.json` extends `@tsconfig/strictest` (pinned to 2.0.9: a preset bump would
silently change what `npm run typecheck` accepts) and adds the Vite/Node plumbing on
top — `lib` with `DOM.Iterable`, `moduleResolution: bundler`, `allowImportingTsExtensions`,
`types: ["vite/client", "node"]`, because a preset replaces arrays instead of merging
them. `erasableSyntaxOnly` is on: `scripts/*.ts` run straight through Node's type
stripping, so enums and parameter properties would fail at runtime anyway.

**React-Shell (decided 2026-12-29):** Auf dem Branch `react` verwendet die Shell
React 19 mit Base UI und Jotai; neue Styles kommen überwiegend als Tailwind-v4-
Utilities. Der Canvas-Renderer bleibt imperativ und wird über ein Ref an die Shell
angebunden. `src/cr/`, `src/route/` und `src/render/hex.ts` bleiben pure und ohne
DOM-Abhängigkeiten. Die ältere DOM-UI wird schrittweise ersetzt.
Die Menüs von Karten und Ansicht haben keinen eigenen Titel, da der jeweilige
Topbar-Button direkt darüber steht. Das Ansicht-Menü ist in die Kategorien
„Stil“, „Beschriftung“, „Marker“ und „Darstellung“ gegliedert; der PNG-Dialog
verwendet dieselben Namen (2026-12-31). Zonen, Pins und
Gebiete schaltet man seit 2026-12-31 am Werkzeugknopf: Rechtsklick, langes
Drücken oder Shift+Taste; ein durchgestrichenes Auge zeigt „aus“. Ein
ausgeblendetes Werkzeug wird verlassen, ein gewähltes blendet ein.
**Theme folgt dem Kartenstil (decided 2027-01-01):** „Seekarte“ setzt
`data-theme="chart"` am Wurzelelement – warme Holz-/Messingtöne und Alegreya für
Marke und Überschriften. „Schlicht“ und „Klassisch“ behalten das Schieferblau
(`data-theme="slate"`). Shell-Farben stehen als Tokens in `src/styles.css`; die
Farben der Karte selbst (inklusive Auswahl in Cyan und Routenrot) bleiben in
beiden Themes gleich. Manifest und `theme-color` starten mit Seekarte, dem
Standardstil.
Beim Ausblenden der Sidebar entfällt auch die zweite Grid-Spalte; die Karte füllt
das gesamte `main`. Unter 768 px liegt die Sidebar als Overlay rechts über der
Karte und ist ohne gespeicherte Einstellung zu (decided 2027-01-01). Unter 640 px zeigen die
Menüknöpfe nur ihr Icon. Der Portolan-Brand-Card öffnet per Hover, Klick oder Enter (decided 2027-01-01)
verfügbar; der zusätzliche Menüleisten-Text „Eressea-Kartenansicht“ entfällt,
der Document Title ist „Portolan · Das ultimative Kartentool“,
mit offener Karte „Portolan · <Dateiname ohne Endung>“ (decided 2026-12-30).

Der Menüleisten-Slice (2026-12-29) ordnet die Aktionsbuttons nach dem
Brand-Card linksbündig an; nur „Sidebar ausblenden“ bleibt mit `ml-auto`
rechts. Die Werkzeug-Buttons stehen in der Reihenfolge Auswahl, Zonen, Pins. Ein vertikaler Separator trennt „Ansicht“ von den Werkzeug-Buttons.
Datei, Karten, Ansicht und Versionshistorie nutzen denselben Base-UI-Tooltip
wie die übrigen Aktionsbuttons; der Brand-Card behält sein eigenes Info-Popover.
Tooltip-Popups verwenden `bg-text` und `text-bg`, damit der helle Hintergrund
auf der dunklen Shell abhebt und die Schrift dunkel bleibt. Der Sidebar-Schalter
verwendet die rechten Panel-Icons, weil die Sidebar rechts steht; der Öffnen-Punkt
heißt „Karte öffnen…“ und trägt ein Karten-Icon statt des Ordners des Datei-Menüs;
der Export-Punkt heißt „CR exportieren“ ohne „(.cr)“ (2026-12-29).

Der Karten-/Ansicht-Menü-Slice (2026-12-29) nutzt für beide die gemeinsame
Base-UI-`Menu`-Primitive. „Karte schließen“ bleibt ausschließlich im Datei-Menü;
das Karten-Menü bietet Umschalten und Löschen.

Der Base-UI-Menubar-Slice (2026-12-29) fasst Datei, Karten und Ansicht in einer
gemeinsamen nicht-modalen `Menubar` zusammen. Pfeiltasten navigieren zwischen den
drei Triggern; Popup-Inhalte und Tooltips bleiben erhalten. Datei,
Karten und Ansicht verwenden dasselbe Popup-Padding (`p-1`). Das Kartenmenü
ist auf `21rem` (25 % schmaler als zuvor) begrenzt; seine Einträge verwenden
wie die anderen Menüs `py-1` und keine Item-Gaps.

Der Ansichtsmenü-Slice (2026-12-29) verwendet für unabhängige Schalter
Base-UI-`Menu.CheckboxItem`, für den exklusiven Kartenstil
`Menu.RadioGroup`/`Menu.RadioItem` und für die Kategorien `Menu.Group`.
Radio-Items zeigen einen Kreis mit gefülltem Punkt, Checkbox-Items ein Häkchen.
Die Radio-Gruppe bleibt per `aria-label="Kartenstil"` benannt, ohne eine zweite
sichtbare Überschrift unter „Karte“. Das Menü bleibt beim Umschalten
geöffnet. Das Popup wird durch Base UIs `--available-height` begrenzt;
bei kleiner Browserhöhe scrollt der Inhalt innerhalb des Popup-Paddings.
Alle Menüitem-Primitives verwenden `py-1`, damit Datei- und Ansichtsmenü
kompakt bleiben. Innerhalb des Ansichtsmenüs gibt es keine zusätzlichen
Item-Gaps; die Kategorien sind durch `gap-1` (4 px) getrennt. Das
Kategorie-Label hat `pb-1` (4 px) zum ersten Item.

Der React-Drop-Slice (2026-12-29) bringt die globale Datei-Drag-Behandlung in
`MapCanvas.tsx`: `dragging` zeigt den Kartenrahmen, während eines Drags erscheint
`#drop` auch über einer offenen Karte mit `on-map` und „Schließt die aktuelle Karte“.
`dragleave` und `drop` beenden den Zustand.

Der erste Export-Slice (2026-12-29) legt CR- und PNG-Export in das Datei-Menü.
`src/ui/react/PngExportDialog.tsx` collects die Bildoptionen mit Base UI; die reine
Erzeugung bleibt in `src/export/export.ts`. Bereich, Zoomstufe, Kartenstil und
Hintergrund nutzen die gemeinsame Base-UI-`Select`-Primitive in
`src/ui/react/primitives.tsx`; deaktivierte Insel-/Auswahl-Optionen und die
Hintergrund-Sperre bei Seekarte bleiben erhalten. Die Häkchen des Dialogs sind wie
die Ansicht vorbelegt, auch Regionsnamen und Koordinaten (decided 2026-12-30);
Ausnahme ist die Kartusche mit eigener, gemerkter Einstellung. `src/persistence.ts` merkt den aktuell
geladenen Bericht sowie seine Viewport-Session und stellt sie beim nächsten Start
wieder her. Der Inselname wird im Insel-Werkzeug bearbeitet
(`src/ui/react/IslandPanel.tsx`, §19): das Panel wirkt auf die Landmasse des
ausgewählten Hexes über dessen `islandKey`.
Speichern schreibt den Namen pro Bericht mit `saveIslandName` in den Browser-Speicher;
das MapView und die CR-/PNG-Exporte verwenden dieselben Umbenennungen. Ein leerer Name
entfernt den Inselnamen, auch den des Berichts (2027-01-01, §10).
Namensfeld und Speichern-Button bilden eine Button-Gruppe (decided 2026-12-31).
Die Kartenbibliothek ist umgesetzt. Der Ansicht-Menü-Slice (2026-12-29)
ergänzt die sechs fehlenden Referenz-Schalter für Animationen, Koordinatenrand,
Häfen/Leuchttürme, Schiffe, Anlandbarkeit und Leuchtturm-Radius; ihre Werte bleiben
in den View-Settings persistiert. Der Sidebar-Slice (2026-12-29) ergänzt
`src/ui/react/RegionDetails.tsx` und `TerrainLegend.tsx` mit einklappbaren Regionsdetails und
Terrain-Legende. Die Details zeigen die modellierten Regionsfelder und Schiffe;
numerische Roh-Tags werden in diesem Panel noch nicht angezeigt. Die Legende
verwendet dieselbe Kontextregel wie die Regionsdetails:
Regionsauswahl, dann Insel der gewählten Region, sonst der Gesamtbericht.
Seit 2027-01-02 gruppiert sie nach **Land** und **Kein Land**, je mit Summe der
Regionen; leere Gruppen entfallen. Kein Land sind Ozean, Mahlstrom, Eisberg,
Packeis, Unbekannt, Dichter Nebel, Feuerwand und Wand — dieselbe Regel
wie bei den Inseln („Island names“). Ebenfalls seit 2027-01-02: ohne Auswahl
und Insel zählt sie nur die Ebene auf dem Schirm statt des ganzen Berichts, und
solange das Gebiete-Werkzeug offen ist, nur die Regionen des dort gewählten
Gebiets (samt Meeresrand), mit Vorrang vor allem anderen. Rangfolge: Gebiet,
im Zonen-Werkzeug gewählte Zone, Insel, Auswahl, Ebene. Solange im offenen
Auswahl-Werkzeug etwas markiert ist, geht die Auswahl der Insel vor.
`terrainOpen` und `regionOpen` bleiben in den View-Settings
persistiert.

**Schriften** (decided 2026-12-31, `src/fonts.ts`): eingebettet über
`@fontsource`, nur lateinischer Zeichensatz. Oberfläche und die Stile Schlicht
und Klassisch: Roboto, Rechner und Tasten: Roboto Mono; Seekarte und
Gebiete-Legende: Alegreya. Koordinaten und Randzahlen stehen auch dort in Roboto,
weil Alegreyas Mediävalziffern klein kaum lesbar sind. Geladen wird vor dem ersten Zeichnen, weil
Canvas-Text nicht auf Webfonts wartet; `woff2` liegt im Offline-Cache.

**Tastenkürzel** (decided 2026-12-31): Werkzeuge `A` Auswahl, `Z` Zone, `P` Pin,
`G` Gebiete, `I` Insel; Ansicht `R` zurück, `0` Ebene, `M` Markiertes, `1`
100 %. Eine Taste drückt den Knopf mit passendem `aria-keyshortcuts`; in Feldern,
Menüs und bei offenem Dialog wirkt keine. Der Tooltip nennt die Taste.

**Werkzeugspalte und Kartenanzeige** (decided 2026-12-31): Die Werkzeuge stehen
senkrecht links neben der Karte. Neben _Ansicht_ steht eine Knopfgruppe: zurück
zur Ansicht vor dem letzten Sprung (Einpassen, Zoomstufe, Suche, Listen,
Minimap; Verschieben und Mausrad zählen nicht), ganze
Ebene einpassen, das Markierte einpassen (Auswahl, sonst
Route, sonst Insel der gewählten Region), Zoomstufe (Klick: 100 %).
Dabei kommt die gewählte Region in die Mitte, wenn sie im Bild ist; sonst bleibt
die Bildmitte, über leerer Karte die ihr nächste Region.
Rechts in
der Kopfzeile stehen Name und Runde der geladenen Karte und die Ebenenauswahl
(`#plane-select`); beim Darüberfahren oder Fokus erscheinen die Berichtsdetails
(`#report-detail`: Name, Regionen, Ebenen, optional Spiel/Runde, Zoom). Der
Speicherhinweis steht in der Statuszeile. Der Abschnitt _Bericht_ der
Seitenleiste ist damit entfallen.

Die Swatches folgen `flatColor` und
den geladenen Classic-Sprites. Die Minimap steht oben in der
Sidebar (`#minimapbox`) und verwendet `src/render/minimap.ts`;
`mapViewAtom` stellt das MapView für die
React-Shell bereit. Report-, Ebenen-, Viewport- und Stiländerungen refreshen den
Overview-Bake, und `minimapOpen` bleibt persistiert. Der Popout-Slice (2026-12-29)
öffnet die Minimap per Document Picture-in-Picture in einem frischen Canvas mit
`{ fill: true }`. Sidebar und Popout teilen dieselbe `MapView`; Refresh-Hooks
aktualisieren beide, Resize und `pagehide` werden behandelt. Ohne API ist der
Button ausgeblendet. Die Minimap-Aktion liegt außerhalb des Fold-Triggers,
damit nicht zwei Knöpfe ineinander stecken; sie ist vertikal am Fold-Header
zentriert und bleibt auch bei geschlossenem Fold sichtbar. Folds sind Base-UI-
`Collapsible` (2026-12-31): animiert, der Inhalt bleibt zugeklappt eingehängt. Der
Versionshistorie-Dialog ist als
`src/ui/react/ChangelogDialog.tsx` mit Base UI in der React-Shell umgesetzt;
`src/changelog.ts` bleibt der Pure-Parser für den `?raw`-Import. Der
Kopiermenü-Slice (2026-12-29) verdrahtet `MapView.onContextPick` in
`src/MapCanvas.tsx` mit dem React-Menü `#ctxmenu`; es verwendet `copyEntries`,
resolve-t den Inselnamen und kopiert über die Browser-Clipboard-API.

Rendering is imperative canvas drawing on purpose: the map is one big bitmap-ish
scene. React owns the shell and sidebar, not the canvas paint loop.

Drawing strategy: nothing is repainted per frame at whole-map scale. There are
three paint paths, picked by the on-screen hex size `tilePx`:

| `tilePx`  | what is drawn                                                               |
| --------- | --------------------------------------------------------------------------- |
| `< 12`    | one whole-plane overview bake (`ensureBase`), shown as a single scaled blit |
| `12 … 63` | blocks of hexes baked into chunk canvases (`bakeChunk`), shown as blits     |
| `≥ 64`    | tiles drawn per hex, a screenful is only a few hundred hexes                |

The overview bake is at most 2048 px on its long side — about 4 px per hex on a
whole Eressea map, which is what a fitted map needs — so panning and zooming at
that scale is one `drawImage`. Chunks are blocks of hexes (48 × 96, shrunk only
to stay under `CHUNK_MAX_AREA`), keyed by plane + bucket + block, so a pan bakes
only the new edge blocks. Viewport culling includes every row whose 64 px tile
(or chart padding) intersects the viewport, including the bottom edge. Measured
cost on the 148,518-region map: bake 1.3 s
once per plane (behind the loading spinner), then ~60 ms per frame in a software
rendered browser, with pan frames reusing every chunk.

Why nothing is batched into a big `Path2D`: Chrome builds `Path2D` quadratically
in the number of subpaths — measured 1k hexes 13 ms, 2k 43 ms, 4k 162 ms, 8k
600 ms, so 148k hexes never finishes and the map looked frozen. Drawing one hex
as its own path is linear (~3.5 µs/hex), `fillRect` is ~1 µs. Labels stay
viewport-culled per frame and are capped at `MAX_LABELS` (4000). `MIN_SCALE` is
0.01 because a whole Eressea map is about 525 × 650 cells ≈ 31,000 × 31,000
world px and needs ~0.02 to fit a laptop window.

Region labels follow csmap's `show_names` + `show_koords` (both default on): the name
with the `x:y` coordinates beneath it. Their look is portolan's own (Entscheidung
2026-12-27) and lives in `src/render/region-labels.ts`, which the screen and the PNG
export share:

- **Halo**: dark text (weight 600) on a pale outline, readable on every terrain.
- **Width**: a name stays inside its hex. `wrapName` breaks it at spaces into at most
  two lines and shortens the rest with „…"; zooming in shows it in full.
- **Coordinates** are smaller and paler than the name. On screen an **ocean** region
  shows them only under the pointer or while selected; the PNG prints them everywhere,
  because a file has no pointer.
- **Size**: `labelSize` = 10.5 px × zoom below zoom 1, × √zoom above it. Labels start at
  `LABEL_SCALE` = 0.75 (csmapfx: `regionSize < 30`, about 0.5), where they get legible.

Coordinate convention, because it has bitten once: `scale`/`offsetX`/`offsetY` are
**CSS px** per world px, the canvas is `dpr` times bigger in device px, and every
paint path sets `setTransform(dpr, …)` so it can use CSS numbers. A path that
leaves the transform at identity (or sizes a shape in device px while positioning
it in CSS px) draws the map in the top-left quarter or as overlapping hexes —
that was the flat-colour mode before this was fixed.

**Küstengewässer und Tiefsee**: Eressea zählt jede Ozean-Region, die Land
berührt, als Küste (dieselbe Land-Definition wie der Insel-Flood: alles außer
`Ozean`, `Mahlstrom`, `Feuerwand`) — und **Ozeanfelder neben Feuerwänden gelten
ebenfalls als Küste** (die Feuerwand selbst bleibt kein Land). Der CR schreibt
sie nicht vor; `resolveIslands` leitet sie als `coastal`-Zellenmenge ab (ein
6-Nachbarn-Check pro Ozean-Zelle, der Land **und** Feuerwand beide als
gültige Küsten-Nachbarschaft zählt). Küstengewässer zeichnen normal, **Tiefsee** (Ozean ohne
Land-Nachbarn) wird abgedunkelt — nach csmapfx, das ungesehene Regionen mit
50 % Schwarz schattet (`overlayPixelColor(0.5, FXRGB(0,0,0))`, `map.cpp`).
Die Abdunkelung ist eine vorberechnete Schatten-Kachel (`sprites.deepOcean`,
dasselbe 64×64-GIF mit 50 % Schwarz über den deckenden Pixeln), kein Overlay
auf dem gezeichneten Hex: ein Overlay-Deckhexagon überschrieb nur das Hex,
nicht das 16-px-Spill der Nachbarkacheln, und liess helle Kanten stehen.
Gezeichnet in allen Pfaden (Screen-Kacheln, Chunk-Bake, Export); der
Flat-Modus nimmt den `DEEP_OCEAN`-Ton (Kachel-Mittel byte-weise halbiert).

Terrain graphics (map style „Klassisch“, §15, `src/render/sprites.ts`): the 64×64 tiles
under `public/terrain/` are pre-scaled into a bucket ladder (`pickBucket`) and
cached, so a chunk bake blits already-scaled bitmaps instead of resampling the
source per hex. Below `DETAIL_MIN_PX` (12) the tiles are replaced by flat
terrain colours, and the island outline mark is off there too — at that size it
is neither visible nor cheap.

**Animated overlays** (`FlipbookOverlay` in `sprites.ts`): a looping strip of
transparent 64×64 frames played over terrain tiles. Two of them:

- **Mahlstrom** (`public/terrain/mahlstrom-flipbook.png`, 120° loop per 4 s):
  the static tile was unreadable at map scale, so a `Mahlstrom` hex draws the
  plain **ocean** tile and the flipbook plays over it, styled after ParticleFX
  Studio's free whirlpool effect: a dark teal bowl, ~26 thin spiral streaks per
  120° sector (white/ice/cyan/deep by head radius, replicated 3× for symmetry)
  turning around a dark eye, plus inward-flowing foam clumps and rim bubbles
  that pop into rings. The 3-fold symmetry makes the last frame wrap into the
  first seamlessly.
- **Active volcano** (`public/terrain/volcano-flipbook.png`, loop per 6 s):
  plays directly over the active tile — no swap; the tile's bright lava keeps
  the terrain obvious at map scale (a user report said the calm dormant base
  made active volcanoes harder to spot). The glow follows the tile's own
  molten zones (soft mask of its yellow/orange, breathing white-gold with the
  loop). ParticleFX-style local events on top: crack bubbles swell white-hot
  and pop into a ring with two arcing droplets (twice per loop), embers sway
  up (pale gold → deep red), and soft light steam wisps rise from the three
  densest hot spots.

Each hex takes a frame offset from a coordinate hash so a field does not pulse
in lockstep, and the ~30 fps loop only runs while such a hex is on screen. The
flipbooks are no manifest tiles: their content fades out radially before the
hexagon rim (same curve as the static mahlstrom tile), so the tile edge stays
visible. `tileTerrain()` swaps mahlstrom to the ocean base only while its
overlay is loaded — the volcano overlay just plays over its own tile. Without
an overlay the static tile carries the whole effect, and the PNG export always
shows that static tile. The static mahlstrom tile is
generated in the same style (flipbook bowl + streaks + core over the ocean
tile, no bubbles or clumps) and inherits ocean.png's pixel-hard edge by
copying its alpha channel back after compositing.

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

## 5. Export (`src/export/export.ts`)

Two ways to get something out; both start from what is on screen — the selected plane,
the landmasses as `resolveIslands` resolved them, the typed names as stored — so the
file matches the map that was looked at. What follows is one pure function each.

**`.cr`** (`src/cr/export-cr.ts` + `buildReportExport`). Only two things are known
about a typed name: the name and its anchor cell (`islandKey`, `<x>,<y>,<plane>`).
`patchesForRenames` re-resolves the islands of each plane that has renames and turns
each anchor into the whole landmass, so the tag reaches every hex of the island; an
anchor that is not land in this report is counted as skipped. `patchInselNames` then
walks the report text line by line and writes `"<name>";Insel` into the REGION block
the hex belongs to, replacing an existing `Insel` tag in place and inserting a new tag
after `Terrain` (or after the header when a region has none). Everything else — other
block types, comments, trailing comments on the header line — is copied through, and
the walk tracks CR LF vs LF per file. `apply` and the REGION header parse are the same
decisions `parse.ts` makes; the two are tested against each other, because a report
this function writes must be readable by the parser that reads it back.

The bytes are then re-encoded with `encodeCr` in the _report's own_ charset: same
`charset` tag, same BOM, same bytes for `Wüste`. A name with a character that charset
cannot hold goes out as `?` and is counted in the status line. With no renames the
output is byte-identical to the input (`Andune.cr`: 33,895 bytes both ways).

**PNG** (`src/render/export-image.ts` + `buildImageExport`), from the export dialog
(`#pngdlg`, the web form of csmapfx's `FXExportDlg`: Regionsgröße-Ladder 1…128, Namen/
Koordinaten/Inselnamen an/aus, schwarzer oder weißer Hintergrund). The dialog adds the
scope csmapfx does not have — the canvas as it is (`Ansicht`, `captureView`, device
pixels included, everything else disabled), the whole plane (`ganze Karte`), the
selected island, or the marked regions (§14: windowed to their bounds at native
tile size, no rings) — and answers every choice with the size it really produces, including
when the pixel budget shrinks a chosen zoom. Der React-Dialog und Export-Flow liegen in `src/ui/react/PngExportDialog.tsx`;
`src/App.tsx` übergibt die aktuellen Bericht- und View-Werte.
Options:

- **Zoomstufe**: `automatisch` (the budget fit; an island's automatic size is
  `NATIVE_HEX_PX` = 64 plus `ISLAND_RINGS` = 3 rings of ocean) or a fixed 8…128 px
  per hex. An explicit zoom may magnify past the 64 px art up to
  `EXPORT_MAX_HEX_PX` = 128 (the screen zooms to 8×); the automatic one never
  does — and only the automatic size is ever shrunk by the budget. A chosen
  zoom that does not fit one canvas is painted in bands instead (below).
- **Regionsnamen / Koordinaten** as separate checkboxes (csmap splits them too);
  the labels are the on-screen ones (`region-labels.ts`, §3).
  The automatic sizing keeps labels off below `LABEL_MIN_PX` = 48 px/hex like the
  screen; an explicit zoom paints whatever is checked — the dialog says which case
  applies. `MAX_LABELS` still caps the walk.
- **Kartenstil** (§15) and **Inselnamen** default to what the screen shows. The sea
  chart paints its own paper, so **Hintergrund** is disabled for it.
- **Tiefsee abdunkeln** (default an) schaltet die Deep-Ocean-Dunklung im
  Export ab — dann ist der ganze Ozean in einer Farbe; der Comment nennt
  `Uniform ocean` nur dann. Die Ansicht bleibt immer Tiefsee-Look.
- **Hintergrund** dunkel (the app's `#12161c`) or weiß — for OCR-friendly files.

No coastline is stroked on the island PNG: the selection mark is a screen affordance,
not part of the picture. `exportWindow` fits the automatic size into
`EXPORT_MAX_PIXELS` (25 M px) and `EXPORT_MAX_SIDE` (12,000 px); the whole
148,518-region map lands at 4975 × 5024 px, i.e. ~10 px/hex — under the tile and
label thresholds, so an automatic export of a world map is flat and unlabeled no
matter the toggles. A chosen zoom skips the budget and may need more canvas than
a browser will allocate (the whole map at 16 px/hex is 7 728 × 7 804 = 60 M px):
that file is painted **in bands** — `renderSlice` paints `[y0, y1)` into a canvas
of a few M px (`bandRanges`), and `png-stream.ts` (`PngEncoder`) wraps the rows
into a PNG itself: IHDR, one IDAT per `CompressionStream('deflate')` piece, IEND,
with hand-rolled CRC-32 and unfiltered rows. This is csmapfx's own export shape
(`imageio.cpp`: a 500-row `FXImage`, `png_write_rows` streaming into the file),
so the limit moves from the browser's canvas to the file. Measured: the whole OCR
map at 16 px/hex in ~4 s / 12 MB, tiles and names included.
The re-paint does not touch the visible canvas or its pan/zoom: it builds its own row
index (y descending, then x ascending — the order tiles overlap in), reuses the
already-resolved island map for labels, and paints at `k = min(wish, budget, cap)`.
The pixel budget is checked after rounding, so the canvas that is painted is the one
the dialog promised.

Measured in the browser (`Andune.cr`, then `Karte_1474.cr`): plane PNG 544 × 832 px /
514 KB, island PNG 800 × 1120 px, view PNG 2040 × 1444 px /
2.1 MB, whole world map 4975 × 5024 px / 12.1 MB in ~15 s (paint plus encode — the
spinner and `zeichne PNG …` cover it, and the export buttons stay disabled until the
download is handed over). The `.cr` of the same map with one renamed island adds 45
lines, 45 `"Gresberg";Insel` tags, and changes no other byte.

## 6. Taschenrechner (route input)

csmapfx's "Taschenrechner" (`calc.cpp`): one input box that either evaluates an equation or, when the line starts with `NACH`/`ROUTE`, walks directions from the selected region and draws the walk as arrows on the map. portolan has the same idea as a prompt-input box floating at the bottom centre of the map (`#promptbox` over `#canvaswrap`).

**Grammar** (`src/route/route.ts`, a port of `FXCSMap::sendRouteCmds`, `map.cpp`): the first token, case-insensitive, must be `NACH` or `ROUTE`; then direction tokens `NW NO O SO SW W` (any case), with csmapfx's prefix cases — `O` also accepts any prefix of `OSTEN`, `W` of `WESTEN`. portolan additionally accepts the English aliases `E`/`NE`/`SE` for `O`/`NO`/`SO` (csmapfx is German-only; NW/SW/W are already identical in English, so the two sets carry no collision and may be mixed in one route). `PAUSE` — or any prefix of it, down to a lone `P`, as in csmapfx's `strncmp` — marks a turn end without moving — the arrows that follow keep their normal colour (portolan deviation: csmapfx greys them); an embedded `NACH`/`ROUTE` restarts from the start region; **any unknown token ends the route**, the rest of the line is not read — and portolan reports it: `parseRoute()` returns `stoppedAt` (the token as typed plus its index), and the chip appends „· „XY“ unbekannt“ in the route red instead of just the step count. Every unknown token is also highlighted where it was typed — not just the one that ended the walk, so later typos in the line are caught too (`unknownTokens()` classifies all tokens against the grammar): a transparent-text mirror layer (`.inputwrap` > `#routehl`, `white-space: pre`, scroll-synced with the input) paints a route-red pill (`#ff6257`, the colour of the route arrows and the destination pin) behind each token's character span — the input's own glyphs stay the visible ones. The calculator marks its offenders the same way: a syntax error carries the stripped-text position of the offending character (`ExprResult.pos`), and `failedTokenRange()` maps it back through the whitespace to the word around it — „1+2+KÄSE“ pills KÄSE, „sqrt 4“ the sqrt keyword, a stray `)` the character itself. A syntax error that fails **at the end of the input** („1+“, „(1+2“, a lone „sqrt“) is an unfinished line, not a wrong one — it carries no position and pills nothing while typing; Enter still refuses, flashes and keeps the line. Semantic errors (division by zero, sqrt of a negative) have no token to blame and mark nothing. Strg+F (Cmd+F on Apple, matched by plain key) focuses the box and selects its text, like Strg+/ does for the search; a small `kbd` badge inside the box advertises it and fades once the box has focus, once the user types, or while the chip carries text. Offsets are csmapfx's: NW(−1,+1) NO(0,+1) O(+1,0) SO(+1,−1) SW(0,−1) W(−1,0) — the same six axial neighbours as `hex.ts`. A bare `NACH` is a valid route with 0 steps ("Regionen: 0", as csmapfx says).

**Name search in the box** (T3-style): a line that **starts with `/`** turns the box into a search — the text after the slash queries the search index (`searchPlaces`, §7: same ranking, umlaut and typo tolerance) and a result box (`#promptsearch`, rows via the `.hits` class and `hitRow()`) opens **above the pill**, styled like the box itself (dark panel, blur, border, shadow). ↑/↓ selects, **Enter appends the hit's route leg to the line** (`insertHitLeg`, the way a Shift+click makes the box the answer): a leading `/` line is replaced by `ROUTE <tokens>`, a mid-line `/name` token by its leg's direction tokens (the rest of the line stays); with **no selection** the box **flashes** instead — there is nothing to anchor the leg on, and the query having **no hits** flashes too, so a dead Enter is never silent; **Shift+Enter jumps to the region** (`jumpToHit`: other planes switch, islands frame) — a jump **keeps the line** (the route stays the user's text) and only **pauses the list** (`searchPaused`): the new selection re-parses the line, and the popover must not pop back up over the map; the next keystroke or ⌘/ resumes it; the appended tokens get a **trailing space** so the next direction can be typed straight on; Esc clears the query — or, mid-line, drops just the token; a blur or `Karte verwerfen` closes the box — and a map click that re-anchors the selection reparses the line but must not pop the list back open: the popovers (search and `$` sheet) belong to the **focused** box (`applyRouteInput` only renders them while `routeInput` has focus). A `/name` token **inside** a route line (`ROUTE O /Festland`) opens the same list for the token being typed. `/` collides with nothing: routes start with `NACH`/`ROUTE`, and an equation's `/` (`12/2`) is no trigger — only a `/` token is. A `/`-token is **not an error**: `unknownTokens` skips every `/`-token (no pill), the chip stays neutral, and Enter neither commits nor flashes — the popover explains the name while the line waits for the pick.

**Equations** (`src/route/expr.ts`): csmapfx embeds TinyJS; portolan uses a small recursive-descent arithmetic parser instead — numbers, `+ - * / % ^` (right-associative), parentheses, unary minus; the functions `sqrt min max avg sum median abs sign log log2 ln round floor ceil` (`log` base 10, `log2` base 2, `ln` natural; `min`/`max`/`avg`/`sum`/`median` take comma-separated arguments), the constants `pi` and `e`, and the variables `ans` (the committed answer, available with or without a selection) plus `x`, `y`, `plane` — the selected region's coordinates and plane; using one of those without a selection says „… ist nicht gesetzt“. Names are case-insensitive. Whitespace is free between tokens but ends every number and word (decided 2026-12-23): `1 2`, `10 000` and `ans 5` say „Unerwartete Zahl“, `5 ans` says „Unerwartetes Wort“, each pilling the token after the gap. A line of bare directions (`o o`) says „ROUTE oder NACH fehlt“ and pills nothing; the decimal separator is the point, as in programming languages — no decimal comma, no thousands separator. No `eval`/`new Function`, so a strict CSP stays fine. **Enter commits**: a successful formula's value becomes `ans` and the line clears — the answer thread carries it from there, the chip empties with the line; debounce ticks only read, so an uncommitted edit never re-references a value it just changed (`ans*2`, edited to `ans*3`, both compute against the same `ans`). A route line's Enter commits the same way, but its answer is the route's length: `route o o` sets `ans` = 2 and clears line and drawn arrows together, the thread keeps showing `route o o = 2` — Enter on a broken formula flashes the pill twice in route red (`.flash-error`) and leaves the line as it is; a route whose tokens run out at an unknown one is refused the same way — only a route that parses to its end commits, so a failed Enter never eats the line. Enter on the **empty** line clears the saved answer — the stack disappears with `ans`, and an empty line is no mistake, so nothing flashes. Search lines keep their Enter (the popover's: append the hit's leg). **Line history** (shell-style, memory only): every committed formula or route line is kept raw (oldest first, consecutive duplicates skipped, capped at 100) and ↑/↓ walk it while the box is not a `/` query — the popover keeps those keys for its hits. Browsing saves the current input as a draft; ↓ past the newest line or Esc restores it, typing ends the browsing, and Enter on a browsed line commits it like any other. Errors come back as values and show in the result chip; syntax errors pill their word (§7) — a line that merely runs out of input is unfinished, not wrong, and pills nothing while Enter still refuses and flashes. The **answer stack** above the pill (`#ansline`) carries the last few commits — `1+2 = 3`, the formula and not just its value, which is why the chip empties after a commit — newest closest to the pill, capped at three (a fourth commit drops the oldest); a click on any line puts that formula back into the box for reworking, `ans` is the newest value so chaining follows the latest commit, and the `ansStack` rides the session across a reload. **The `$` cheat sheet** makes the vocabulary discoverable: a `$` **anywhere in a non-route line** — the last `$` is the token being typed, so `1+$sq` filters like `$sq` and Enter replaces just that token (`1+sqrt(`, the insertion lands mid-formula; a route line keeps its `$` as the unknown token) — or a click on the calculator glyph in the mode slot (browse mode) — opens a popover above the pill (`.hits` rows like the search's) listing the variables `ans`/`x`/`y`/`plane` — each with a short gloss and its **current value** (`letzte Antwort = 3`, „X der Auswahl — ohne Auswahl“) — the `REGION.<Attribut>` row (the region attributes below, inserted as `REGION.` for the attribute to follow) — and the whole catalog from `EXPR_HELP` (`expr.ts` — the parser's function list derives from the same table, so popover and grammar cannot drift; a unit test pins it): functions as signature + hint, the constants `pi`/`e`. A lone `$` shows the full sheet; the query filters over the signature (variables over their name, hints from three characters on), ↑/↓ selects, **Enter replaces the `$` token with the pick** — a function as `name(` with the caret inside the parens, the rest of the line stays — Esc drops the token and keeps the line; in browse mode Enter inserts at the cursor and any typing closes the sheet again. `$` collides with nothing (no grammar character) and Enter on a `$` line neither commits nor flashes.

**Region attributes** (`REGION.<Attribut>`, decided 2026-12-14): the subset of Vorlage's expression language (gulrak/pbemtools' Metabefehle, `EBase/Expression.cpp` — MIT) the calculator carries: `REGION.<Attribut>` reads a numeric CR tag of the **selected** region, `REGION[x,y].<Attribut>` one of any region **on the plane on screen** (the indices are expressions, as in Vorlage: `REGION[11+1,34]`), `REGION[x,y,z].<Attribut>` one on the plane `z` names exactly (Vorlage's third index). The prefix is mandatory as in Vorlage — a bare `Bauern` is an unknown word. `parse.ts` keeps every numeric REGION tag on the region as `Region.tags` (`Bauern`, `Silber`, `Unterh`, `Baeume`, …; string tags stay modelled fields), and `binary.ts` **v3** stores them in their own tag-key table plus a per-region payload (flag bit 4) — v2 binaries are dropped and re-parsed from the text (the React parse-worker fallback). Lookups fold names the way Vorlage's `IsEqual`/`Flatten` does: case-insensitive, spaces gone, umlauts reduced (ä→a ö→o ü→u ß→s) — `REGION.BAEUME` and `region.baeume` are one name; the fold reduces umlauts, it does not expand `ae`, so `Baeume` and `Bäume` stay different names, exactly as in Vorlage. Errors say what is missing: no selection → „REGION ist nicht gesetzt“, unknown attribute → „Unbekanntes Attribut „X“ der Auswahl“ / „… in Region x,y“ (a region without tags is found, its tags are simply none), missing coordinates → „Region x,y nicht gefunden“. `.` `[` `]` joined the pill's BREAK characters, so a path pills per component — an unknown attribute pills the attribute, not the whole path. **Autocomplete** makes the vocabulary discoverable while typing: a `REGION.` word reuses the `$` popover over the selection's tags — name and value per row, filtered substring-wise under the same fold; Enter or click replaces the word (the prefix stays), Esc dismisses the list for the line as it stands. It opens only while the word is not yet an attribute and at least one tag matches — a finished `REGION.Bauern` is a formula whose Enter commits, and `REGION.Käse` (no match) leaves the line to its error chip. The bracket form does not trigger: completing against another region's tags would mean resolving half-typed coordinates. Deliberately **not** carried over: Vorlage's metabefehle, variables, strings and the other objects (unit, schiff, …), its computed values (`Gewinn`, `Pool.X` — Vorlage derives them from unit data portolan does not parse; a later milestone), and its int32 quirks (`1+0.5 == 1`, string concatenation through `-`): portolan computes in `double` throughout. Tests: `test/expr.test.ts` (the REGION and autocomplete blocks), `test/cr.test.ts`, `test/binary.test.ts`, e2e.

**Drawing** (`MapView.setRoute` + `drawRoute`): one arrow per step — a round-capped line plus a filled triangle pointing at the next hex — each inset from both hex centres by a tiny margin (`ROUTE_PAD`, ~5 screen px, capped so arrows survive zoom-out) so consecutive arrows do not touch — and a map-pin teardrop at the route's end (red, dark outline and hole, tip on the hex centre, constant on-screen size). Each `PAUSE` additionally records the hex it ended a turn on, and `drawRoute` marks those with a numbered white badge (1, 2, …) — a pause landing on the destination hex drops its badge below the pin tip so both stay readable the moment the pause is set, and two pauses on one hex mark it once. Sizes are world units divided by the scale, so strokes stay constant on screen at any zoom; an arrow is blue when it touches open water at **either** end — the landing piece of a sea route (ocean → land) stays blue like the rest of the route, and a coastal departure (land → ocean) too; land-to-land stays the route red `#ff6257` (cyan would vanish on the ocean blue) — and the end pin follows the last arrow; arrows after a `PAUSE` keep their colour too — the pause shows up as the numbered turn badge, not as grey. Every route stroke — land red **and** sea blue, auto-navigation path, preview and calculator arrows — carries a casing: modern styles use dark `PATH_CASING #10141c`; the Seekarte uses a parchment halo plus dark-brown ink under muted rust/sea colours. The chart endpoint is a parchment compass mark rather than the modern map pin. Drawn last in `draw()`, on top of labels. Vector strokes instead of csmapfx's arrow GIFs: crisp at any zoom, no new assets.

**Wiring** (`src/ui/calculator.ts`, React markup in `src/ui/react/CalculatorPanel.tsx`, session in `src/App.tsx`/`src/persistence.ts`): the box is hidden until a map is loaded. Input is debounced 150 ms — the map repaints shortly after typing pauses (routes parse and repaint cheaply, so the old 400 ms only made the chip feel laggy), Enter flushes at once. A route anchors to the **selected** region; without a selection the chip says „Hex wählen" (equations still work — csmapfx behaves the same). A drawn route keeps its own start (§20); a new click does not move it (formerly it **re-anchored** the route to the new selection — the arrows move with the selection, the typed text staying put. The **typed text is kept** while the map stays the same: a plane switch or a reload of the same report leaves the input alone (the arrows re-anchor once a region on the new plane is picked), and the text travels with the session save (`MapSession.route`) — a page reload restores the same map with the calculator line still in the box. Only a **different report** or `Karte verwerfen` clears it. The input is set in a monospace stack (`ui-monospace` first, on the `.inputwrap` so input and highlight layer inherit the same metrics) — a calculator wants a fixed grid. The prompt box — background, solid border, shadow and placeholder text — is transparent by default and fades in on `:hover`/`:focus-within`, so it never sits over the map when it is not being used. The result chip follows: it carries no background of its own while the box is transparent (readable via text-shadow) and becomes a solid pill only once the box has one. For discoverability it is not fully invisible at rest: a white dashed outline (75 %) marks the slot.

Deliberate deviations from csmapfx: own expression evaluator instead of TinyJS; vector arrows instead of GIF sprites; anchored to the clicked selection instead of a keyboard-moved marker. The PNG export scopes _ganze Karte_ and _gewählte Insel_ do not paint the route (the _Ansicht_ scope goes through the live canvas and includes it).

## 7. Suche (name search)

There is no search block in the sidebar. Search lives only in the prompt box (§6): a leading `/` or a `/name` token in a route line queries every named region of the report and the named islands of the plane on screen, and the result popover opens above the pill. The sidebar blocks are _Übersicht_, _Insel_, _Export_, _Region_ and, last, the terrain legend behind _Region_. (Corrected 2026-12-19: this section previously claimed a **Suche** block above _Insel_.)

**Index & matching** (`src/search/search.ts`, pure): `buildSearchIndex` collects the named regions of **all** planes (a hit on another plane switches to it before the jump) and the `IslandLabel`s of the current plane (named landmasses, with their world-pixel bounding box); unnamed regions and islands are not searchable — they have no name to type. Each entry is stored lower-cased twice: once with umlauts expanded (ü→ue, ß→ss) and once with them reduced to the base letter (ü→u), so „muhl", „muhlheim" and „Mühlheim" all find Mühlheim. `searchPlaces` is a substring match against both forms; prefix hits rank before substring hits, then shorter names, then islands before regions, then alphabetical. **Typo tolerance**: when the substring pass returns fewer than 3 hits, a bounded Damerau (OSA — a transposition counts as one edit) distance runs over every entry against both folded forms and takes the better; the budget follows the name length (≤5 chars: 1 typo, ≤10: 2, beyond: 3) with a length prefilter and a row-minimum abort. Fuzzy hits rank after all exact ones, ordered by distance, and the row marks them with „≈". Capped at 30 rows with a „… und N weitere" overflow line; a few thousand entries scan in well under a millisecond, so the query needs no debounce. Each row leads with an icon: regions carry a **hexagonal terrain swatch** — the map's own cell shape (pointy top, `clip-path`, dark rim via a full hexagon behind the 1px-smaller tile hexagon) filled with the terrain colour and, while the sprites are loaded and the tile toggle is on, the csmapfx tile (`applyTerrainSwatch`/`terrainSwatch` are shared with the legend, whose swatches are the same hexagon, 12 px), islands a mountain glyph tinted land green — island rows set name and kind label in bold so they pop out among the regions of one query. The **literal query span inside a name** is marked (`.hl`, accent colour and weight — `appendHighlightName`; umlaut-folded and fuzzy hits have no literal span and stay plain), the keyboard-selected row carries an **accent tint with a left bar**, and the popover ends with a **key-hint footer** (↑↓ wählen · ⏎ als Weg einfügen · ⇧⏎ springen · Esc schließen) pinned below the scrolling list (`#promptsearchwrap` is the panel: the `ul` scrolls inside it, the hint never scrolls away). The kind label (`<island> · (x,y)` — the named island the region sits on, after the `Insel` flood and sidebar renames, and only for regions on the plane on screen, since the island map is per-plane; no `Region`/`Insel` type prefix, the terrain swatch and the bold island rows carry the type — versus `N Hex` for an island's area) keeps the colorblind-safe colour coding: land green for islands, accent cyan for regions. The active row's route distance is set apart in route red. Tests: `test/search.test.ts`.

**Jump** (`src/ui/calculator.ts`, React `CalculatorPanel`/`App.tsx` + `MapView`): a row activates by click (append the leg), **Shift+click jumps to the region** — the mouse counterpart of Shift+Enter, working with or without a selection — or ↑/↓ + Enter, Esc clears. The rows and index serve only the prompt box's `/` search (§6) — there is no second surface; its popover opens over the calculator pill and picks append the hit's route leg to the line (`insertHitLeg`; a jump remains the no-selection fallback). Strg+/ (Cmd+/ on macOS, matched by physical key so German layouts work too) focuses the field — Ctrl+F belongs to the calculator box (§6) — and only while a map is loaded; with none the index is empty. A small `kbd` badge inside the field (⌘/ on Apple, Strg+/ elsewhere) advertises the shortcut and fades out as soon as you type. A region hit runs through `view.selectRegion()` — the same path a pointer click takes (`selectedRegion`, outline, `onSelect`, so detail panel and route re-anchor follow) — and `view.flyToCell()` eases the viewport over ~320 ms (smoothstep, geometric zoom interpolation, zooming in to at least 1 but never out). A hit on another plane sets `pendingJump` and switches the plane select; the plane handler selects and flies once `setData` has drawn the new plane. An island hit deselects (an island is no region) and frames the landmass with `view.flyToBounds()`. Any wheel, pan, `setData` or newer flight cancels a running one. The index is rebuilt when a map opens and on plane switches (the island half belongs to the plane) and cleared by _Karte verwerfen_. Nothing is persisted.

**Auto navigation** (`src/route/astar.ts`): A\* powers the hover/popover **preview** and the leg a search hit **appends to the calculator line** (§6) — the overlay-path commit (Shift+Enter → `commitRoute`) is gone; the line is the answer. The walk mirrors `parseRoute` (PAUSE does not move, an embedded NACH/ROUTE restarts at the selection) and starts at the line's current end. csmapfx has no goal-directed routing to port (its `scout.cpp` is a genetic algorithm — a population of 12-leg sea-scout walks rated by visited ocean hexes, mutation and crossover — for exploring coastlines, not an A→B route; its only wiring is commented out), so this is portolan's own: **A\*** over the infinite hex grid with the axial neighbours of `hex.ts`, a binary heap, f-ties broken towards the goal, and an expansion budget (500 000) because a walled-off goal on an unbounded grid would wander forever. **Land and sea, with the sea as the fallback**: `routeCost(mode, terrain)` turns a terrain into passability — **land** crosses everything that is not open water or an unbreakable wall (the island flood's land definition plus `wall`; ice, passages, halls and fog count as land, the viewer does not know better; `Dichter Nebel` blocks like a firewall, decided 2027-01-02; firewall, `Dichter Nebel` and `Wand` cannot be part of a territory either), **sea** crosses open water only (`ocean` and the empty cells the viewer paints as ocean; land, ice, mahlstrom, firewalls and walls block ships — pack ice stops ships in Eressea too). Costs stay uniform at 1, which is regeltreu: on land the terrain does not change movement (wiki.eressea.de „Reisen“ — every region costs one turn; streets are the later refinement, §9). The mode therefore **follows the start cell**: a start on open water (ocean or an empty cell — a ship's position) tries the **sea route first**, a start on land the **land route first**; the other mode is always the fallback, so island hits route over water automatically and a land route to open water falls back to the sea instead of cutting across a continent. The status line names what a Shift+click appended („Landweg: N Hex“ / „Seeweg: N Hex“); **Alt forces the sea route** in the preview and the appended leg. **Hover preview** (only without a tool or in the route tool, decided 2027-01-01: the other tools use Shift themselves): while Shift is held and a region **on the current plane** is selected, every hovered region (ocean cells included — a sea route into open water is the point) draws its route from the selection as a **dashed, thinner sketch without the pin and without arrowheads** (the heads belong to the committed path), recomputed only when the hovered cell changes and on a reduced expansion budget (77777 — it is interactive; the committed route keeps the full 500 000). Alt held while Shift forces the sea preview. **The chip carries the preview's distance**: while a preview is active (hover sketch or popover hit) the result chip appends „**+N Regionen**“ — the hex distance from the chain's current start to the preview's goal — in the accent colour, right where the line is typed. A route line reads „3 +2 Regionen“ (3 typed steps, +2 to the goal), a search line or a bare `ROUTE` shows the delta alone („+2 Regionen“), an equation keeps its value (the delta belongs to the route/search world); the noun agrees with the number before it („+1 Region“). The delta is the same `previewHexes` both preview sources set, so hover and popover read alike. **The active search row shows its route distance** too: only the keyboard-selected row (↑/↓; a fresh render selects the first) appends „N Hex“ in route red — the A\* distance from the chain's start to that hit's goal, on the same anchor the preview uses, with a 77777-expansion row budget. Computing every row's distance ran thirty A\* searches per render and blocked the GUI thread, so the single computation follows the cursor selection. **A partial path is not silent**: when there is no way through (or the budget is spent), the row shows the true distance's lower bound as „≥N Hex“ — the `≥` marking that the goal lies at N or beyond (the search reached N-1). It is a true lower bound, not an artificial cap. Only a missing anchor or a goal on another plane shows no distance. **Shift+click chains the route into the calculator box — there is no overlay path for clicks any more**: the segment is computed like the preview was (from the chain's current start), written into the box as csmapfx tokens (`pathToTokens`: one direction token per step) and reparsed at once, so the route shows as calculator arrows (sea-hexes blue, land red) plus the status line's hex count; the hover preview is what you see before the click. **The selection stays where it is** (detail panel and route anchor do not move). **Shift+click on the selected region itself closes the loop**: the chain's current start routes back onto the selection and the segment is appended like any other. **Shift+click on the line's own end — its target — marks a pause instead**: csmapfx's pause token (`P`, any prefix of `PAUSE`) is appended to the line, once; a second click reports that the pause already stands there, and with no route line in the box the status reports that there is no line end to pause on. A Shift+click never lifts the selection. An empty box gets `ROUTE O NO …`, a box that already holds a route gets the tokens appended; an equation or plain text **blocks** the append — a Shift+click against such a box does nothing at all (no box write, no marker) and the status line warns „Box blockiert durch „…“ — Route nicht angehängt“; a `/` line commits as usual (Shift+Enter leaves the query untouched) but also blocks a Shift+click, since appending tokens to a query would overtype it; the line survives a reload with the session. **A `/name` token mid-line is a named waypoint**: `ROUTE O /Festland` opens the popover list for the token being typed; **Enter appends the picked hit's A\* leg** (`insertHitLeg`): the token is replaced by the leg's direction tokens — computed from the line's current end, the walk mirrored from `parseRoute` (PAUSE does not move, an embedded NACH/ROUTE restarts at the selection) — the rest of the line stays, and any **other** name token in the line takes the best search hit, so one Enter resolves the whole line. The line stays the source of truth and the arrows follow. With no selection the box flashes instead (as a leading `/` Enter does). Unresolved — no hit, no way (the partial path pins as a ghost), another plane — the status line says why; the token keeps its pill meanwhile. Only inside a route line; a leading `/` is the popover's own query. **The line is the chain**: `routeAnchor` follows the calculator line — whenever the box parses as a route, the next start is the line's end (`applyRouteInput` re-derives it), so a reload with a selection and a `ROUTE` line continues at the line's **goal**, not at the selection; a plain click re-anchors the line to the new selection and the chain continues from wherever the line now ends; an empty line ends the chain (the next route starts at the selection). A plane switch or _Karte verwerfen_ ends it. The `/` popover gets the same live preview: while the box is open and a region on the current plane is selected, the **active hit** (moved with ↑/↓, set on every keystroke) draws its path from the line's current end like the hover sketch does, Alt re-draws it in sea mode. While the popover is open the search owns the preview slot — the map hover stands down — and closing the box (Esc, jump, blur) clears it. The hover preview dies with Shift, with the window losing focus, with a plane switch or _Karte verwerfen_. A selection never anchors across planes either (the hover preview, Shift+Enter and the Taschenrechner route all guard `selected.plane === currentPlane` — a stale selection from before a plane switch would otherwise read as coordinates on the new plane's grid). The `enter` hook carries the mode into A\* (costs ≥ 1 keep the heuristic admissible; `Infinity` walls a cell off); the start is seeded without a check (a sea route leaves from a coastal region — an inland start simply finds no way out) and only a sea route's goal cell is exempt (it ends by landing; a land route must reach its goal over land). **Kein Weg** (an island to an inland goal, a walled-off target): A\* then reports the **best partial path** instead of nothing — `findPathDetailed()` walks the cameFrom chain of the closed node closest to the goal — and the preview draws it in its mode's colour ending in a **red ✕**; the **cursor turns into a red ✕** over the blocked hover (`setBlockedCursor`, the platform's not-allowed as fallback); the status suffix reads „· kein Weg — Teilpfad N Hex“ in the route red (`#status.warn`), and a failed commit paints its status line the same red. Commit, failure and pause messages pin the status line (`showStatus`) until the pointer moves to another cell or a fresh live preview supersedes them, so releasing Shift does not replace them with the hover line. A failed **append** (Shift+click or a `/name` Enter) additionally pins the partial path on the map — the same dashed sketch with the red ✕, but as a **ghost** (`MapView.setGhost`) that survives hover, key state and mouse leave: it is superseded by the next preview, the next commit, a new selection, a route line or an empty line in the box, a plane switch or _Karte verwerfen_. When both modes fail, the partial path that ended **closest to the goal** wins the display. `test/astar.test.ts` covers contiguity, optimality, walls, detours, the budget and both modes. An island hit aims at the landmass cell nearest the label's bounding-box centre; a hit on another plane is refused with a status line (no cross-plane travel, as in Eressea). **Drawing**: the committed route draws as calculator arrows (sea-hexes blue, land red); the A\* traces are the dashed preview (`strokePath`) and the ghost of a failed append. The solid overlay path (`MapView.setPath`/`drawPath`, one connected line through the hex centres with a pin and arrowheads at direction changes) remains in the renderer, but nothing commits it any more — the line is the answer.

## 8. Rechtsklick (Kontextmenü)

Der Rechtsklick auf eine Region öffnet ein Kopiermenü — portolan's Version von csmapfx' `FXCSMap::onPopup` (`map.cpp`): nur die Zwischenablage-Hälfte, ohne die Bearbeitungs-Einträge (Umbenennen, Insel benennen, Terraformen/Löschen — der Viewer editiert nicht).

**Trigger** (`MapView`): nur der **Linksklick** selektiert (`onPointerUp` filtert `e.button !== 0`); Rechts-Drag pannet wie gehabt und erzeugt kein Kopiermenü, ein Rechtsklick ändert die Selektion nie (wie in csmapfx, wo die rechte Maustaste popuppt und sonst nichts tut). `dragged` unterdrückt auch ein `contextmenu`, das der Browser erst nach `pointerup` auslöst. Der `contextmenu`-Handler pickt die Region unter dem Cursor auf dem **aktuellen Plane**; ohne Region bleibt das **native Browser-Menü** stehen (wie in csmapfx: sein Popup returnt 0 ohne Region). Mit Region wird das native Menü unterdrückt; ein früh auslösendes `contextmenu` bei `mousedown` wird auf `pointerup` verschoben und dort nur bei unverändertem Klick mit `onContextPick(region, clientX, clientY)` geöffnet.

**Menü** (`src/MapCanvas.tsx` React, `#ctxmenu`): ein fixes Panel am Cursor, geklemmt in den Viewport, Einträge als Label + Wert — **Koordinaten, Name, Terrain, Insel**; Einträge ohne Wert (kein Name, keine Insel) fehlen, wie csmapfxs Popup nur vorhandene Felder listet. Die Einträge liefert `copyEntries()` (`src/copy.ts`, pure, `test/copy.test.ts`): Koordinaten copyen als **`x,y`** — csmapfxs Clipboard-Format, nicht das Detail-Panel's `(x, y) · Ebene n`; Terrain wie im Detail-Panel (`terrainRaw` vor `TERRAIN_LABELS`); der Inselname resolve-t über die `Insel`-Flood und die Sidebar-Renames (`view.islandNameAt`). Klick auf einen Eintrag → `navigator.clipboard.writeText` + Statuszeile („Terrain kopiert“, pinned via `showStatus`; Fehler rot). Mehrfach-Selektion existiert nicht (bewusst, vorerst) — csmapfxs Multi-Region-Popup („N Regionen“, Insel benennen für alle, Terraformen) hat kein portolan-Pendant.

**Schließen**: Klick außerhalb, Esc, ein zweiter Rechtsklick (Capture-Phase, damit der Klick auf eine Region das frisch geöffnete Menü nicht sofort wieder schließt), Pan/Zoom/Fit (`onView`) und _Karte verwerfen_. Tests: `test/copy.test.ts`, e2e „Rechtsklick auf eine Region öffnet das Kopiermenü“ (Such-Jump auf Testheim, Rechtsklick im Canvas-Zentrum, Clipboard-Inhalt `0,0`) und „React-Rechts-Drag pannet ohne Kopiermenü“ (kein Menü während des Drags, Viewport um den Drag versetzt).

## 9. Known gaps / next decisions

- **`*.cr.bz2`**: many players get bz2-compressed reports. Browsers cannot
  decompress bzip2 natively; needs a WASM decoder (or ask users to unpack).
  gzip/zip would be trivial with `fflate`, but that is not the common format.
- **CR dialects**: only the current Eressea server output is covered. Older E1/E2
  reports and csmapfx's own saved "map CRs" may need fixture coverage.
- Region **ids** are base36 in some dialects; we keep the tag value verbatim.
  (Party/unit ids are base 36 in NRs and messages but base 10 in CRs — §1.)
- Duplicate (x,y,plane) regions (merged reports) currently both draw; last one
  wins for hit testing. Real scale: the 1474 full-map report has 111 such cells.
- Later milestones: region names and `x:y` coordinates at zoom (done), island labels (done, from `Insel`
  tags — unnamed islands have no name to show), right-click copy menu (done, §8) and hover marking of a whole
  island (done), travel arrows from the Rechnerleiste (done, §6 — streets still open), name search (done, §7 — automatic routing via Shift+Enter with land/sea modes done, §7; street-accelerated walking — 2 regions on foot, 3 on horse along connected streets — is the open half), unexplored shading, unit/faction
  overlays, minimap, region detail panel reading raw tags, order export (out of
  scope for a viewer).
- Export: no SVG (a whole map is 148k polygons), no clip of an arbitrary rectangle,
  and island names go back into the report only on the `.cr` export — the opened map
  in storage keeps the report as it was read. PNG export of a whole map takes ~15 s in
  a software-rendered browser.
- Deploy: static build (`npm run build`) is pages-friendly; `base: './'` already
  set.
- **Schifffahrts-Overlays**: decided 2026-12-09 — §10.
- **Changelog**: decided 2026-12-14 — §13.

## 10. Schifffahrts-Overlays (decided 2026-12-09)

Hafen, Leuchttürme, Schiffe und die Anlande-/Sturm-Regeln als Karten-Overlays.
Regelquelle: wiki.eressea.de „Schiffsreise", „Schiff", „Andere Gebäude" (Hafen,
Leuchtturm); Darstellungsvorbild csmapfx `map.cpp` (Region-Icons aus Flags) —
dessen GIFs werden nicht kopiert, die Icons werden als Lucide-Pfade
selbst gezeichnet.

**Entscheidungen:**

1. **Schiff = Rumpf-Silhouette + Konvoi-Badge**: game-icons.net (CC BY 3.0,
   Delapouite) — `Raft` für Boot, `Sailboat` für Langboot, `Trireme` für alle
   größeren Schiffe (Karavelle, Galeone, Drachenschiff, …); bei `Anzahl > 1` ein
   kleines „×N“-Badge am Icon (Konvois bis 777 Schiffe im Fixture sonst
   unsichtbar). `Kueste` wird nicht rotiert (Flimmer bei sechs Richtungen) — die
   Küstenrichtung steht im Hover-Text. Das Icon steht für den größten Rumpf
   (decided 2026-12-31, vorher der größte Konvoi), unter gleichen für den
   größeren Konvoi; „×N“ zählt diesen Konvoi. Die Küstenwahl im Routen-Panel
   (§20) wählt je Küste genauso.
2. **Anlandungs-Ring nur küstennah**: gestrichelte Ozean-Kanten in
   Route-Rot (`#ff6257`) an Landhexes mit Ozean-Nachbar, die Ebene/Wald sind **oder** einen
   fertigen Hafen haben. Der Strich liegt **im Wasser davor** (decided 2026-12-27,
   `shoreEdges`): das Landfeld ist mit Name und Symbolen schon voll. Die „Seekarte“
   zeichnet stattdessen einen Sandstrand (§15). Binnen-Ebenen/Walde bleiben unmarkiert: ein Schiff
   erreicht nur an den Ozean angrenzende Hexes, und ~60 % des Kontents zu ringen
   wäre Rauschen. Ein Hafen auf Bergen bekommt trotzdem den Ring (die
   Hafen-Bedingung greift) — „Hafen enables landing in jedem Terrain" bleibt
   abgebildet.
3. **Keine Legende, Hover-Text**: die Statuszeile identifiziert beim Hovern das
   Symbol („Hafen (im Bau)", „Leuchtturm (Größe 100, Radius 3)",
   „Karavelle ×77"). Ein Legenden-Panel nur als späterer Nachrüster, falls sich
   etwas als unklar erweist.
4. **Vier Checkboxen, alle per Default an**, Zustand in `settings.ts`:
   _Häfen & Leuchttürme_ / _Schiffe_ / _Anlandbarkeit_ / _Leuchtturm-Radius_.
   Die csmapfx-Durchschiffungs-Spur (`DURCHSCHIFFUNG` → `shiptravel`, 524× im
   Fixture) ist **nicht** dabei — offene Option, Daten liegen bereit.

**Datenbasis (verifiziert an `test/fixtures/real/Report_1474.cr` und am
Server-Quellcode `github.com/eressea/server`):** Das CR-Format ist **flach** —
Kinderblöcke stehen zwischen zwei `REGION`-Headern und gehören der letzten REGION
(globale `MESSAGE`-Blöcke stehen vor der ersten REGION). Der Parser
(`src/cr/parse.ts`) braucht dafür nur eine `currentRegion`-Variable, keinen
Indentation-Stack. `SCHIFF` trägt `Typ`, `Anzahl` (Konvoigröße), `Groesse`
(**= Bauholz**, nicht Kapazität — Boot 5, Langboot 50, Trireme 200, Galeone 2000;
der Server lässt das Tag bei 0 weg → Parser-Default 0), `Kapitaen`, `Partei`,
`Kueste` — plus `Schaden` (%; 97× im Fixture) und, nur für die eigene Partei,
`capacity`/`cargo`/`speed` (`creport.c:690–716`). `Kueste` ist das Server-enum
`direction_t` (`kernel/direction.h`): **0=NW 1=NO 2=O 3=SO 4=SW 5=W**, steht nur
bei Schiffen in **Landregionen** und ist die Richtung, aus der das Schiff kam
(„Ostküste”; `move.c:set_coast` = `reldirection(rnext, r)`); Ablegen ist in
`Kueste ± 1` erlaubt (`move.c:1843–1851`). `BURG` mit `"Hafen";Typ` /
`"Leuchtturm";Typ` plus `Groesse`: Hafen funktioniert erst **voll ausgebaut**
(max. Größe 25), Leuchtturm wirkt **ab Größe 10**. `wahrerTyp` = wahrer Typ
des Gebäudes (bei Illusion ist `Typ` der scheinbare; nur eigene Gebäude haben
Namen → `creport.c:812–826`) — der Parser nutzt `wahrerTyp ?? Typ`.
**Hafen kommt pro Region nur einmal vor** (78 Blöcke / 78 Regionen im Fixture),
**Leuchtturm
nicht** (112 Blöcke / 110 Regionen; eine Region hat 3, Größen 1/10000/100000) →
das Model trägt ein `lighthouses[]`-Array. Fixture-Zahlen: 1803 SCHIFF-Blöcke
(180 Konvois, 247 mit Kueste, 97 mit Schaden), 524 shipTravel-Regionen, 78 Häfen
(alle Größe 25), 110 Leuchtturm-Regionen (Größen 1–302809). Caveat: der Report
ist persönlich — nur eigene Schiffe und nur sichtbare Gebäude; die Overlays sind
eine Sicht, keine Weltkarte.

**Regeln, die die Overlays abbilden:** Anlanden (>Boot) nur in Ebenen/Wald, sonst
nur mit Hafen; Attempt in ungeeigneter Region → Schaden. Abtreiben durch Stürme
passiert **nur auf hoher See** (Ozean ohne Land-Nachbarn) — Küstengewässer sind
sicher und bereits farbig unterschieden (`COASTAL_OCEAN` hell vs. `DEEP_OCEAN`
dunkel), brauchen also keine eigene Markierung, nur Hover-Erklärung. Leuchtturm ab
Größe 10 verhindert Abdrift im Umkreis `log10(Größe)+1` Hexe; ab Größe 10 gibt er
Insassen (≤4) Schiffssichtungen bis `1+log10(Größe)` Felder weit (Wahrnehmung ≥
Distanz×3). Der **Leuchtturm-Schutzbereich** ist eine graue Fläche + weißer
Umriss auf allen Hexes in diesem Radius (Union über alle wirksamen Türme —
überlappende Zonen mergen zu einer Fläche, kein Aufstacken), nur ab Größe 10 —
ohne die **Landregionen**: Abdrift passiert nur auf offenem Wasser, die Turm-
Hexe und alle anderen Land-Regionen bleiben unaufgedeckt, der Umriss läuft
entlang der Küste. Wasser-Regionen (Ozean, Mahlstrom — im CR echte Regionen)
bleiben in der Zone. Eine Näherung: Abdrift passiert nur bei _Fahrt_ über offenes Meer, und
nur im Report sichtbare Leuchttürme zählen.

**Zeichen-Kit:** Gebäude als Lucide-Stroke-Icons (`Lighthouse`, `Anchor`),
Schiffe als gefüllte Rumpf-Silhouetten von game-icons.net (`Trireme`,
`Sailboat`, `Raft` — CC BY 3.0, Delapouite; der Raft ohne Wasserlinie) im
512×512-Icon-Raum. Beides als `Path2D` aufs Canvas im Pin-Muster aus `drawPin`
(screen-konstant via `1/s`-Scaling, Casing `#12161c`: Stroke bei Lucide,
Stroke-under-Fill bei den Silhouetten). Slots nach csmapfx: Leuchtturm oben
rechts (warmes Weiß/Amber), Hafen oben links (gedimmt im Bau, `Größe < 25`),
Schiff unten Mitte mit Badge. Zonen-Fläche und Umriss zeichnen bei **jeder
Zoomstufe** (Wash, kein Icon); Rings und Icons erst ab einer Zoom-Schwelle
(44 px Hex — auf kleineren Hexen würden die 24/26-px-Icons fast voll sein).

**Umsetzung:** 1. ✅ **Parser** (erledigt 2026-12-09): `currentRegion`-
Attribution + `Region`-Felder (`harbor`, `lighthouses[]`, `ships[]`,
`shipTravel`), `src/cr` bleibt pure, Fixture-Unit-Tests (Anzahl/Typ/Kueste,
Hafen Größe 25 vs. 10, Leuchtturm-Größen, Illusion). Das Binärformat ist
**v2** (`binary.ts`: shipFlags-Byte + Per-Region-Payload, Schiffstypen
interned wie Namen/IDs) — alte v1-Binaries werden verworfen und aus dem Text
neu geparst (React-Parse-Worker-Fallback existiert).
2. ✅ **Icon-Kit** (erledigt 2026-12-09, Schiffe umgestellt 2026-12-10):
`src/render/icons.ts` konvertiert Lucide-`IconNode`s in `Path2D` (lazy —
`Path2D` ist browser-only); `drawIcon` stroked das Pin-Rezept (dunkle Casing
3.4 + Farbe 2). Die Schiffe sind game-icons-Silhouetten (512×512, CC BY 3.0):
`drawFilledIcon` casert mit dunklem Stroke (36 im 512-Raum) und füllt darüber.
Größen 24 px (Gebäude) / 26 px (Schiff), screen-konstant. Slots hex-verankert
(World-Px, damit sie beim Zoomen an ihrer Hex-Kante bleiben statt über die
zentrierte Beschriftung zu wandern): Hafen oben links, Leuchtturm oben rechts,
Schiff unten am Rand mit `×N`-Badge rechts daneben.
3. ✅ **Overlays** (erledigt 2026-12-09): `MapView.drawShipping` —
Leuchtturm-Schutzbereich zuerst (graue Fläche + weißer Umriss auf den
Union-Hexes im Radius `log10(size)+1`), dann Anlandungs-Ring (nur
ozeanzugewandte Kanten, `#ff6257`, seit 2026-12-27 im Wasser davor), dann Icons:
Hafen Navy `#2563eb` (im Bau Alpha 0.45), Leuchtturm `#ffd166`, Schiff
`#eef4f8` mit `×N`-Badge; Schwelle `SHIPPING_MIN_HEX_PX = 44`. Pure Regeln in
`src/render/shipping.ts` (`isLandingSpot`, `representativeShip`,
`shippingHover`, …) mit Unit-Tests; der Hover-Text hängt sich in
`src/ui/calculator.ts` an die Statuszeile; vier Checkboxen im Ansicht-Menü
(Default an,
persistiert in `settings.ts`). Synthetische Fixture
`test/fixtures/shipping.cr` + e2e-Hover-Test.
**Offen:** Der PNG-Export rendert die Overlays nicht (`export-image.ts` ist
bewusst kein `MapView.draw`); die DURCHSCHIFFUNG-Spur bleibt offene Option;
die Daten stammen nur aus persönlichen Reports.

## 11. Benutzer-Zonen (decided 2026-12-10)

Malebare Overlays neben den Schifffahrts-Overlays: hex-runde Zonen (Zentrum +
Radius) in der Optik der Leuchtturm-Schutzbereiche (farbige Wash-Fläche +
heller Umriss), verschieb- und löschbar, pro Report persistiert. Freie Form ist
späteres Mitglied der Shape-Union — der Renderer braucht dafür keinen Umbau.

**Freie Formen** entstehen derzeit nur durch die Umwandlung einer
Regions-Auswahl (§14, decided 2026-12-20); der Pinsel aus dem
unmerged `freie-zonen-pinsel`-Branch ist noch nicht übernommen.

**Kernidee: Die Leuchtturm-Pipeline ist formagnostic.** `src/render/zones.ts`
stellt die zwei geteilten Teile: `diskCells(center, radius)` (das
Frontier-Wachstum, ein Ring pro Schritt, Zentrum zuerst) und `zoneOutline`
(die Kanten, deren Nachbar nicht in der Menge liegt — die Silhouette der Zone;
Innenkanten fehlen, also mergen überlappende Zonen desselben Erzeugers zu
einem Wash). `lighthouseZone` darauf umgebaut (Verhalten bleibt, alte Tests
grün); die Land-Exklusion passiert vorgelagert (die Zellen enthalten nur
Wasser-Hexes), der Umriss läuft deshalb natürlich entlang der Küste.
Benutzer-Zonen sind der zweite Erzeuger, freie Form der dritte (Pinsel- oder
Polygon-Flüllung) — Renderer und Umrisscode ändern sich dann nicht.

**Datenmodell** (`src/render/zones.ts`):

```ts
interface UserZone {
  id: string;
  plane: number; // Zonen leben auf einer Ebene, wie die Selektion
  color: ZoneColorId; // Palette oder `#rrggbb`, s. u.
  shape:
    | { kind: 'disk'; center: { x: number; y: number }; radius: number }
    | { kind: 'free'; cells: [number, number][] }; // später
  label: string; // Beschriftung, '' = ohne Text (s. u.)
  hidden?: boolean; // Augen-Schalter in der Liste
}
```

Die Union hält die Editierbarkeit: bei `disk` ist Verschieben ein neues Zentrum,
Ändern des Radius ein neues Radius-Feld; bei `free` ist die Zellliste
eingefroren. `MAX_ZONE_RADIUS = 10` (Entscheidung 2026-12-10),
`clampZoneRadius` clampst beim Zeichnen und beim Laden.

**Werkzeug-Panels** (Entscheidung 2026-12-29): Zonen-, Pin- und
Auswahl-Panels erscheinen wie in der vorherigen UI oben rechts über
`#canvaswrap` (12 px von oben/rechts, 240 px breit, `z-30`), nicht in der
Sidebar.

**Interaktion.** Expliziter Tool-Modus (`CircleDashed`-Button im Header,
aktiver Zustand über `aria-pressed` + Akzent-Klassen; Esc **oder Rechtsklick**
verlässt den Modus — im Modus öffnet der Rechtsklick kein natives Menü und
kein Kopiermenü; Panel mit Farbstreifen und Zonenliste):

- Ein Geste zeichnen: Druck setzt das Zentrum, Drag zeigt den Radius als
  Live-Wash (Hexdistanz, auf 10 begrenzt), Loslassen bestätigt. Ein Klick
  ohne Drag gibt Radius 0, also ein Hex.
- Das **mittlere Hex** (der Kern-Hex-Umriss) ist der Griff der Zone
  (Entscheidung 2026-12-15): ein Drag dort verschiebt die Zone (oberste
  zuerst), der Hover über ihm zeigt den Greif-Cursor. Ein Drag auf dem
  Zonenkörper zeichnet eine **neue Zone über die bestehende** — so lassen
  sich Zonen im Radius einer anderen platzieren; ein Klick auf den Körper
  wählt nur (ein Klick, der keinen Radius wachsen ließ, legt kein Hex an).
  Der Modus besitzt die Karte: der Drag auf freiem Grund ist das
  Zeichen-Geste, Kart-Pan bleibt nur der Rechte-Drag — der beim Loslassen
  den Modus verlässt.
- Der **Resize-Griff** der gewählten Disk-Zone (Entscheidung 2026-12-15):
  ein screen-konstanter Punkt (gleiches Rezept wie der Mittel-Marker) in
  der Mitte der flachen Ostkante der Rim-Zelle, auf dem gezeichneten
  Umriss. Ein Drag ändert den Radius radial — `radius =
  clampZoneRadius(Hexdistanz Zentrum → Zeigerzelle)`, Live-Preview während
  des Drags, Commit beim Loslassen (`commitZoneResize`); der Hover zeigt
  den `ew-resize`-Cursor. Nur die gewählte Disk-Zone trägt einen Griff;
  freie Formen (noch nicht erzeugt) haben keinen Radius zum Ändern. Den
  Griff zurück ins Zentrum gezogen schrumpft die Zone auf ein Hex
  (Radius 0, Clamp).
- Klick wählt eine Zone (hellerer, dickerer Umriss), `Delete` löscht. Hover
  nennt sie in der Statuszeile („Zone · Rot · Radius 3", bei Beschriftung
  angehängt), wie `shippingHover`.
- Jede Zone trägt einen Mittel-Marker: einen screen-konstanten Punkt mit
  dunkler Casing in Zonenfarbe — bei der Disk im Zentrum, bei freier Form am
  Centroid der Zellmitten. Er folgt dem Verschiebe- und dem Zeichen-Preview.
- Keine Kollision mit Shift+click (Route): der Modus ist sichtbar gewechselt,
  die Route steht währenddessen still.
- Global ausblendbar (Entscheidung 2026-12-14): der Schalter am
  Zonen-Werkzeug (§8, `ViewSettings.userZones`) —
  ausgeblendet ist die Zone weg gezeichnet und nicht wählbar (wie der Augen-
  Schalter pro Zone: kein Hover-Name, kein Greif-Cursor); die Liste behält
  sie bei, Ausblenden löscht nichts.

**Beschriftung** (Entscheidung 2026-12-14, wie bei den Pins §12). Jede Zone
trägt eine Beschriftung — `label: string` am `UserZone`, Cap 60 Zeichen
(`MAX_ZONE_LABEL`, `clampZoneLabel`). Editiert im Zonen-Panel (Textfeld
`#zonelabel`, nicht auf der Canvas): Ist eine Zone gewählt (gezeichnet,
geklickt oder Listen-Zeile), übernimmt das Feld ihren Text und den Fokus —
`MapView.onZoneSelect` feuert das wie `onPinSelect`; jeder Tastenschlag
zeichnet neu und persistiert (`onZonesChange`), Enter und Blur beenden die
Bearbeitung einfach, der erste Esc blurrt nur das Feld. ENTF/Backspace im
**leeren** Feld löscht die gewählte Zone (Entscheidung 2026-12-15): eine
frische Zone landet mit Fokus im Feld, und im leeren Feld hat die Taste
nichts zu editieren — vorher verschluckte das Feld die Taste und `Delete`
griff erst nach einem Esc-Blur. Genauso für Pins (§12). Labels zeichnen
screen-space (Inselnamen-Rezept: Halo-Stroke + Fill, 12 px, zoomunabhängig)
zentriert über dem Mittel-Marker und teilen sich mit den Pin-Beschriften ein
Decluttering-Pool (`drawOverlayLabels`): eine Beschriftung deren Screen-Box
einer gezeichneten kollidiert, entfällt, die Zone bleibt sichtbar; Zonen sind
benutzergezeichnet und wenige, daher ohne eigenen Cap. Die Zonenliste zeigt
die Beschriftung statt der Füllzeile, wie die Pin-Liste.

**Farben und Zeichen-Reihenfolge.** Zwölf feste Farben (`ZONE_COLORS`, decided
2026-12-30), auf Meer und Land unterscheidbar, dahinter „eigene Farbe“ über den
Farbwähler des Browsers (`#rrggbb`); gleich für Zonen, Pins und Gebiete
(`ColorStrip.tsx`). Wash-Alpha
0.35 plus Umriss-Alpha 0.6 (Entscheidung 2026-12-10), dasselbe Rezept wie
`LIGHTHOUSE_ZONE_FILL`/`OUTLINE`, damit sich alles als eine Familie liest.
`drawUserZones` zeichnet neben `drawLighthouseZones`, unter den Schiffs-Icons.
Jede Benutzer-Zone trägt zusätzlich einen **Kern-Hex-Umriss** um ihren
Mittelpunkt — der Umriss des zentralen Hexes (bei freier Form das Hexagon am
Centroid), im gleichen Rezept wie der Rand; die Auswahl macht beides heller und
dicker (Entscheidung 2026-12-10). Dieses Hex ist seit Entscheidung 2026-12-15
zugleich der Move-Griff (Abschnitt _Interaktion_). Benutzer-Zonen mergen nicht mit
Leuchtturm-Zonen; Überlappung bleibt sichtbare Überlappung.

**Persistenz.** Das NameBook-Muster aus `settings.ts`, exakt wie die Inselnamen:
ein Buch (`portolan.user-zones.v1`) in localStorage, pro Report aufgeschlüsselt
(`reportId`). `readUserZones(report)` validiert jeden Eintrag (unbekannte Farbe,
malforme Shape, kein ganzzahliges Plane → Eintrag fällt raus; der Radius wird
auf 10 begrenzt, die Beschriftung auf 60 Zeichen — Bücher ohne Beschriftung
lesen sie als leer), `saveUserZones` ersetzt den Satz (leere Liste entfernt den
Eintrag).
Zonen-Editierungen fließen über `MapView.onZonesChange` zurück und persistieren
unter dem offenen Report; beim Öffnen (`show()`) kommen die Zonen mit der Karte
zurück, beim Ebenenwechsel folgt die Liste der Ebene.

**Kosten.** Pro Zone gecacht `{cells, cellSet, outline}` (`zoneGeometry`), neu
berechnet nur bei Bearbeitung. Radius 10 sind 331 Hexe; ein paar Dutzend Zonen
pro Frame sind billig, Routen zeichnen bereits pro Frame. Beschriftungen
laufen im geteilten Screen-Space-Pass (`drawOverlayLabels`) mit —
O(Pins + beschriftete Zonen) pro Frame. Keine Chunk-Cache-Invalidierung nötig.

**Umsetzung:** 1. ✅ `src/render/zones.ts` pure (`diskCells`, `zoneOutline`,
`hexDistance`, `clampZoneRadius`, `clampZoneLabel`/`MAX_ZONE_LABEL`, Palette,
`UserZone`, `shapeCells`, `zoneCenter`) + `test/zones.test.ts`;
`lighthouseZone` umgebaut. 2. ✅ Persistenz in `settings.ts` (`readUserZones`,
`saveUserZones`) + Tests (malformed Drop, Clamp, pro Report, Beschriftung).
3. ✅ `MapView`: `setUserZones`, `setZoneTool`, `setZoneColor`, `zoneAtCell`,
`selectZone`, `setZoneHidden`, `setZoneLabel`, `deleteZone`, `onZoneSelect`,
`drawUserZones` (nur aktuelle Ebene), `drawOverlayLabels` (Pin- und
Zonen-Beschriften, ein Declutter-Pool), Geometrie-Cache, Live-Draw-/Move-
Vorschau. 4. ✅ `src/ui/react/ZonePinPanel.tsx`: Tool-Button, Farbstreifen (aktiver Ring),
Beschriftungsfeld `#zonelabel`, Zonenliste (Augen-Schalter, Löschen, Klick
zentriert), Statuszeilen-Hover, Esc/Delete. 5. ✅ e2e: Zone zeichnen →
beschriften → Reload → Zone+Beschriftung noch da. Die React-Shell bindet dieselbe
API über `src/ui/react/ZonePinPanel.tsx` und `MapCanvas.tsx`.
**Offen:** Freie Form als Pinsel-/Polygon-Flüllung (Shape-Union-Mitglied, kein
Renderer-Umbau). Der PNG-Export rendert weder Schifffahrts-Overlays noch
Benutzer-Zonen (dieselbe offene Frage wie §10).

**Rechtsklick und Rechts-Drag** (decided 2026-12-30, alle Werkzeuge): Nur der
Rechtsklick ohne Bewegung verlässt das Werkzeug; der Rechts-Drag verschiebt die
Karte, das Werkzeug bleibt an (`MapView.onToolExit`). Der Links-Drag gehört dem
Werkzeug.

## 12. Benutzer-Pins (decided 2026-12-11)

Punkt-Markierungen mit Beschriftung — das punktartige Gegenstück zu den Zonen
(§11): ein Hex, eine Farbe aus der Zonen-Palette, eine Beschriftung, eine
Ebene. Gesetzt wird per Klick im Pin-Modus (Tool-Button neben dem
Zonen-Button, `MapPin`-Icon); die beiden Werkzeug-Modus schließen sich aus
(`MapView.overlayTool: 'none' | 'zone' | 'pin'` als Union statt zweiter
Boolean). Drag auf einen Pin verschiebt ihn; Druck auf offenes Land setzt
einen neuen Pin und armiert ihn zum Verschieben, ein Drag direkt nach dem
Klick justiert die Stelle.

**Beschriftung.** Editiert im Pin-Panel (Textfeld, Cap 60 Zeichen =
`MAX_PIN_LABEL`), nicht auf der Canvas: Ist ein Pin gewählt (gesetzt,
geklickt oder Listen-Zeile), übernimmt das Feld seinen Text und den Fokus.
Jeder Tastenschlag zeichnet neu und persistiert (`onPinsChange`); Enter und
Blur beenden die Bearbeitung, der erste Esc blurrt nur das Feld, der nächste
verlässt den Modus. ENTF/Backspace im leeren Feld löscht den gewählten Pin —
dieselbe Ausnahme wie die Zonen (§11, Entscheidung 2026-12-15). Labels zeichnen screen-space (Inselnamen-Rezept: Halo-
Stroke + Fill, 12 px, zoomunabhängig) neben dem Pin-Kopf, mit greedy
Decluttering — eine Beschriftung deren Screen-Box einer gezeichneten
kollidiert, entfällt, der Pin bleibt sichtbar; höchstens 60 Beschriftungen
(`MAX_PIN_LABELS`).

**Zeichnen.** Der Pin-Glyph ist die Routen-Pin-Silhouette (`drawPin`) in
Palette-Farbe, screen-konstant, über den Schifffahrts-Overlays (`drawPins`
nach `drawShipping`), nur auf der aktuellen Ebene; der gewählte Pin trägt
einen weißen Ring um den Kopf. Beschriften zeichnen zuletzt
(`drawOverlayLabels` nach `drawIslandNames`; der geteilte Pass mit den
Zonen-Beschriften stammt aus der Zonen-Beschriftung, Entscheidung
2026-12-14). Ein globaler Schalter (am Pin-Werkzeug,
`ViewSettings.userPins`, Entscheidung 2026-12-14) blendet alle Pins aller
Ebenen aus — wie bei den Zonen (§11): weg gezeichnet und nicht wählbar, die
Liste behält sie.

**Persistenz.** Dasselbe NameBook-Muster wie die Zonen (§11): ein Buch
(`portolan.user-pins.v1`) in localStorage, pro Report aufgeschlüsselt.
`readPins(report)` validiert jeden Eintrag (unbekannte Farbe, nicht ganzzahlige
Koordinaten, fehlende id → Eintrag fällt raus; die Beschriftung wird auf 60
Zeichen begrenzt), `savePins` ersetzt den Satz (leere Liste entfernt den
Eintrag). Zonen- und Pin-Buch teilen die `readBook`/`writeBook`-Helper in
`settings.ts`. Pins kommen mit der Karte zurück (`show()`), die Liste folgt
der Ebene beim Ebenenwechsel, beim Schließen verschwinden sie.

**Kosten.** Pins sind Einzelzellen — kein Geometrie-Cache nötig (anders als
Zonen). Hit-Testing ist ein String-Vergleich pro Zelle. Zeichnen ist
O(Pins) pro Frame, das Label-Cap begrenzt den Text-Pass.

**Umsetzung:** 1. ✅ `src/render/pins.ts` pure (`UserPin`, `clampPinLabel`,
`MAX_PIN_LABEL`) + `test/pins.test.ts`. 2. ✅ Persistenz in `settings.ts`
(`readPins`, `savePins`, geteilte `readBook`/`writeBook`) + Tests (malformed
Drop, Clamp, pro Report). 3. ✅ `MapView`: `overlayTool`-Union (statt
`zoneTool`), `setPins`, `setPinColor`, `pinAtCell`, `selectPin`,
`setPinHidden`, `setPinLabel`, `deletePin`, `drawPins`, `drawOverlayLabels`,
`onPinsChange`/`onPinSelect`. 4. ✅ `src/ui/react/ZonePinPanel.tsx`: Tool-Button,
Farbstreifen, Beschriftungsfeld, Pin-Liste (Augen-Schalter, Löschen, Klick
zentriert), Hover-Status, Esc/Delete. 5. ✅ e2e: Pin setzen → beschriften →
Reload → Pin+Beschriftung noch da. Die React-Shell verwendet dasselbe
`ZonePinPanel.tsx`-Panel und die Report-Persistenz über `MapCanvas.tsx`.
**Offen:** Der PNG-Export rendert keine Pins (bewusst out of scope,
Entscheidung 2026-12-11; dieselbe offene Frage wie §10/§11). Import aus einer
Koordinatenliste (`x,y,Beschriftung` zeilenweise) ist out of scope
(Entscheidung 2026-12-11).

## 13. Changelog (decided 2026-12-14)

Users sollen sehen können, was sich geändert hat. Quelle ist `CHANGELOG.md`
im Repo-Root — dieselbe Datei, die GitHub rendert, keine separate Pflege.
Einträge tragen **Datum statt Versionsnummer** (Entscheidung 2026-12-14):
es gibt keinen Release-Takt, Builds laufen über SHA + Datum (`__BUILD__`).
Der Dialog-Fuß nennt den laufenden Build.

**Redaktion (Entscheidung 2026-12-29):** Einträge bündeln nur nutzer sichtbare
Änderungen. React-Migration, Implementierungsdetails und einzelne Bugfixes werden
nicht einzeln aufgelistet, sondern höchstens als ein summarischer Punkt.

**Format (Teilmenge):** `## JJJJ-MM-TT` beginnt einen Abschnitt, `- ` einen
Punkt, eingerücktes `- ` einen Unterpunkt — der vorangehende Top-Level-Punkt
wird dann die Gruppen-Beschriftung (z. B. „Export:“ mit den Unterpunkten CR
und PNG). Innerhalb eines Punkts `**fett**`, Inline-Code in Backticks und
`[Text](Link)`, nichts weiter.
Alles andere (Titel, Fließtext) wird ignoriert — die Einleitung erklärt das
Format für GitHub-Leser. Der Parser `src/changelog.ts` ist pure und
unit-tested (`test/changelog.test.ts`, inkl. der echten CHANGELOG.md);
eingebettet wird über einen Vite-`?raw`-Import, damit das Changelog mit der
App-Shell in den PWA-Cache wandert und offline mitläuft.

**UI:** Icon-Button in der Topbar (`scroll-text`, „Versionshistorie“) öffnet
einen scrollbaren Dialog mit neuensten Einträgen zuerst, Copyright und
Build-Stempel im Fuß. Die Legacy-UI nutzt `<dialog id="changelogdlg">`; die
React-Shell verwendet `src/ui/react/ChangelogDialog.tsx` mit Base UI und denselben
IDs. Gerendert wird über die DOM-API beziehungsweise React-Elemente (kein
`innerHTML`), changelog-Text läuft nie als Markup.

**Zurückgestellt (Entscheidung 2026-12-14):** kein „Was ist neu?“-Dialog, kein
`lastSeenBuild` in localStorage — ein Update-Badge gibt es vorerst nicht. Das
Format lässt das später ohne Änderung zu; der Build-Stempel ist der Anker für
„neußer als“.

## 14. Auswahl-Werkzeug (decided 2026-12-20)

Drittes Overlay-Werkzeug neben Zonen (§11) und Pins (§12), nach csmapfx'
Region-Auswahl: Regionen markieren, um sie als Arbeitsbereich zu haben —
**flüchtig und nicht-destruktiv**. Die Auswahl wird nie gespeichert, die
Karte wird nie verändert, es gibt kein Entfernen und kein Merge (beide
bewusst verworfen, Entscheidung 2026-12-20: der CR-Export bleibt derivativ
und der Parser verlustbehaftet — ein Edit-Modell bräuchte einen vollständigen
Serializer).

**Geste:** Klick toggelt ein Hex, Drag malt (erstes Hex entscheidet
Hinzu-/Entfernen); nur Regionen der sichtbaren Ebene, leere Zellen nicht
wählbar; Esc/Rechtsklick beendet. Die Detail-Auswahl (`selectedRegion`)
bleibt unberührt. **Zeichnung:** Wash + Umriss aus `zones.ts` (`zoneOutline`)
in Akzent-Cyan, unter Route/Pins. **Panel-Operationen** (alle auf der
aktuellen Ebene): Alle · Alle Inseln · Keine · Invertieren · Erweitern
(+1 Ring) · Inseln (ganze Landmasse). „Alle Inseln“ nutzt die
Landmassen-Definition von `resolveIslands` (Flood-Stopp Ozean/Mahlstrom/
Feuerwand) — Auswahl und Karte meinen dasselbe. Ebenenwechsel leert die
Auswahl (`setData`).

**Pure Logik** in `src/render/selection.ts` (Set von `x,y,plane`-Keys,
`test/selection.test.ts`); `MapView` hält nur den Zustand und feuert
`onSelectionChange`. In der React-Shell bindet
`src/ui/react/SelectionPanel.tsx` dieselben Operationen als Overlay oben rechts über der Karte;
`overlayToolAtom` und `markedRegionsAtom` verbinden Werkzeug, Zähler, Legende
und PNG-Dialog. „In Zone umwandeln“ erzeugt eine freie Zone und wechselt zum
Zonen-Werkzeug; Zonen und Pins haben eigene React-Panels in
`src/ui/react/ZonePinPanel.tsx`.

**Abnehmer:** PNG-Bereich „markierte Regionen“ (§5: Fenster aus der
Bounds der Auswahl, native Kachelgröße, keine Ringe) und die Legende zählt
bei nicht-leerer Auswahl die markierten Hexe statt Insel/Gesamtkarte.

**In Zone umwandeln** (decided 2026-12-20): Die Auswahl wird zur
freien Zone (`kind: 'free'`, §11) — Zellen in Ebenen-Reihenfolge,
gestutzt auf `MAX_FREE_CELLS` = 777 (Entscheidung 2026-12-15, aus dem
unmerged `freie-zonen-pinsel`-Branch übernommen, zusammen mit
`clampFreeCells` und dem `parseZone`-Trim; der Pinsel selbst bleibt
dort). Danach leert sich die Auswahl und das Zonen-Werkzeug übernimmt,
damit die frische Zone gleich beschriftet werden kann. Farbe ist die
aktuelle Zonenfarbe.

**Mausrad** (decided 2026-12-30, `src/render/zoom.ts`): ohne Taste stufenlos um
den Zeiger (ca. 16 % je Raste), mit Shift fein (ca. 5 %), mit Strg eine feste
Stufe je Raste (`ZOOM_STEPS`, darunter 100 %). Ein Touchpad-Pinch kommt ebenfalls
als Strg + Rad an; er bleibt stufenlos und wird an den kleinen Deltas erkannt
(`NOTCH_DELTA`).

## 15. Kartenstile (decided 2026-12-27)

Das Ansicht-Menü wählt unter „Karte“ einen von drei Stilen. Er ersetzt die Checkbox
„Terrain-Bilder“; gespeicherte Einstellungen wandern mit (`tiles: false` wird
`plain`, sonst gilt der Standard `classic`).

| Name          | `MapStyle` | Aussehen                                             |
| ------------- | ---------- | ---------------------------------------------------- |
| **Schlicht**  | `plain`    | eine Farbe je Geländeart                             |
| **Klassisch** | `classic`  | die csmapfx-Regionsgrafiken, mit Animationen         |
| **Seekarte**  | `chart`    | gezeichnet nach dem Vorbild der alten Portolankarten |

`src/render/map-style.ts` hält alles, was vom Stil abhängt, als Daten: `flatColor`
(Gelände, dazu Tiefsee und Küstengewässer) und `StyleTheme` (Gitter, Schrift,
Inselmarkierung, Anlandbarkeit, Leuchtturm-Radius). Karte, Übersicht, Legende und
PNG-Export lesen dieselben Werte; es gibt keine Stil-Abfragen in den Overlays.

**Seekarte** (`src/render/chart.ts`):

- **Papier**: nachtdunkles Pergament, wo nichts bekannt ist. Hell war der erste
  Entwurf; dunkel heben sich auch weit herausgezoomt kleine Inseln ab.
- **Windnetz** (decided 2026-12-30): 12 Knoten auf einem Kreis, der jede bekannte
  Region einschließt, und einer in der Mitte, jeder mit jedem verbunden (Gold,
  Grün, Rot); die goldenen Hauptlinien laufen in den sechs Hex-Richtungen. Die
  **Kompassrose** zeigt statt N/O/S/W diese sechs (O, NO, NW, W, SW, SO) und steht
  dort, wo die bekannte Karte am meisten Platz lässt (`placeRose`). Ansicht →
  _Kompass mit Hex-Richtungen_ (vorbelegt); abgewählt kommt die vierteilige Rose
  mit N/O/S/W, auch im PNG. Das Windnetz bleibt.
- **Zellen** sind deckend. Dadurch braucht das Papier keine Maske; das Netz läuft
  deshalb nicht über das Meer. Ein schmaler, weicher Saum (`drawRim`) liegt unter
  den äußeren Feldern.
- **Küste**: Tuschelinie plus drei Uferlinien im Wasser. Beides hängt nur von den
  sechs Nachbarn ab, also reichen höchstens 64 Kacheln je Meeresfarbe. Meer und Land
  zeichnen die Küstenlinie beide, damit die Reihenfolge egal ist. Zum Unbekannten
  hin gibt es keine Küstenlinie.
- **Anlandbarkeit** ist ein gepunkteter Sandstreifen vor der Küste (`drawBeach`), das
  alte Kartenzeichen für flachen Strand. Wo große Schiffe nicht anlegen können,
  bleibt die blanke Tuschelinie.
- **Feuerwand** (decided 2026-12-30): eine durchgehende Lohe auf ausgebranntem Aschegrund (mit Tuschelinie gerahmt wie
  eine Insel, aber gegen jeden Nachbarn ohne Feuer),
  von der Feldmitte zu jeder benachbarten Feuerwand (`drawFireWalls`). Sie wird nach
  allen Feldern gemalt, weil die Flammen ins Feld darüber reichen, und schichtweise
  über alle Felder (Glut, Tintenrand, drei Farben), damit die Stücke verschmelzen.
  Stehen drei Felder im Dreieck, entfällt die Verbindung nach Nordwesten
  (`fireLinks`). Abseits der Wand brennen je Feld bis
  zu zwei kleine Brandherde. Koordinaten zeigt sie auf dem Schirm wie das Meer nur unter dem
  Zeiger und in der Auswahl, in beiden Kartenstilen; das PNG behält sie.
- **Gelände**: Aquarellfarbe plus Tuschezeichen (`GROWTH`), je Geländeart mehrere
  Anordnungen in zusammen 12 Fassungen, fest nach Koordinate gewählt. Die Hexmitte
  bleibt für den Namen frei.
- **Gleiche Nachbarn wachsen zusammen** (decided 2026-12-27): Auf ihrer gemeinsamen
  Kante stehen weitere Zeichen, so laufen Gebirge und Wälder durch. Die Gitterlinie
  dazwischen wird blasser (`SEAM`), verschwindet aber nicht: ganz ohne war der Gewinn
  gering, und die Felder ließen sich nicht mehr abzählen. Beide Felder malen dasselbe
  Zeichen, jedes nur bis zur Kante. So entstehen auch an den Rändern der
  vorgezeichneten Blöcke und der Export-Streifen keine Nähte.
- Unter `DETAIL_MIN_PX` bleiben die Flächenfarben des Stils.
- **Animationen** (decided 2026-12-31): in Tusche, ohne Bilddateien — die
  Spirale des Mahlstroms dreht sich, über dem aktiven Vulkan steigen
  Rauchkringel auf (`drawChartMotion`). _Animationen anzeigen_ gilt wie in
  „Klassisch“; Export und Minimap zeigen das Standbild.
- **Schaukelnde Zeichen** (decided 2026-12-31, beide Stile): Schiffe auf
  Ozean (auch an der Küste) wiegen sich, Seeschlangen und Drachen heben und
  senken sich; Untote, Häfen und Schiffe in Landregionen stehen still.
- **Hafen, Leuchtturm und Schiffe** sind Tuschezeichen mit rotem Akzent
  (`src/render/chart-signs.ts`), in denselben drei Schiffsklassen und an denselben
  Plätzen wie die Icons der anderen Stile (§10). Ein Hafen im Bau bleibt blass.
- **Routen** (decided 2026-12-29): Land- und See-Wege nutzen Pergamenthalo,
  dunkle Tuschekontur und gedecktes Rostrot/Meergrün; das Ziel ist eine kleine
  Kompassmarke statt des modernen Kartenpins.
- Der Start-Platzhalter (`src/assets/ghost-map.svg`) nutzt denselben Stil als
  vereinfachtes SVG: dunkles Papier, Windnetz, Kompassrose und
  `flatColor('chart', …)`. Die feinen Canvas-Geländezeichen bleiben wegen des Fade weg.

**Koordinatenrand und Kartusche** (decided 2026-12-27, `src/render/frame.ts`), in
allen Stilen, Farben aus `StyleTheme.frame`:

- Der **Rand** liegt am Bildschirm über den Kartenkanten und läuft beim Verschieben
  mit (Ansicht, Default aus); im PNG bekommt er einen eigenen Streifen um das Bild.
  Dort hält die Karte ein halbes Feld Abstand zu ihm (2026-12-31).
  Die y-Zahlen gelten für die ganze Zeile. Die x-Spalten laufen schräg, oben und
  unten stehen daher verschiedene Zahlen. Weit herausgezoomt trägt nur noch jedes
  2., 5., 10. … Hex eine Zahl.
- Die **Kartusche** gibt es nur im PNG (Default aus, die Wahl bleibt gespeichert): Inselname (Export „gewählte Insel“) oder
  Dateiname, Runde und ein Maßstab in Regionen. Ihr Titel ersetzt den großen
  Inselnamen auf der Karte. Sie nimmt die Ecke, die am wenigsten Land verdeckt, und entfällt bei zu kleinen Bildern.
- Beim Export „Ansicht“ gilt der Bildschirm: Rand wie zu sehen, keine Kartusche.

**Inselbanner** (decided 2026-12-27, `src/render/banner.ts`): Sobald die
Regionsnamen sichtbar sind, steht der Inselname als Band im Wasser neben der Insel
statt über ihr. Es rutscht von oben, unten, rechts oder links so weit zur Mitte, wie
das Wasser reicht; eine sichtbare Stelle gewinnt. Weiter draußen bleibt der große
Schriftzug. Der PNG-Export ist davon nicht berührt.

## 16. Gebiete (decided 2026-12-30)

Politische Einfärbung: Der Report kennt Bündnisse nicht verlässlich, also ordnet
man selbst **ganze Inseln** benannten Gebieten zu.

- **Inselteile** (decided 2026-12-31): Hexe mit dem Auswahl-Werkzeug markieren →
  _Zum Gebiet_ (oder _Wie die Insel_ zurück). Von Hand gesetzte Felder
  (`painted`) gelten für Land und Meer und gehen der Insel-Zuordnung vor; das
  Meer ringsum folgt ihnen. Ein Klick mit dem Gebiete-Werkzeug auf die Insel
  setzt sie wieder als Ganzes. Beim Zuordnen verschwinden auch die
  Aussparungen auf See innerhalb ihres Meeresrings.
- **Gemeinsames Gebiet** (decided 2027-01-02): ein Gebiet mit 2–3 `partners`
  (einfache Gebiete). Zugeordnet wird wie bei jedem anderen, jedes Feld hat
  also weiter genau ein Gebiet; gezeigt werden die Partnerfarben als
  Schrägstreifen. Die Felder zählen nur beim gemeinsamen Gebiet, nicht bei den
  Partnern. Bleiben weniger als zwei Partner, wird es ein einfaches Gebiet mit
  eigener Farbe.

- **Werkzeug** (Fahne): Klick auf Land ordnet die Insel dem gewählten Gebiet zu,
  ein zweiter Klick nimmt sie heraus. Klick oder Drag auf bekanntem Meer malt
  Felder dazu oder weg. Rechtsklick oder Esc beendet, wie bei Zonen und Pins.
- **Lasso** (decided 2026-12-31): Shift+Ziehen umrandet eine Fläche, alles mit
  der Hexmitte darin kommt zum gewählten Gebiet. Ganz umschlossene Inseln
  werden als Insel zugeordnet, Meer und angeschnittene Inseln hexweise. Beginnt
  der Zug im gewählten Gebiet, nimmt er die Fläche heraus.
- **Reihenfolge** (decided 2026-12-31): Ziehen am Farbfeld sortiert die Liste im
  Panel und damit die Legende (`@dnd-kit`; per Tastatur Leertaste, Pfeile,
  Leertaste, Esc bricht ab).
- **Hinspringen** (decided 2026-12-31): Doppelklick auf das Farbfeld passt das
  Gebiet der aktuellen Ebene ins Fenster ein.
- **Fläche** (`src/render/territory.ts`, pure): die Inseln plus 0–5 Felder Meer
  (Vorgabe 2). Feuerwände gehören nie zu einem Gebiet, auch nicht per Lasso
  oder von Hand (decided 2027-01-01). Jedes Meerfeld gehört der nächsten Insel, auch einer nicht
  zugeordneten (dann bleibt es frei). Gleiche Gebiete verschmelzen.
- **Darstellung** (umschaltbar): „Saum“ (Grenzkolorit, Vorgabe) oder „Fläche“,
  mit Legende auf der Karte und im PNG (`territory-draw.ts`). Ansicht →
  _Gebiete_ blendet beides aus. Der PNG-Dialog hat dafür eine eigene Wahl
  „Gebiete mit Legende“, vorbelegt wie die Ansicht.
- **Speicherung** in localStorage je Spiel (`Spiel`-Tag), nicht je Report, damit
  die Gebiete in die nächste Runde mitgehen. Inseln werden über ein Ankerfeld
  wiedergefunden. Koordinaten gelten je Partei: Der Report einer anderen Partei
  desselben Spiels zeigt die Gebiete verschoben. Schlägt das Speichern fehl,
  meldet es die Statuszeile.
- **`painted` lauflängenkodiert** (decided 2027-01-01), in localStorage und
  Notizen-Datei: je Ebene und Gebiet `rows: { y: [Start, Länge, …] }`. Die alte
  Form mit einem Eintrag je Hex wird weiter gelesen. In Dateien der Version 2
  sind auch die Anker (§17) gepackt: je Ebene `rows: { y: [[Start, ID, …]] }`.

**Kartenstil-Vorgabe** (decided 2026-12-30): „Seekarte“ (§15). Gespeicherte
Einstellungen bleiben.

## 17. Notizen-Datei (decided 2026-12-30)

„Datei“ → _Notizen exportieren/importieren_: eine JSON-Datei mit Inselnamen
und/oder Gebieten (`src/export/notes.ts`, pure). Mit gemalten Feldern trägt sie
`version: 2` (§16), damit ältere Stände sie ablehnen statt die Felder zu
verlieren; sonst bleibt es bei 1.

- **Koordinaten** zählt jede Partei von ihrem eigenen Ursprung. Die Datei führt
  deshalb Region-IDs samt Koordinaten mit, aber **nur vom Land der exportierten
  Inseln und Gebiete** (decided 2026-12-30, höchstens 20 000): Die Datei soll
  nicht verraten, was man sonst erkundet hat. Eine gemeinsame Region ergibt je
  Ebene die Verschiebung. Ohne gemeinsame Region oder bei anderem Spiel wird
  nichts importiert.
- **Zusammenführen:** Der importierte Inselname gewinnt (_Eigene Inselnamen
  überschreiben_, vorbelegt); abgewählt werden nur unbenannte Inseln gefüllt. Gebiete gleichen Namens werden eins, bei
  widersprüchlicher Zuordnung gilt die Datei; die Darstellung bleibt die eigene.

**Inselnamen** werden seit 2026-12-30 je Spiel gespeichert
(`portolan.island-names.v4`), nicht mehr je Report. Die alten Seiten wandern
einmalig in das zuerst geöffnete Spiel, spätere Runden überschreiben frühere.
„Karte verwerfen“ lässt die Namen stehen.

## 18. Monster-Zeichen (decided 2026-12-31)

Drachen (Drachen, Jungdrachen, Wyrme), Seeschlangen und Untote (Skelette,
Skelettherren, Zombies, Juju-Zombies, Ghoule, Ghaste) als Zeichen auf der Karte,
nach csmapfx (`datafile.cpp`, `map.cpp`).

- Nur `EINHEIT`-Blöcke der Parteien `0` und `666`: Vertraute und andere
  Spieler-Einheiten zählen nicht, Einheiten ohne `Partei` auch nicht.
- `region.monsters` summiert je Rasse; Binärformat v4.
- Ein Zeichen pro Hex, Vorrang Drache > Seeschlange > Untote; unten links, neben
  einem Schiff rückt dieses nach rechts. Sichtbar ab derselben Zoomstufe wie die
  Schiffe; Schalter „Monster“. In der „Seekarte“ dieselbe Silhouette in Tinte.
- Silhouetten von game-icons.net (CC BY 3.0).
- Anders als csmapfx ohne Ents, Bauern, Hirntöter und ohne Sammelzeichen.
- Wie die Schiffe nicht im PNG-Export.

## 19. Inselnamen aufräumen (decided 2026-12-31)

Widersprüchliche `Insel`-Tags spalten eine Landmasse, und die Grenze legt der
Flood (§1) fest. Beides lässt sich von Hand korrigieren (`src/render/island-edit.ts`):

- **Von Hand gesetzte Hexe:** ein Eintrag je Hex in den Umbenennungen
  (`{ name, was: [], pin: true }`). Sie nehmen am Tag-Flood nicht teil und
  gehören immer zur Insel ihres Namens, auch bei neuem Bericht.
- **Ein Name, eine Insel:** Teile derselben Landmasse mit gleichem Namen sind
  eine Insel, egal woher der Name kommt.
- **Bedienung** (decided 2026-12-31): eigenes Insel-Werkzeug mit Panel statt
  Sidebar-Abschnitt. Klick wählt eine Insel (benennen, _Ganze Landmasse_,
  _Aufteilung zurücknehmen_); Ziehen oder Shift+Klick malt Felder zur gewählten
  Insel; _Neue Insel_ gibt den nächsten gemalten Feldern einen Namen;
  _Geteilte Landmassen_ ist eine Liste zum Durchklicken.
- **Stücke ohne Tag**, die durch gesetzte Hexe abgeschnitten werden, bleiben
  unbenannt, wenn auf der Landmasse mehrere Namen stehen.
- **CR-Export:** Auf solchen Landmassen trägt jedes benannte Hex sein
  `Insel`-Tag. Unbenannte Stücke kann ein CR nicht ausdrücken; beim erneuten
  Lesen fallen sie an den nächsten Namen. Die Notizen-Datei (§17) behält die
  gesetzten Hexe.

## 20. Routen-Werkzeug (decided 2026-12-31)

Eigenes Werkzeug in der linken Leiste (`T`; Rechtsklick, langes Drücken oder
`Shift`+`T` blenden die Route aus). Die Zeile der Rechnerleiste (§6) bleibt die
einzige Quelle der Route, das Werkzeug schreibt nur hinein.

- **Start und Auswahl sind getrennt** (decided 2026-12-31): den Start setzen der
  erste Klick im Werkzeug, `Shift`+Klick oder die erste getippte Route (dann die
  Auswahl). Ansehen verschiebt die Route nicht; `x`, `y`, `REGION.` bleiben bei
  der Auswahl. Der Start trägt eine Marke, steht in der Sitzung und fällt mit
  der Route oder dem Ebenenwechsel weg. `Enter` schließt die Route ab und wählt
  ihre Zielregion, falls es eine gibt.
- Ein Klick wählt ohne Start den Start, sonst das nächste Ziel; ein Klick aufs
  Ende setzt eine Pause. `Shift`+Klick tut das aus dem Ansehen heraus und wählt
  dabei das Werkzeug. Die Vorschau folgt im Werkzeug dem Zeiger ohne `Shift`.
- Wegart _Auto_, _Land_, _See_ und _An der Küste_ (Küstenwasser Kosten 1, offene
  See 5). _Auto_ versucht zuletzt einen gemischten Weg. Ein Wechsel rechnet das
  zuletzt geklickte Ziel neu.
- Rückgängig (`Strg`+`Z`) nimmt ein geklicktes Ziel zurück, bei leerer Zeile den
  Start. Von Hand geänderte Zeilen werden nie umgeschrieben. _Route löschen_
  verwirft Zeile und Start, nicht die Auswahl; eine Rechnung in der Zeile bleibt.
- **Schiff** (`route/ship.ts`): Aus einer Landregion legt ein Schiff nur zu
  seiner Küste hin und in die beiden Nachbarrichtungen ab. Vorbelegung: nach
  einer Landung in der Route die Ankunftsküste, sonst die eindeutige `Kueste`
  des CR; bei fertigem Hafen, mehreren oder keiner: jede Richtung. Das Panel
  überschreibt sie für das nächste Ziel. Anlanden nur in Ebene, Wald oder an
  einem fertigen Hafen, außer mit Booten. Eine getippte Zeile mit verbotener
  Richtung bekommt nur einen Hinweis.
- Jede Wegsuche läuft im Worker (`worker/route-worker.ts`). Geklickte Ziele
  werden nacheinander abgearbeitet; ändert sich die Zeile währenddessen, wird
  das Ergebnis verworfen.
