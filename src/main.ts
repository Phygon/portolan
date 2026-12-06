import {
  Compass,
  createIcons,
  FolderOpen,
  Fullscreen,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  Save,
  SlidersHorizontal,
  X,
} from 'lucide';
import type { CrSummary } from './cr/parse.ts';
import {
  buildImageExport,
  buildReportExport,
  exportFilename,
  type ImageScope,
  patchesForRenames,
  planImage,
  saveBlob,
} from './export/export.ts';
import {
  type Region,
  TERRAIN_COLORS,
  TERRAIN_LABELS,
  type Terrain,
} from './model.ts';
import { EXPORT_MAX_PIXELS, LABEL_MIN_PX } from './render/export-image.ts';
import { cellCenter } from './render/hex.ts';
import { islandKey } from './render/islands.ts';
import { MapView } from './render/map-view.ts';
import { FlipbookOverlay, TerrainSprites } from './render/sprites.ts';
import {
  findPathDetailed,
  type HexPos,
  hexDistance,
  type RouteMode,
  routeCost,
} from './route/astar.ts';
import { evaluateExpression } from './route/expr.ts';
import { parseRoute, unknownTokens } from './route/route.ts';
import {
  buildSearchIndex,
  emptySearchIndex,
  type Place,
  type SearchHit,
  type SearchIndex,
  searchPlaces,
} from './search/search.ts';
import {
  clearIslandNames,
  clearReport,
  type FlagStore,
  MAX_REPORT_BYTES,
  type MapSession,
  type ReportSave,
  readIslandNames,
  readReport,
  readSession,
  readView,
  reportId,
  saveIslandName,
  writeReport,
  writeSession,
  writeView,
} from './settings.ts';

// Die Icons im Markup sind <i data-lucide="…">-Platzhalter; createIcons tauscht
// sie gegen SVGs und kopiert deren Attribute (class, width, height).
createIcons({
  icons: {
    Compass,
    FolderOpen,
    Fullscreen,
    Layers,
    PanelRightClose,
    PanelRightOpen,
    Save,
    SlidersHorizontal,
    X,
  },
});

type WorkerRequest = { buffer: ArrayBuffer; name: string };
type WorkerResponse =
  | { ok: true; name: string; ms: number; summary: CrSummary }
  | { ok: false; name: string; error: string };

const $ = <T extends Element>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as unknown as T;
};

// Build-Stempel im Info-Card: Compile-Konstante aus vite.config (define),
// in GitHub Actions die SHA des gebauten Commits, lokal der lokale Stand.
declare const __BUILD__: { sha: string; date: string };
$<HTMLSpanElement>('buildsha').textContent = __BUILD__.sha;
$<HTMLSpanElement>('builddate').textContent = __BUILD__.date;

const canvas = $<HTMLCanvasElement>('map');
const statusEl = $<HTMLSpanElement>('status');
const fileInput = $<HTMLInputElement>('file');
const planeBox = $<HTMLDivElement>('planebox');
const planeButton = $<HTMLButtonElement>('planebtn');
const planePanel = $<HTMLDivElement>('planepanel');
const planeText = $<HTMLSpanElement>('planetext');
const fitButton = $<HTMLButtonElement>('fit');
const forgetButton = $<HTMLButtonElement>('forget');
const exportCrButton = $<HTMLButtonElement>('exportcr');
const exportPngButton = $<HTMLButtonElement>('exportpng');
// The PNG export dialog (csmapfx' FXExportDlg in web form): scope, zoom, what
// to paint, background — and the size the choices really produce.
const pngDlg = $<HTMLDialogElement>('pngdlg');
const pngScope = $<HTMLSelectElement>('pngscope');
const pngOpts = $<HTMLDivElement>('pngopts');
const pngZoom = $<HTMLSelectElement>('pngzoom');
const pngNames = $<HTMLInputElement>('pngnames');
const pngCoords = $<HTMLInputElement>('pngcoords');
const pngIslands = $<HTMLInputElement>('pngislands');
const pngTiles = $<HTMLInputElement>('pngtiles');
const pngCoast = $<HTMLInputElement>('pngcoast');
const pngDeep = $<HTMLInputElement>('pngdeep');
const pngBg = $<HTMLSelectElement>('pngbg');
const pngSize = $<HTMLParagraphElement>('pngsize');
const pngSave = $<HTMLButtonElement>('pngsave');
const legendBox = $<HTMLDetailsElement>('legendbox');
const exportBox = $<HTMLDetailsElement>('exportbox');
const regionBox = $<HTMLDetailsElement>('regionbox');
const islandsToggle = $<HTMLInputElement>('islands');
const highlightToggle = $<HTMLInputElement>('highlight');
const tilesToggle = $<HTMLInputElement>('tiles');
const whirlsToggle = $<HTMLInputElement>('whirls');
const deepToggle = $<HTMLInputElement>('deep');
const regionNamesToggle = $<HTMLInputElement>('regnames');
const coordsToggle = $<HTMLInputElement>('coords');
const coastalToggle = $<HTMLInputElement>('coastal');
const side = $<HTMLElement>('side');
const mainEl = document.querySelector<HTMLElement>('main');
const sideToggle = $<HTMLButtonElement>('sidetoggle');
const sideIconClose = $<HTMLSpanElement>('sidetog-i-close');
const sideIconOpen = $<HTMLSpanElement>('sidetog-i-open');
const legend = $<HTMLUListElement>('legend');
const detail = $<HTMLDListElement>('detail');
const islandInput = $<HTMLInputElement>('islandname');
const islandSave = $<HTMLButtonElement>('islandsave');
const islandHint = $<HTMLSpanElement>('islandhint');
const drop = $<HTMLDivElement>('drop');
const loading = $<HTMLDivElement>('loading');
const loadingText = $<HTMLSpanElement>('loadingtext');
const progressBar = $<HTMLDivElement>('progressbar');
const progressFill = $<HTMLDivElement>('progressfill');
const loadingHint = $<HTMLSpanElement>('loadinghint');
const wrap = $<HTMLDivElement>('canvaswrap');
const promptBox = $<HTMLFormElement>('promptbox');
const routeInput = $<HTMLInputElement>('routeinput');
const routeLab = $<HTMLOutputElement>('routelab');
const routeHl = $<HTMLDivElement>('routehl');
const promptSearchWrap = $<HTMLDivElement>('promptsearchwrap');
const promptSearch = $<HTMLUListElement>('promptsearch');

let summary: CrSummary | null = null;
let worker: Worker | null = null;
/**
 * Island names typed into the sidebar, for the report that is open now, plus the
 * id of that report. They live in `localStorage` under that id, so the same file
 * comes back with the names it was given; the report's own `Insel` tags stay
 * untouched in the parsed data.
 */
let renames = new Map<string, string>();
let report: string | null = null;
let selected: Region | null = null;
/** the landmass the sidebar editor currently shows */
let editing: { key: string; name: string } | undefined;
let sprites: TerrainSprites | null = null;
let spritesFailed = false;
/** name of the file the parsed report came from, and the plane the map shows now */
let currentName: string | null = null;
/** bytes of the file that was just read, for storage: the copy handed to the worker is detached */
let pendingBytes: Uint8Array<ArrayBuffer> | null = null;
/** bytes this map was read from, for writing them back out as `.cr` */
let currentBytes: Uint8Array<ArrayBuffer> | null = null;
/** one export at a time: a whole world map is a second of painting, not a click's worth */
let exporting = false;
/** the stored view to go back to, while its report is being re-parsed */
let pendingRestore: MapSession | null = null;
/** why this map is not remembered, said once in the status line */
let storageNote = '';

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./worker/parse-worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.addEventListener(
      'message',
      (event: MessageEvent<WorkerResponse>) => {
        const message = event.data;
        if (!message.ok) {
          loading.hidden = true;
          if (!summary) drop.hidden = false; // empty viewer: hint again
          statusEl.textContent = `Parsen fehlgeschlagen: ${message.error}`;
          return;
        }
        show(message.summary, message.name, message.ms);
      },
    );
  }
  return worker;
}

const view = new MapView(canvas);

/**
 * The header toggles are the map's look, so they survive a reload. Storage can be
 * missing (private mode) or throw; `settings.ts` falls back to the defaults then.
 */
const store: FlagStore | undefined =
  typeof localStorage === 'undefined' ? undefined : localStorage;
const savedView = readView(store);
tilesToggle.checked = savedView.tiles;
whirlsToggle.checked = savedView.whirls;
deepToggle.checked = savedView.deepOcean;
view.showDeep = savedView.deepOcean;
regionNamesToggle.checked = savedView.regionNames;
view.showRegionNames = savedView.regionNames;
coordsToggle.checked = savedView.coords;
view.showCoords = savedView.coords;
coastalToggle.checked = savedView.coastalHighlight;
view.showCoastal = savedView.coastalHighlight;
islandsToggle.checked = savedView.islands;
highlightToggle.checked = savedView.highlight;
legendBox.open = savedView.terrainOpen;
exportBox.open = savedView.exportOpen;
regionBox.open = savedView.regionOpen;
view.showSprites = savedView.tiles;
view.showWhirls = savedView.whirls;
view.showIslands = savedView.islands;
view.showHighlight = savedView.highlight;

const persistView = (): void =>
  writeView(
    {
      tiles: tilesToggle.checked,
      whirls: whirlsToggle.checked,
      islands: islandsToggle.checked,
      highlight: highlightToggle.checked,
      terrainOpen: legendBox.open,
      exportOpen: exportBox.open,
      regionOpen: regionBox.open,
      sidebarOpen,
      deepOcean: deepToggle.checked,
      regionNames: regionNamesToggle.checked,
      coords: coordsToggle.checked,
      coastalHighlight: coastalToggle.checked,
    },
    store,
  );

/** Sidebar ein-/ausklappen: die 260px-Spalte entfaellt, der ResizeObserver auf
 *  #canvaswrap zeichnet die Karte in die neue Groesse neu. */
let sidebarOpen = true;

function applySidebar(open: boolean): void {
  sidebarOpen = open;
  side.hidden = !open;
  mainEl?.classList.toggle('side-collapsed', !open);
  sideIconClose.hidden = !open;
  sideIconOpen.hidden = open;
  sideToggle.title = open
    ? 'Seitenleiste einklappen'
    : 'Seitenleiste ausklappen';
}

sideToggle.addEventListener('click', () => {
  applySidebar(!sidebarOpen);
  persistView();
});

applySidebar(savedView.sidebarOpen);

/** The editor belongs to the selected region's landmass, not to the hover. */
function renderIslandEdit(region: Region | null): void {
  const landmass = view.islandAt(region);
  if (!landmass) {
    editing = undefined;
    islandInput.disabled = true;
    islandInput.value = '';
    islandInput.placeholder = region
      ? 'keine Insel: hier ist Meer oder Feuerwand'
      : 'keine Region gewählt';
    islandSave.disabled = true;
    islandHint.textContent = '';
    updateExport(); // the "gewählte Insel" export only exists while an island is selected
    return;
  }

  const key = islandKey(landmass.cells);
  editing = { key, name: landmass.name ?? '' };
  islandInput.disabled = false;
  islandInput.value = landmass.name ?? '';
  islandInput.placeholder = `unbenannte Insel (${landmass.cells.length} Hex)`;
  islandHint.textContent = `${landmass.cells.length} Hex${renames.has(key) ? ' · im Browser umbenannt' : ''}`;
  syncIslandSave();
  updateExport();
}

function syncIslandSave(): void {
  islandSave.disabled = !editing || islandInput.value.trim() === editing.name;
}

/**
 * Apply the typed name to the map and keep it: the label, the hover status line
 * and the detail rows all read the landmass name, so re-resolving the islands is
 * enough to make the change visible everywhere.
 */
function commitIslandName(): void {
  if (!editing) return;
  const { key, name: before } = editing;
  const name = islandInput.value.trim();
  if (name === before) return;

  if (name) renames.set(key, name);
  else renames.delete(key);
  if (report) saveIslandName(report, key, name, store);
  view.setIslandNames(renames);

  renderDetail(selected);
  if (summary) renderLegend(summary); // der Inselname steht auch im Terrain-Panel-Kopf
  if (!loading.hidden) return;
  const where = `Ebene ${key.slice(key.lastIndexOf(',') + 1)}, Hex ${key.slice(0, key.lastIndexOf(','))}`;
  statusEl.textContent = name
    ? `Insel umbenannt: ${before || 'unbenannt'} → ${name} (${where})`
    : `Umbenennung zurückgenommen: ${before || 'unbenannt'} (${where})`;
}

/**
 * Hover preview (Shift held): while a region is selected, every hovered
 * region shows its route from the selection as a dashed sketch — recomputed
 * only when the hovered cell changes. Alt held forces the sea route (like
 * Alt+Shift+Enter in the searches), Shift+click commits the sketch. The
 * preview runs on a reduced expansion budget: it is interactive, the
 * committed route keeps the full one.
 */
const PREVIEW_MAX_EXPAND = 100_000;
let shiftHeld = false;
let altHeld = false;
let lastHover: {
  region: Region | null;
  cell: { x: number; y: number };
} | null = null;
let previewCell: { x: number; y: number } | null = null;
/**
 * The status line is base + preview suffix, recomposed on every update —
 * appending to `textContent` would stack a suffix per Alt press/release.
 */
let hoverStatus = '';
let previewSuffix = '';
/** the status line turns route-red while the preview says "kein Weg" */
let previewWarn = false;

function applyHoverStatus(): void {
  if (!hoverStatus) return; // before the first hover the line belongs to others
  statusEl.textContent = hoverStatus + previewSuffix;
  statusEl.classList.toggle('warn', previewWarn);
}

function clearPreview(): void {
  if (!previewCell) return;
  previewCell = null;
  view.setPreview(null);
  view.setBlockedCursor(false);
  previewWarn = false;
  applyHoverStatus();
}

function updateHoverPreview(force = false): void {
  const hover = lastHover;
  // while the `/` popover is open the search owns the preview; and a
  // selection on another plane never anchors a route: after a plane switch
  // it would read as coordinates on *this* plane's grid
  if (
    !promptSearchWrap.hidden ||
    !shiftHeld ||
    !selected ||
    selected.plane !== view.currentPlane ||
    !hover?.region
  ) {
    clearPreview();
    previewSuffix = '';
    applyHoverStatus();
    return;
  }
  const r = hover.region;
  const { x, y } = hover.cell;
  if (!force && previewCell && previewCell.x === x && previewCell.y === y)
    return; // same cell — nothing new to draw or say
  previewCell = { x, y };
  if (r.x === selected.x && r.y === selected.y && r.plane === selected.plane) {
    view.setPreview(null); // the route to yourself is a dot
    view.setBlockedCursor(false);
    previewSuffix = '';
    previewWarn = false;
    applyHoverStatus();
    return;
  }
  const res = computeRoute(
    { x: selected.x, y: selected.y },
    { x: r.x, y: r.y },
    altHeld,
    PREVIEW_MAX_EXPAND,
  );
  if (res.ok) {
    view.setPreview(res.path, res.mode);
    view.setBlockedCursor(false);
    const kind = res.mode === 'sea' ? 'Seeweg' : 'Landweg';
    previewSuffix = ` · ${kind} ${res.path.length - 1} Hex`;
    previewWarn = false;
  } else {
    // no way through: the best partial walk shows how far either mode got,
    // ending in a red ✕ — and the cursor says "no" before anyone clicks
    previewWarn = true;
    view.setBlockedCursor(true);
    if (res.partial) {
      view.setPreview(res.partial.cells, res.partial.mode, res.partial.end);
      previewSuffix = ` · kein Weg — Teilpfad ${res.partial.cells.length - 1} Hex`;
    } else {
      view.setPreview(null);
      previewSuffix = ' · kein Weg';
    }
  }
  applyHoverStatus();
}

view.onHover = (region, cell) => {
  if (!loading.hidden) return; // the loading line owns the status bar meanwhile
  lastHover = { region, cell };
  if (region) {
    const island = view.islandAt(region);
    const where = island?.name
      ? ` auf ${island.name}`
      : island
        ? ` · unbenannte Insel (${island.cells.length} Hex)`
        : '';
    hoverStatus = `${region.name ?? '(unbenannt)'} (${region.x},${region.y})${where}`;
  } else if (summary)
    hoverStatus = `${summary.regions.length} Regionen · Zeiger (${cell.x},${cell.y})`;
  else hoverStatus = 'keine Karte geladen';
  if (shiftHeld) updateHoverPreview();
  // without Shift the suffix is stale anyway — recompose cleanly
  else applyHoverStatus();
};
view.onSelect = (region) => {
  const from = selected;
  selected = region;
  renderDetail(region);
  // das Terrain-Panel folgt der Auswahl: Insel- statt Gesamtstatistik
  if (summary) renderLegend(summary);
  // a drawn route follows the selection: re-anchor it to the new region
  // instead of dropping it, so the arrows move with what you select
  applyRouteInput();
  // Shift+click commits the hover preview: the path runs from the previous
  // selection to the clicked region (which becomes the selection)
  if (
    shiftHeld &&
    region &&
    from &&
    from.plane === view.currentPlane &&
    !(region.x === from.x && region.y === from.y && region.plane === from.plane)
  )
    commitRoute(
      from,
      { x: region.x, y: region.y },
      region.name ?? '(unbenannt)',
      altHeld,
    );
};

// Shift/Alt are tracked globally: the preview reacts to the key, not to the
// map. Leaving the window (Alt+Tab, app switch) drops both — a keyup we never
// see must not leave the preview stuck on.
window.addEventListener('keydown', (event) => {
  if (event.key === 'Shift' && !shiftHeld) {
    shiftHeld = true;
    updateHoverPreview(true);
  } else if (event.key === 'Alt' && !altHeld) {
    altHeld = true;
    if (shiftHeld) updateHoverPreview(true);
    if (!promptSearchWrap.hidden) updateSearchPreview();
  }
});
window.addEventListener('keyup', (event) => {
  if (event.key === 'Shift') {
    shiftHeld = false;
    updateHoverPreview(); // clears the sketch and the status suffix
  } else if (event.key === 'Alt') {
    altHeld = false;
    if (shiftHeld) updateHoverPreview(true);
    if (!promptSearchWrap.hidden) updateSearchPreview();
  }
});
window.addEventListener('blur', () => {
  shiftHeld = false;
  altHeld = false;
  updateHoverPreview();
});

/**
 * The Taschenrechner box: routes start at the selected region, equations need
 * no selection. Like the session save, the map is only repainted once the
 * typing pauses (150 ms), not on every keystroke; Enter flushes at once.
 */
let routeTimer: number | undefined;

function scheduleRouteInput(): void {
  window.clearTimeout(routeTimer);
  routeTimer = window.setTimeout(applyRouteInput, 150);
}

function applyRouteInput(): void {
  window.clearTimeout(routeTimer);
  scheduleSession(); // the typed text is part of the session: it survives a reload with this map
  const text = routeInput.value;
  if (text.startsWith('/')) {
    // search mode: the line queries names instead of route or equation, so
    // the chip and the highlight layer stand down while the popover runs
    view.setRoute(null);
    setRouteLab('');
    renderRouteHighlight('', []);
    renderPromptSearch();
    return;
  }
  closePromptSearch();
  if (!summary || !text.trim()) {
    view.setRoute(null);
    setRouteLab('');
    renderRouteHighlight('', []);
    return;
  }

  const route = parseRoute(text, selected ?? { x: 0, y: 0 });
  // every typo in the line gets a pill, not just the one that ended the route
  renderRouteHighlight(text, route ? unknownTokens(text) : []);
  if (route) {
    // routes need a start region — on this plane, not a stale one from a
    // plane switch (its coordinates would land elsewhere on this grid)
    if (!selected || selected.plane !== view.currentPlane) {
      view.setRoute(null);
      setRouteLab('Hex wählen');
      return;
    }
    view.setRoute(route);
    // an unknown token ends the route (csmapfx) — portolan says so, in red
    const bad = route.stoppedAt;
    setRouteLab(
      (route.steps.length
        ? `${route.steps.length} ${route.steps.length === 1 ? 'Region' : 'Regionen'}`
        : 'keine Schritte') + (bad ? ` · „${bad.token}" unbekannt` : ''),
      bad !== undefined,
    );
    return;
  }

  view.setRoute(null);
  const expr = evaluateExpression(text);
  if (expr.ok) {
    setRouteLab(String(Math.round(expr.value * 1e10) / 1e10)); // trim float noise
  } else {
    setRouteLab(expr.error); // neither route nor equation: say why, quietly
  }
}

/** The result chip's text; `warn` tints it route-red (unknown route token). */
function setRouteLab(text: string, warn = false): void {
  routeLab.textContent = text;
  routeLab.classList.toggle('warn', warn);
}

/** Mirror the input's text into the highlight layer behind it, wrapping the
 *  unknown route token in a red pill. The layer is transparent text, so
 *  the input's own glyphs stay the visible ones; only scroll position and
 *  the token's character range have to line up. */
function renderRouteHighlight(
  text: string,
  bad: readonly { index: number }[],
): void {
  routeHl.textContent = '';
  if (bad.length === 0) return;
  // parseRoute numbers tokens over the trimmed split — the same order and
  // spans as every `\S+` run in the raw text
  const spans: { start: number; len: number }[] = [];
  for (const m of text.matchAll(/\S+/g))
    spans.push({ start: m.index, len: m[0].length });
  let last = 0;
  for (const { index } of bad) {
    const s = spans[index];
    if (!s || s.start < last) continue;
    routeHl.append(document.createTextNode(text.slice(last, s.start)));
    const pill = document.createElement('span');
    pill.className = 'bad';
    pill.textContent = text.slice(s.start, s.start + s.len);
    routeHl.append(pill);
    last = s.start + s.len;
  }
  routeHl.append(document.createTextNode(text.slice(last)));
  routeHl.scrollLeft = routeInput.scrollLeft;
}

// the highlight layer scrolls with the input when the line is wider than the box
routeInput.addEventListener('scroll', () => {
  routeHl.scrollLeft = routeInput.scrollLeft;
});

/** Drop whatever the prompt box put on the map: plane switches and reloads do it. */
function clearRoutePrompt(): void {
  window.clearTimeout(routeTimer);
  routeInput.value = '';
  closePromptSearch();
  setRouteLab('');
  renderRouteHighlight('', []);
  view.setRoute(null);
}

routeInput.addEventListener('input', () => {
  // the search mode answers at once (the index scan is a fraction of a
  // millisecond); route and equation stay debounced
  if (routeInput.value.startsWith('/')) {
    scheduleSession();
    // a former equation's error must not linger over the search ("dagus"
    // shows its parse error, "/dagus" opens the popover — the label steps aside)
    setRouteLab('');
    renderRouteHighlight('', []);
    renderPromptSearch();
    return;
  }
  scheduleRouteInput();
});
promptBox.addEventListener('submit', (event) => {
  event.preventDefault();
  applyRouteInput();
});

/**
 * The name search index: every named region of the report plus the named
 * islands of the plane on screen, queried by the prompt box's `/` popover.
 * The index is rebuilt when a map opens or the plane changes; the query
 * itself runs over a few thousand entries, so it needs no debounce.
 */
let placeIndex: SearchIndex = emptySearchIndex();
/** a search hit on another plane: the plane handler jumps here once it is drawn */
let pendingJump: Region | null = null;

function rebuildSearchIndex(): void {
  placeIndex = summary
    ? buildSearchIndex(summary.regions, view.islandMap.labels)
    : emptySearchIndex();
}

/** Island glyph leading a result row: a mountain. Regions instead lead with the
 *  terrain tile icon of the terrain panel, so they have no glyph here. */
const ISLAND_GLYPH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">' +
  '<path d="M2.5 19 L9 6.5 L13 13 L16 8 L21.5 19 Z"/></svg>';

/**
 * Paint an element as a terrain swatch: the terrain colour, with the csmapfx
 * tile on top when the sprites are loaded and the tile toggle is on — the
 * terrain panel's look, shared by the legend rows and the search results.
 */
function applyTerrainSwatch(el: HTMLElement, terrain: Terrain): void {
  el.style.background = TERRAIN_COLORS[terrain];
  const tile =
    sprites && tilesToggle.checked ? sprites.urlFor(terrain) : undefined;
  if (tile) {
    el.style.backgroundImage = `url("${tile}")`;
    el.style.backgroundSize = 'contain';
    el.style.backgroundRepeat = 'no-repeat';
  }
}

/**
 * A terrain swatch as a hexagon like the map's own cells: a dark rim hexagon
 * with the colour+tile hexagon stacked 1px inside (clip-path eats borders).
 * Paint it with `applyTerrainSwatch` on the returned `fill`.
 */
function terrainSwatch(): { root: HTMLElement; fill: HTMLElement } {
  const root = document.createElement('span');
  root.className = 'ic swatch';
  const rim = document.createElement('span');
  rim.className = 'rim';
  const fill = document.createElement('span');
  fill.className = 'fill';
  root.append(rim, fill);
  return { root, fill };
}

/**
 * The place name with the literal (case-insensitive) query span wrapped in a
 * `.hl` accent mark — T3-style feedback of *why* a row matched. Umlaut-folded
 * or fuzzy hits have no literal span and stay plain.
 */
function appendHighlightName(
  el: HTMLElement,
  name: string,
  query: string,
): void {
  const q = query.trim().toLowerCase();
  const i = q ? name.toLowerCase().indexOf(q) : -1;
  if (i < 0 || q.length === 0) {
    el.textContent = name;
    return;
  }
  el.append(
    name.slice(0, i),
    Object.assign(document.createElement('span'), {
      className: 'hl',
      textContent: name.slice(i, i + q.length),
    }),
    name.slice(i + q.length),
  );
}

/**
 * One result row: the leading icon (terrain swatch for regions, mountain for
 * islands), the name and the kind label — the prompt box's search popover.
 */
function hitRow(
  hit: SearchHit,
  active: boolean,
  query: string,
  onPick: (place: Place) => void,
): HTMLLIElement {
  const place = hit.place;
  const li = document.createElement('li');
  li.classList.add(place.kind); // 'region' or 'island' — drives the type color below
  if (active) li.classList.add('active');
  let ic: HTMLElement;
  if (place.kind === 'region') {
    const sw = terrainSwatch();
    applyTerrainSwatch(sw.fill, place.region.terrain); // the terrain panel's icon
    ic = sw.root;
  } else {
    ic = document.createElement('span');
    ic.className = 'ic';
    ic.innerHTML = ISLAND_GLYPH; // static markup of our own, never the name
  }
  ic.setAttribute('aria-hidden', 'true');
  const name = document.createElement('span');
  name.className = 'name';
  appendHighlightName(name, place.name, query);
  const kind = document.createElement('span');
  kind.className = 'kind';
  if (place.kind === 'region') {
    const r = place.region;
    // the island the region sits on (after the `Insel` flood and renames) —
    // only from the plane on screen: the island map is per-plane, and a hit
    // on another plane may share the x,y with an unrelated island here
    const island =
      r.plane === view.currentPlane ? view.islandNameAt(r) : undefined;
    kind.textContent =
      (r.plane === 0 ? 'Region' : `Region · Ebene ${r.plane}`) +
      (island ? ` · ${island}` : '') +
      ` · (${r.x},${r.y})`;
  } else {
    kind.textContent = `Insel · ${place.cells} Hex`;
  }
  // typo-tolerant hits are marked, so a fuzzy match never looks like a real name
  if (hit.distance !== undefined) kind.textContent = `≈ ${kind.textContent}`;
  li.append(ic, name, kind);
  li.addEventListener('click', () => onPick(place));
  return li;
}

/** The „keine Treffer“ / „… und N weitere“ tail row of a result list. */
function appendSearchTail(
  list: HTMLUListElement,
  shown: number,
  total: number,
): void {
  if (!shown) {
    const none = document.createElement('li');
    none.className = 'none';
    none.textContent = 'keine Treffer';
    list.append(none);
  } else if (total > shown) {
    const more = document.createElement('li');
    more.className = 'more';
    more.textContent = `… und ${total - shown} weitere`;
    list.append(more);
  }
}

/**
 * Jump to a hit: a region gets selected (and its plane switched first when the
 * hit is on another one), an island only frames its landmass — an island is no
 * region, so the selection is dropped rather than faked.
 */
function gotoPlace(place: Place): void {
  if (place.kind === 'region') {
    const r = place.region;
    if (r.plane !== view.currentPlane) {
      pendingJump = r;
      selectPlane(r.plane);
      return; // the plane handler selects and flies once the new plane is drawn
    }
    view.selectRegion(r);
    view.flyToCell(r.x, r.y);
    statusEl.textContent = `${r.name} (${r.x},${r.y}) · Ebene ${r.plane}`;
  } else {
    view.selectRegion(null);
    view.flyToBounds(place.minX, place.minY, place.maxX, place.maxY);
    statusEl.textContent = `Insel ${place.name} · ${place.cells} Hex`;
  }
}

/**
 * The prompt box's name search (T3-style): a line that starts with `/` turns
 * the box into a search — the text after the slash runs over the name index
 * and the result box (`#promptsearch`) opens above the
 * pill. ↑/↓ selects, Enter jumps (`gotoPlace`, so other planes switch and
 * islands frame), Esc clears the line; losing the leading `/`, a blur or a
 * `Schließen` closes the box. `/` collides with nothing: routes start
 * with `NACH`/`ROUTE`, and a `/` inside an equation (`12/2`) is no trigger —
 * only a leading one is.
 */
let promptSearchHits: SearchHit[] = [];
let promptSearchActive = -1;

function closePromptSearch(): void {
  promptSearchWrap.hidden = true;
  promptSearchHits = [];
  promptSearchActive = -1;
  clearSearchPreview();
}

function renderPromptSearch(): void {
  const query = routeInput.value.slice(1);
  promptSearch.innerHTML = '';
  promptSearchWrap.hidden = !query.trim(); // a lone `/` shows no box yet
  if (promptSearchWrap.hidden) {
    promptSearchHits = [];
    promptSearchActive = -1;
    clearSearchPreview();
    return;
  }
  const { hits, total } = searchPlaces(placeIndex, query, 30);
  promptSearchHits = hits;
  promptSearchActive = hits.length ? 0 : -1;
  for (const [i, hit] of hits.entries())
    promptSearch.append(
      hitRow(hit, i === promptSearchActive, query, pickPromptHit),
    );
  appendSearchTail(promptSearch, hits.length, total);
  // the key-hint footer is static markup below the scrolling list (#promptsearchwrap)
  updateSearchPreview();
}

function markPromptSearchActive(): void {
  const rows = promptSearch.children;
  for (let i = 0; i < rows.length; i++)
    rows[i]?.classList.toggle('active', i === promptSearchActive);
  rows[promptSearchActive]?.scrollIntoView({ block: 'nearest' });
}

/**
 * Live preview inside the `/` popover: while the box is open and a region on
 * this plane is selected, the active hit draws its route like the hover
 * preview does — ↑/↓ redraws it, Alt redraws it in sea mode, and
 * (Alt+)Shift+Enter pins it (`pathToPlace`). While the popover is open the
 * search owns the preview; the map hover stands down.
 */
let searchPreviewOn = false;

function clearSearchPreview(): void {
  if (!searchPreviewOn) return;
  searchPreviewOn = false;
  view.setPreview(null);
}

function updateSearchPreview(): void {
  const place = promptSearchWrap.hidden
    ? undefined
    : promptSearchHits[promptSearchActive]?.place;
  const resolved =
    place && selected && selected.plane === view.currentPlane
      ? resolvePlaceGoal(place)
      : null;
  const res =
    resolved?.ok && selected
      ? computeRoute(
          { x: selected.x, y: selected.y },
          resolved.goal,
          altHeld,
          PREVIEW_MAX_EXPAND,
        )
      : null;
  if (res?.ok) {
    view.setPreview(res.path, res.mode);
    searchPreviewOn = true;
  } else if (res?.partial) {
    // no way through — show how far the closest mode got (red ✕ at the end)
    view.setPreview(res.partial.cells, res.partial.mode, res.partial.end);
    searchPreviewOn = true;
  } else {
    view.setPreview(null);
    searchPreviewOn = false;
  }
}

/** Pick a hit from the popover: the line is the query, not the answer, so it
 *  clears and the jump (`gotoPlace`) is what stays behind. */
function pickPromptHit(place: Place): void {
  closePromptSearch();
  routeInput.value = '';
  setRouteLab('');
  renderRouteHighlight('', []);
  scheduleSession();
  gotoPlace(place);
}

routeInput.addEventListener('keydown', (event) => {
  if (!routeInput.value.startsWith('/')) return; // route/equation mode: leave keys alone
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!promptSearchHits.length) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    promptSearchActive =
      (promptSearchActive + step + promptSearchHits.length) %
      promptSearchHits.length;
    markPromptSearchActive();
    updateSearchPreview();
  } else if (event.key === 'Enter') {
    event.preventDefault(); // pick the hit — the form must not submit
    const place = promptSearchHits[promptSearchActive]?.place;
    if (place) {
      if (event.shiftKey) pathToPlace(place, event.altKey);
      // the query stays until a plain Enter or Esc — a path keeps the box open
      else pickPromptHit(place);
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    routeInput.value = '';
    renderPromptSearch(); // closes the box (the query is gone)
    scheduleSession();
  }
});

// clicking into the map blurs the input: close the popover shortly after —
// but late enough that a row click still lands.
routeInput.addEventListener('blur', () => {
  window.setTimeout(() => {
    if (document.activeElement !== routeInput) closePromptSearch();
  }, 150);
});

/**
 * Auto navigation: a Shift+Enter on a search hit draws the shortest path
 * from the selected region to the hit — the open half of §7 csmapfx never
 * had (its `scout.cpp` evolves sea-scout walks, it does not route A→B).
 * **The mode follows the start cell** (`routeCost` per mode, see
 * `computeRoute`): a start on open water tries sea first, a start on land
 * tries land first, the other mode is the fallback — island hits route over
 * water automatically, and a land route to open water falls back to the sea
 * instead of cutting across a continent. Alt+Shift+Enter forces the sea
 * route. Only a sea route's goal cell is exempt (it ends by landing); the
 * start is seeded without a check (a sea route leaves from a coastal region;
 * an inland start finds no way out). Islands aim at the
 * landmass cell closest to the label's bounding-box centre. The path stays
 * until a plane switch or `Schließen`; a new selection does not
 * re-anchor it.
 */
/**
 * The route search itself. The mode follows the start cell: a start on open
 * water (ocean or an empty cell — a ship's position) tries **sea first**, a
 * start on land tries **land first**; the other mode is always the fallback,
 * so island targets still route over water and coastal starts still reach
 * inland goals. The goal-cell exemption (a sea route ends by landing) applies
 * to sea routes only — a land route must reach its goal over land like every
 * other cell, which is what makes a land route to open water fall back to
 * the sea instead of stepping onto a raft. `maxExpand` caps the search for
 * the interactive hover preview.
 */
type RouteOutcome =
  | { ok: true; path: HexPos[]; mode: RouteMode }
  | {
      ok: false;
      /** the best partial walk either mode managed — no way through */
      partial: { cells: HexPos[]; end: HexPos; mode: RouteMode } | null;
    };

function computeRoute(
  from: HexPos,
  goal: HexPos,
  forceSea: boolean,
  maxExpand?: number,
): RouteOutcome {
  const start = view.terrainAt(from.x, from.y);
  const seaStart = start === 'ocean' || start === undefined;
  const modes: RouteMode[] = forceSea
    ? ['sea']
    : seaStart
      ? ['sea', 'land']
      : ['land', 'sea'];
  let best: {
    cells: HexPos[];
    end: HexPos;
    mode: RouteMode;
    d: number;
  } | null = null;
  for (const mode of modes) {
    const enter = (x: number, y: number): number =>
      mode === 'sea' && x === goal.x && y === goal.y
        ? 1
        : routeCost(mode, view.terrainAt(x, y));
    const outcome = findPathDetailed(
      from,
      goal,
      maxExpand === undefined ? { enter } : { enter, maxExpand },
    );
    if (outcome && 'cells' in outcome)
      return { ok: true, path: outcome.cells, mode };
    if (outcome) {
      // the partial path that ended closest to the goal wins the display
      const d = hexDistance(
        outcome.failure.end.x,
        outcome.failure.end.y,
        goal.x,
        goal.y,
      );
      if (!best || d < best.d) best = { ...outcome.failure, mode, d };
    }
  }
  return { ok: false, partial: best };
}

/**
 * Draws (or fails) the committed path from `from` to `goal` and names it in
 * the status line — the Shift+Enter and the Shift+click share it.
 */
function commitRoute(
  from: Region,
  goal: HexPos,
  targetName: string,
  forceSea: boolean,
): void {
  clearPreview(); // the sketch became the decision
  clearSearchPreview(); // … including the one from the `/` popover
  const res = computeRoute({ x: from.x, y: from.y }, goal, forceSea);
  if (!res.ok) {
    view.setPath(null);
    statusEl.textContent = forceSea
      ? `Kein Seeweg nach ${targetName}`
      : `Kein Land- oder Seeweg nach ${targetName}`;
    statusEl.classList.add('warn');
    return;
  }
  view.setPath(res.path, res.mode);
  const kind = res.mode === 'sea' ? 'Seeweg' : 'Landweg';
  statusEl.textContent = `${kind}: ${res.path.length - 1} Hex · ${from.name ?? '(unbenannt)'} → ${targetName}`;
  statusEl.classList.remove('warn');
}

/**
 * Where a search hit leads a path: the region's own cell (only on the plane
 * on screen), or — for an island — the landmass cell nearest the label's
 * bounding-box centre. The failure reason is status-line-ready text.
 */
function resolvePlaceGoal(
  place: Place,
): { ok: true; goal: HexPos } | { ok: false; reason: string } {
  if (place.kind === 'region') {
    const r = place.region;
    if (r.plane !== view.currentPlane)
      return {
        ok: false,
        reason: `${r.name} liegt auf Ebene ${r.plane} — Pfade gibt es nur innerhalb einer Ebene`,
      };
    return { ok: true, goal: { x: r.x, y: r.y } };
  }
  const cx = (place.minX + place.maxX) / 2;
  const cy = (place.minY + place.maxY) / 2;
  let best: HexPos | null = null;
  let bestD = Infinity;
  for (const lm of view.islandMap.landmasses)
    for (const c of lm.cells) {
      const p = cellCenter(c.x, c.y);
      const d = (p.px - cx) ** 2 + (p.py - cy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x: c.x, y: c.y };
      }
    }
  if (!best)
    return { ok: false, reason: `${place.name}: keine Landzelle gefunden` };
  return { ok: true, goal: best };
}

function pathToPlace(place: Place, forceSea = false): void {
  // like the hover preview: a selection from another plane does not anchor
  if (!selected || selected.plane !== view.currentPlane) {
    statusEl.textContent =
      'Hex wählen — die Auto-Navigation startet an der Auswahl';
    return;
  }
  const resolved = resolvePlaceGoal(place);
  if (!resolved.ok) {
    statusEl.textContent = resolved.reason;
    statusEl.classList.add('warn');
    return;
  }
  commitRoute(selected, resolved.goal, place.name, forceSea);
}

// Ctrl+F (Cmd+F on macOS) jumps into the calculator box instead of opening
// the browser's find bar: the map is canvas pixels, not searchable text, so
// "find" should reach the app's own input. Skipped with no map loaded — the
// box is hidden, so the browser find is left to do its thing.
window.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f')
    return;
  if (summary === null) return;
  event.preventDefault();
  routeInput.focus();
  routeInput.select();
});

// Strg+/ (Cmd+/ on Apple) opens the prompt box's name search, the way Ctrl+F
// does for the calculator box. Matched by physical key (event.code) so it
// works on layouts where "/" needs a modifier; skipped with no map loaded —
// the index would be empty.
window.addEventListener('keydown', (event) => {
  if (
    !(event.ctrlKey || event.metaKey) ||
    (event.code !== 'Slash' && event.key !== '/')
  )
    return;
  if (summary === null) return;
  event.preventDefault();
  routeInput.value = '/';
  renderPromptSearch();
  routeInput.focus();
});

// The badges advertise the shortcut with the platform's modifier: ⌘ on Apple,
// Strg elsewhere (the handlers accept both). Each field hosts exactly one kbd.
const isApple = /Mac|iPhone|iPad|iPod/.test(navigator.platform);
const promptKbd = document.querySelector<HTMLElement>('#promptbox kbd');
if (promptKbd && isApple) {
  promptKbd.textContent = '⌘F';
}

function stage(text: string): void {
  loading.hidden = false;
  drop.hidden = true; // an empty viewer would otherwise show the hint through the spinner
  loadingText.textContent = text;
  statusEl.textContent = text;
}

/**
 * Building the hex paths and flooding the islands blocks the main thread, so the
 * work runs one painted frame after the indicator appears — started in the same
 * task it would never be visible.
 */
function afterPaint(text: string, work: () => void): void {
  stage(text);
  requestAnimationFrame(() => requestAnimationFrame(work));
}

function renderLegend(s: CrSummary): void {
  // Mit einer Auswahl auf der aktuellen Ebene zählt das Terrain-Panel die
  // Insel der ausgewählten Region statt der ganzen Karte — die Auswahl ist
  // der Arbeitskontext. Eine Auswahl von einer anderen Ebene zählt nicht.
  const land =
    selected && selected.plane === view.currentPlane
      ? view.islandAt(selected)
      : undefined;
  const cells = land ? land.cells : s.regions;
  const counts = new Map<Terrain, number>();
  for (const r of cells)
    counts.set(r.terrain, (counts.get(r.terrain) ?? 0) + 1);

  const title = legendBox.querySelector('summary');
  if (title)
    title.textContent = land
      ? `Terrain · ${land.name ?? `unbenannte Insel (${land.cells.length} Hex)`}`
      : 'Terrain';

  legend.innerHTML = '';
  for (const [terrain, count] of [...counts.entries()].sort(
    (a, b) => b[1] - a[1],
  )) {
    // a little table: swatch | name | count, the count right-aligned so the
    // numbers form a column instead of trailing each name
    const li = document.createElement('li');
    li.className =
      'grid grid-cols-[16px_1fr_max-content] items-center gap-x-1.5';
    const sw = terrainSwatch();
    applyTerrainSwatch(sw.fill, terrain);
    sw.root.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = TERRAIN_LABELS[terrain];
    if (terrain === 'unknown') {
      const raws = [
        ...new Set(
          cells.map((r) => r.terrainRaw).filter((v): v is string => !!v),
        ),
      ].slice(0, 4);
      if (raws.length)
        label.append(document.createTextNode(` (${raws.join(', ')})`));
    }
    const num = document.createElement('span');
    num.className = 'text-right tabular-nums text-muted';
    num.textContent = String(count);
    li.append(sw.root, label, num);
    legend.append(li);
  }
}

function renderPlanes(s: CrSummary): void {
  planeBox.hidden = s.planes.length <= 1;
  planePanel.innerHTML = '';
  for (const plane of s.planes) {
    const item = document.createElement('button');
    item.type = 'button';
    item.dataset['plane'] = String(plane);
    item.className =
      'flex cursor-pointer items-center rounded px-2 py-1.5 text-left hover:bg-control';
    item.textContent = `Ebene ${plane}`;
    item.addEventListener('click', () => {
      togglePanel(planePanel, false);
      selectPlane(plane);
    });
    planePanel.append(item);
  }
}

/** Die aktive Ebene im Menü markieren und im Button zeigen. */
function markPlane(plane: number): void {
  planeText.textContent = `Ebene ${plane}`;
  for (const item of planePanel.children) {
    const on = (item as HTMLElement).dataset['plane'] === String(plane);
    item.classList.toggle('bg-control', on);
    item.classList.toggle('text-accent', on);
  }
}

function renderDetail(region: Region | null): void {
  renderIslandEdit(region);
  detail.innerHTML = '';
  const rows: [string, string][] = region
    ? [
        ['Name', region.name ?? '—'],
        ['Koordinaten', `(${region.x}, ${region.y}) · Ebene ${region.plane}`],
        ['Terrain', region.terrainRaw ?? TERRAIN_LABELS[region.terrain]],
        ['ID', region.id ?? '—'],
      ]
    : [['—', 'Hex anklicken']];

  for (const [term, value] of rows) {
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.className = 'text-muted';
    dd.className = 'wrap-anywhere';
    dt.textContent = term;
    dd.textContent = value;
    detail.append(dt, dd);
  }
}

function show(s: CrSummary, name: string, ms: number): void {
  // only a stored view of *this* report is restored; a freshly dropped file starts fitted
  const restore =
    pendingRestore && pendingRestore.report === reportId(name, s.turn)
      ? pendingRestore
      : null;
  pendingRestore = null;
  summary = s;
  currentName = name;
  drop.hidden = true; // the hint is for an empty viewer only
  // the Taschenrechner keeps its text unless the report on screen changes
  const sameMap = restore !== null || reportId(name, s.turn) === report;
  report = reportId(name, s.turn);
  renames = readIslandNames(report, store);
  afterPaint(`zeichne ${s.regions.length} Regionen …`, () => {
    renderPlanes(s);
    view.renames = renames;
    const plane =
      restore && s.planes.includes(restore.plane)
        ? restore.plane
        : (s.planes[0] ?? 0);
    view.setData(s.regions, plane);
    markPlane(plane);
    if (restore) view.setView(restore); // same zoom, same corner of the map as before the reload
    persistSession(); // the view as it now stands: here, not from the packing that runs beside it
    selected = null;
    renderDetail(null);
    renderLegend(s); // nach dem Reset: immer die Gesamtstatistik der neuen Karte
    promptBox.hidden = false;
    if (sameMap) {
      if (restore?.route !== undefined) routeInput.value = restore.route;
      applyRouteInput(); // repaint the chip, the pills and the arrows for the kept text
    } else {
      clearRoutePrompt();
    }
    rebuildSearchIndex();
    loading.hidden = true;
    statusEl.textContent = reportLine(s, Boolean(restore), ms);
  });
  updateForget();
  updateExport();
  if (!restore) void rememberReport(name, s);
}

/** There is something to throw away only if a map is open or one was remembered. */
function updateForget(): void {
  forgetButton.disabled = !summary && storageNote === '';
}

/**
 * Export needs a map, and the island export needs a selected island: both say so on
 * the controls instead of answering a click with an empty status line.
 */
function updateExport(): void {
  const has = summary !== null && !exporting && currentBytes !== null;
  exportCrButton.disabled = !has;
  exportPngButton.disabled = summary === null || exporting;

  exportCrButton.title = renames.size
    ? `Karte als .cr speichern, mit ${renames.size} geänderten Inseln`
    : 'Karte als .cr speichern, so wie sie eingelesen wurde';
}

function scopeLabel(scope: ImageScope): string {
  return scope === 'view'
    ? 'Ansicht'
    : scope === 'island'
      ? 'Insel'
      : 'ganze Karte';
}

const megabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** The report line the status bar shows once a plane is on screen. */
function reportLine(s: CrSummary, restored: boolean, ms?: number): string {
  let other = 0;
  for (const [type, count] of Object.entries(s.blockCounts))
    if (type !== 'REGION') other += count;
  return (
    `${currentName ?? 'Karte'} · Runde ${s.turn ?? '?'} · ${s.regions.length} Regionen · ${other} andere Blöcke · ` +
    `${s.charset}${ms === undefined ? '' : ` · ${Math.round(ms)} ms`}` +
    (spritesFailed ? ' · ohne Terrain-Bilder' : '') +
    (restored ? ' · wiederhergestellt' : '') +
    storageNote
  );
}

/**
 * Keep the report that was just read, so the next visit opens with the same map.
 * The bytes go into IndexedDB as-is; the write runs after the map is on screen.
 */
async function rememberReport(name: string, s: CrSummary): Promise<void> {
  const bytes = pendingBytes;
  pendingBytes = null;
  if (!bytes || !report || !store) return;

  let note = '';
  if (bytes.length > MAX_REPORT_BYTES) {
    note = ` · Karte nicht gemerkt: ${(bytes.length / 1024 / 1024).toFixed(1)} MB sind zu groß`;
  } else {
    let outcome: ReportSave;
    try {
      outcome = await writeReport({
        report,
        name,
        turn: s.turn ?? null,
        savedAt: Date.now(),
        data: bytes,
      });
    } catch {
      outcome = 'failed';
    }
    if (outcome === 'too-large')
      note = ' · Karte nicht gemerkt: zu groß für den Speicher';
    else if (outcome !== 'stored')
      note = ' · Karte nicht gemerkt: Speicher voll oder blockiert';
  }

  if (note) {
    storageNote = note;
    // packing runs after the first paint, so the line that is already up needs the
    // note added to it, and only while it is still the line for this report
    if (summary === s) statusEl.textContent = reportLine(s, false);
  }
  updateForget();
}

/** Save where the map is looking: plane, zoom and pan. */
function persistSession(): void {
  if (!report || !currentName) return;
  writeSession(
    { report, name: currentName, ...view.viewport, route: routeInput.value },
    store,
  );
}

let sessionTimer: number | undefined;
function scheduleSession(): void {
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(persistSession, 400);
}

view.onView = scheduleSession;

/**
 * Re-open the map this browser was last shown: unpack its bytes, run them through
 * the same worker a drop uses, then put the plane, the zoom and the pan back.
 */
async function restoreReport(): Promise<void> {
  const stored = await readReport(store);
  if (!stored) return;
  const session = readSession(store);
  if (session && session.report !== stored.report) {
    report = null;
    currentName = null;
    return; // a leftover view of a different map: nothing to restore
  }
  const bytes = stored.data; // a structured clone out of IndexedDB: ours to keep
  pendingRestore = session;
  stage(`stelle ${stored.name} wieder her …`);
  currentBytes = bytes;
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
  getWorker().postMessage(
    { buffer, name: stored.name } satisfies WorkerRequest,
    [buffer],
  );
}

async function loadFile(file: File): Promise<void> {
  const size = `${(file.size / 1024 / 1024).toFixed(1)} MB`;
  stage(`lese ${file.name} (${size}) …`);
  const buffer = await file.arrayBuffer();
  pendingBytes = new Uint8Array(buffer.slice(0)); // keep a copy: the buffer itself is moved to the worker
  currentBytes = pendingBytes;
  pendingRestore = null; // a file the user just picked is not the stored view's map
  currentName = file.name;
  storageNote = '';
  stage(`parsen ${file.name} (${size}) …`);
  getWorker().postMessage({ buffer, name: file.name } satisfies WorkerRequest, [
    buffer,
  ]);
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void loadFile(file);
});

/** Ebene wechseln: der Kern des früheren select-`change`-Handlers. */
function selectPlane(plane: number): void {
  const s = summary;
  if (!s) return;
  markPlane(plane);
  afterPaint(`Ebene ${plane} …`, () => {
    view.setData(s.regions, plane);
    loading.hidden = true; // otherwise the stage indicator outlives the plane it was for
    statusEl.textContent = reportLine(s, false);
    applyRouteInput(); // the text stays; the arrows re-anchor once a region on this plane is picked
    view.setPath(null); // a path is computed on one plane's grid — it does not follow the switch
    if (summary) renderLegend(summary); // die Insel-Zählung gehört zur alten Ebene
    clearPreview();
    rebuildSearchIndex(); // the island half of the index belongs to the old plane
    const jump = pendingJump;
    pendingJump = null;
    if (jump) {
      view.selectRegion(jump); // a search hit from another plane: land on it
      view.flyToCell(jump.x, jump.y);
      statusEl.textContent = `${jump.name} (${jump.x},${jump.y}) · Ebene ${jump.plane}`;
    }
    scheduleSession();
  });
}

planeButton.addEventListener('click', () => {
  togglePanel(planePanel, planePanel.classList.contains('hidden'));
});

fitButton.addEventListener('click', () => {
  view.fit();
  scheduleSession();
});

for (const box of [legendBox, exportBox, regionBox]) {
  box.addEventListener('toggle', persistView);
}

/**
 * Throw the map away: off the screen and out of storage, so the next visit opens empty
 * instead of restoring it. The typed island names go with it — they belong to this map.
 */
function forgetMap(): void {
  void clearReport(store);
  clearIslandNames(store);
  view.setPath(null);
  clearPreview();
  summary = null;
  currentName = null;
  report = null;
  renames = new Map();
  selected = null;
  pendingBytes = null;
  currentBytes = null;
  pendingRestore = null;
  storageNote = '';
  view.renames = renames;
  view.setData([], 0); // empty plane: the paint is just the cleared canvas
  legend.innerHTML = '';
  const legendTitle = legendBox.querySelector('summary');
  if (legendTitle) legendTitle.textContent = 'Terrain';
  planePanel.innerHTML = '';
  planeBox.hidden = true;
  renderDetail(null);
  loading.hidden = true;
  statusEl.textContent = 'keine Karte geladen';
  drop.hidden = false; // the hint is for an empty viewer
  promptBox.hidden = true;
  clearRoutePrompt();
  placeIndex = emptySearchIndex();
  updateForget();
}

forgetButton.addEventListener('click', forgetMap);

islandInput.addEventListener('input', syncIslandSave);
islandInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    commitIslandName();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    renderIslandEdit(selected); // throw away what was typed
  }
});
islandSave.addEventListener('click', commitIslandName);

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * Write the map back out as a report: the bytes it was read from, with the typed
 * island names patched into the region blocks they belong to. Everything else in the
 * file, including the blocks this viewer does not read, comes back unchanged.
 */
exportCrButton.addEventListener('click', () => {
  const s = summary;
  const bytes = currentBytes;
  if (!s || !bytes || exporting) return;

  const patches = patchesForRenames(s.regions, renames);
  const filename = exportFilename(currentName ?? 'karte', 'portolan', 'cr');
  exporting = true;
  updateExport();

  afterPaint('schreibe .cr …', () => {
    try {
      const out = buildReportExport(bytes, patches, filename);
      saveBlob(out.blob, out.filename);
      const notes = [megabytes(out.blob.size), out.charset];
      if (patches.length)
        notes.push(`${out.written} Regionen mit neuem Inselnamen`);
      if (out.skipped)
        notes.push(
          `${out.skipped} Umbenennungen ohne Region in diesem Bericht`,
        );
      if (out.replaced)
        notes.push(`${out.replaced} Zeichen passen nicht in ${out.charset}`);
      statusEl.textContent = `.cr gespeichert: ${out.filename} · ${notes.join(' · ')}`;
    } catch (error) {
      statusEl.textContent = `.cr fehlgeschlagen: ${errorText(error)}`;
    } finally {
      exporting = false;
      loading.hidden = true;
      updateExport();
    }
  });
});

/** The chosen zoom in canvas px per hex, or undefined for the automatic size. */
function pngZoomPx(): number | undefined {
  return pngZoom.value === 'auto' ? undefined : Number(pngZoom.value);
}

/**
 * What the dialog's choices produce, before anything is painted: the size the
 * window really gets (the pixel budget may shrink it below the chosen zoom)
 * and the label caveat of the automatic sizing.
 */
function updatePngPlan(): void {
  const scope = pngScope.value as ImageScope;
  const painted = scope !== 'view';
  pngOpts.hidden = !painted;
  if (!painted) {
    pngSize.textContent = `Die Ansicht wird 1:1 exportiert, Gerätepixel inklusive: ${view.viewSize.width} × ${view.viewSize.height} px.`;
    pngSave.disabled = false;
    return;
  }

  const hexPx = pngZoomPx();
  const plan = planImage(view, scope, hexPx);
  if (!plan) {
    pngSize.textContent = 'Erst eine Insel auf der Karte wählen.';
    pngSave.disabled = true;
    return;
  }
  pngSave.disabled = false;

  const hexNow = plan.hexPx;
  const notes: string[] = [];
  if (
    hexPx !== undefined &&
    hexNow !== undefined &&
    plan.width * plan.height > EXPORT_MAX_PIXELS
  )
    notes.push(
      'Große Karte: wird streifenweise gerendert — das dauert einen Moment.',
    );
  if (
    hexPx === undefined &&
    hexNow !== undefined &&
    hexNow < LABEL_MIN_PX &&
    (pngNames.checked || pngCoords.checked)
  )
    notes.push(
      `Zu klein für Labels (< ${LABEL_MIN_PX} px/Hex) — beim automatischen Zoom bleiben sie leer.`,
    );
  pngSize.textContent =
    `${scopeLabel(scope)}: ${plan.width} × ${plan.height} px` +
    (hexNow === undefined ? '' : ` · ${Math.round(hexNow)} px/Hex`) +
    (notes.length ? `\n${notes.join(' ')}` : '');
}

/** Open the export dialog with the current map's defaults. */
function openPngDialog(): void {
  const island = view.selectedLandmass;
  const option = pngScope.options.namedItem('island');
  if (option) option.disabled = !island;
  if (option?.disabled && pngScope.value === 'island') pngScope.value = 'plane';
  pngZoom.value = 'auto';
  pngNames.checked = true;
  pngCoords.checked = true;
  pngIslands.checked = islandsToggle.checked;
  pngTiles.checked = tilesToggle.checked;
  pngCoast.checked = coastalToggle.checked;
  pngDeep.checked = deepToggle.checked;
  pngBg.value = 'dark';
  updatePngPlan();
  pngDlg.showModal();
}

/** Paint one PNG with the dialog's choices and hand it to the browser. */
function runPngExport(): void {
  if (!summary || exporting) return;
  const scope = pngScope.value as ImageScope;
  const island = view.selectedLandmass;
  const filename =
    scope === 'island'
      ? exportFilename(currentName ?? 'karte', 'insel', 'png', island?.name)
      : scope === 'plane'
        ? exportFilename(
            currentName ?? 'karte',
            `ebene-${view.currentPlane}`,
            'png',
          )
        : exportFilename(currentName ?? 'karte', 'ansicht', 'png');
  const hexPx = pngZoomPx();

  exporting = true;
  updateExport();
  pngDlg.close();

  // Escape cancels a running export: the banded path checks the signal between
  // bands. Only the painted scopes can take it — the view capture is one step.
  const abort = new AbortController();
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') abort.abort();
  };
  window.addEventListener('keydown', onKey);

  const base = scope === 'view' ? 'zeichne Ansicht …' : 'zeichne PNG …';
  loadingHint.hidden = scope === 'view';
  // The banded export reports every band: the bar fills and the spinner text
  // counts up. The fast path jumps 0 → 1 and reads as a flicker.
  const onProgress = (fraction: number): void => {
    const pct = Math.round(fraction * 100);
    progressBar.hidden = false;
    progressBar.setAttribute('aria-valuenow', String(pct));
    progressFill.style.width = `${pct}%`;
    const text = `${base} ${pct} %`;
    loadingText.textContent = text;
    statusEl.textContent = text;
  };

  afterPaint(base, () => {
    void (async () => {
      try {
        const out = await buildImageExport(view, filename, {
          scope,
          sprites: view.sprites,
          tiles: pngTiles.checked,
          deepOcean: pngDeep.checked,
          coastalHighlight: pngCoast.checked,
          islandNames: pngIslands.checked,
          showNames: pngNames.checked,
          showCoords: pngCoords.checked,
          background: pngBg.value === 'white' ? '#ffffff' : undefined,
          hexPx,
          onProgress,
          signal: abort.signal,
        });
        if (!out) {
          statusEl.textContent =
            'PNG fehlt: dieses Browser-Canvas erzeugt keine Datei';
        } else {
          saveBlob(out.blob, out.filename);
          statusEl.textContent = `PNG gespeichert: ${out.filename} · ${out.width} × ${out.height} px · ${megabytes(out.blob.size)}`;
        }
      } catch (error) {
        statusEl.textContent = abort.signal.aborted
          ? 'PNG abgebrochen'
          : `PNG fehlgeschlagen: ${errorText(error)}`;
      } finally {
        window.removeEventListener('keydown', onKey);
        exporting = false;
        loading.hidden = true;
        progressBar.hidden = true;
        progressFill.style.width = '0%';
        loadingHint.hidden = true;
        updateExport();
      }
    })();
  });
}

exportPngButton.addEventListener('click', () => {
  if (!summary || exporting) return;
  openPngDialog();
});
pngDlg.addEventListener('close', updateExport);
pngScope.addEventListener('change', updatePngPlan);
pngZoom.addEventListener('change', updatePngPlan);
pngNames.addEventListener('change', updatePngPlan);
pngCoords.addEventListener('change', updatePngPlan);
$<HTMLButtonElement>('pngcancel').addEventListener('click', () =>
  pngDlg.close(),
);
pngSave.addEventListener('click', runPngExport);

deepToggle.addEventListener('change', () => {
  view.showDeep = deepToggle.checked;
  view.draw();
  persistView();
});

regionNamesToggle.addEventListener('change', () => {
  view.showRegionNames = regionNamesToggle.checked;
  view.draw();
  persistView();
});

coordsToggle.addEventListener('change', () => {
  view.showCoords = coordsToggle.checked;
  view.draw();
  persistView();
});

coastalToggle.addEventListener('change', () => {
  view.showCoastal = coastalToggle.checked;
  view.draw();
  persistView();
});

/** Die Topbar-Popovers („Ansicht“, Ebenen-Menü): Klick toggelt, Klick
 *  außerhalb oder Esc schließt. `hidden` und `flex` werden gemeinsam
 *  gewechselt, damit keine der beiden Display-Klassen gegen die andere
 *  gewinnt. */
const viewMenu = $<HTMLDivElement>('viewmenu');
const viewButton = $<HTMLButtonElement>('viewbtn');
const viewPanel = $<HTMLDivElement>('viewpanel');

function togglePanel(panel: HTMLElement, open: boolean): void {
  panel.classList.toggle('hidden', !open);
  panel.classList.toggle('flex', open);
}

viewButton.addEventListener('click', () => {
  togglePanel(viewPanel, viewPanel.classList.contains('hidden'));
});
document.addEventListener('click', (event) => {
  const target = event.target as Node;
  if (!viewPanel.classList.contains('hidden') && !viewMenu.contains(target)) {
    togglePanel(viewPanel, false);
  }
  if (!planePanel.classList.contains('hidden') && !planeBox.contains(target)) {
    togglePanel(planePanel, false);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!viewPanel.classList.contains('hidden')) togglePanel(viewPanel, false);
  if (!planePanel.classList.contains('hidden')) togglePanel(planePanel, false);
});

islandsToggle.addEventListener('change', () => {
  view.showIslands = islandsToggle.checked;
  view.draw();
  persistView();
});

highlightToggle.addEventListener('change', () => {
  view.showHighlight = highlightToggle.checked;
  view.draw();
  persistView();
});

whirlsToggle.addEventListener('change', () => {
  view.showWhirls = whirlsToggle.checked;
  view.draw();
  persistView();
});

tilesToggle.addEventListener('change', () => {
  view.showSprites = tilesToggle.checked;
  view.draw();
  if (summary) renderLegend(summary); // the legend shows the tile or the colour
  persistView();
});

/**
 * csmapfx region graphics. Small (~100 KB) and optional: without them the map
 * stays the flat-colour viewer, so a missing manifest must not block anything.
 */
void TerrainSprites.load()
  .then((loaded) => {
    sprites = loaded;
    view.sprites = loaded;
    if (summary) renderLegend(summary);
    view.draw();
  })
  .catch(() => {
    spritesFailed = true;
    view.draw();
  });

// The animated overlays are optional on top: without them the map keeps the
// static mahlstrom/volcanoActive tiles, so a missing overlay must not block.
void FlipbookOverlay.load()
  .then((overlay) => {
    view.whirlOverlay = overlay;
    view.draw();
  })
  .catch(() => {});
void FlipbookOverlay.load('terrain/volcano-flipbook.png')
  .then((overlay) => {
    view.volcanoOverlay = overlay;
    view.draw();
  })
  .catch(() => {});

const resize = (): void =>
  view.resize(
    wrap.clientWidth,
    wrap.clientHeight,
    window.devicePixelRatio || 1,
  );
new ResizeObserver(resize).observe(wrap);
resize();

let dragDepth = 0;
const endDrag = (): void => {
  wrap.classList.remove('dragging');
  drop.hidden = Boolean(summary); // keep the hint only while nothing is loaded
};
window.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth++;
  wrap.classList.add('dragging');
  if (!summary) drop.hidden = false;
});
window.addEventListener('dragover', (event) => event.preventDefault());
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) endDrag();
});
window.addEventListener('drop', (event) => {
  event.preventDefault();
  dragDepth = 0;
  endDrag();
  const file = event.dataTransfer?.files?.[0];
  if (file) void loadFile(file);
});

getWorker();
void restoreReport();
