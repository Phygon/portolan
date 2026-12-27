import {
  BoxDashed,
  Calculator,
  CircleDashed,
  Compass,
  createIcons,
  createElement as createLucideElement,
  FolderOpen,
  Fullscreen,
  Layers,
  Map as MapIcon,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  PictureInPicture2,
  Save,
  ScrollText,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide';
import changelogMd from '../CHANGELOG.md?raw';
import {
  type ChangelogSection,
  type ChangelogSpan,
  parseChangelog,
} from './changelog.ts';
import { type CopyEntry, copyEntries } from './copy.ts';
import { decodeMap, encodeMap } from './cr/binary.ts';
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
import { type Region, TERRAIN_LABELS, type Terrain } from './model.ts';
import { EXPORT_MAX_PIXELS, LABEL_MIN_PX } from './render/export-image.ts';
import { flatColor, isMapStyle } from './render/map-style.ts';
import { MapView } from './render/map-view.ts';
import { Minimap } from './render/minimap.ts';
import { FlipbookOverlay, TerrainSprites } from './render/sprites.ts';
import type { Place } from './search/search.ts';
import {
  clearIslandNames,
  clearSession,
  deleteReport,
  type FlagStore,
  listReports,
  MAX_REPORT_BYTES,
  type MapSession,
  type ReportSave,
  readIslandNames,
  readPins,
  readReport,
  readSession,
  readStoredReport,
  readUserZones,
  readView,
  reportId,
  type StoredReport,
  touchReport,
  writeReport,
  writeSession,
  writeView,
} from './settings.ts';
import { type CalculatorState, setupCalculatorUI } from './ui/calculator.ts';
import { $, togglePanel } from './ui/dom.ts';
import { setupIslandEditor } from './ui/island-editor.ts';
import { setupOverlayUI } from './ui/overlay.ts';

// Die Icons im Markup sind <i data-lucide="…">-Platzhalter; createIcons tauscht
// sie gegen SVGs und kopiert deren Attribute (class, width, height).
createIcons({
  icons: {
    BoxDashed,
    Calculator,
    CircleDashed,
    Compass,
    FolderOpen,
    Fullscreen,
    Layers,
    Map: MapIcon,
    MapPin,
    PanelRightClose,
    PictureInPicture2,
    PanelRightOpen,
    Save,
    ScrollText,
    Search,
    SlidersHorizontal,
    X,
  },
});

type WorkerRequest = { buffer: ArrayBuffer; name: string; id: number };
type WorkerResponse =
  | { ok: true; id: number; name: string; summary: CrSummary }
  | { ok: false; id: number; name: string; error: string };

// Compile-Konstante aus vite.config (define __BUILD__): in GitHub Actions
// die SHA des gebauten Commits, lokal der lokale Stand. Gezeigt wird sie im
// Fuß des Versionshistorie-Dialogs.
declare const __BUILD__: { sha: string; date: string };

const canvas = $<HTMLCanvasElement>('map');
const statusEl = $<HTMLSpanElement>('status');
const reportMetaEl = $<HTMLDivElement>('reportmeta');
const fileInput = $<HTMLInputElement>('file');
const planeBox = $<HTMLDivElement>('planebox');
const planeButton = $<HTMLButtonElement>('planebtn');
const planePanel = $<HTMLDivElement>('planepanel');
const planeText = $<HTMLSpanElement>('planetext');
const mapsBox = $<HTMLDivElement>('mapsbox');
const mapsButton = $<HTMLButtonElement>('mapsbtn');
const mapsPanel = $<HTMLDivElement>('mapspanel');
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
const pngStyle = $<HTMLSelectElement>('pngstyle');
const pngCoast = $<HTMLInputElement>('pngcoast');
const pngDeep = $<HTMLInputElement>('pngdeep');
const pngBg = $<HTMLSelectElement>('pngbg');
const pngSize = $<HTMLParagraphElement>('pngsize');
const pngSave = $<HTMLButtonElement>('pngsave');
const minimapBox = $<HTMLDetailsElement>('minimapbox');
const legendBox = $<HTMLDetailsElement>('legendbox');
const exportBox = $<HTMLDetailsElement>('exportbox');
const regionBox = $<HTMLDetailsElement>('regionbox');
const islandsToggle = $<HTMLInputElement>('islands');
const highlightToggle = $<HTMLInputElement>('highlight');
const styleRadios = [
  ...document.querySelectorAll<HTMLInputElement>('input[name=mapstyle]'),
];
const whirlsToggle = $<HTMLInputElement>('whirls');
const deepToggle = $<HTMLInputElement>('deep');
const regionNamesToggle = $<HTMLInputElement>('regnames');
const coordsToggle = $<HTMLInputElement>('coords');
const coastalToggle = $<HTMLInputElement>('coastal');
const harborsToggle = $<HTMLInputElement>('harbors');
const shipsToggle = $<HTMLInputElement>('ships');
const landingToggle = $<HTMLInputElement>('landing');
const rulerToggle = $<HTMLInputElement>('ruler');
const pngRuler = $<HTMLInputElement>('pngruler');
const pngCartouche = $<HTMLInputElement>('pngcartouche');
const lhradiusToggle = $<HTMLInputElement>('lhradius');
const userzonesToggle = $<HTMLInputElement>('userzones');
const userpinsToggle = $<HTMLInputElement>('userpins');
const side = $<HTMLElement>('side');
const mainEl = document.querySelector<HTMLElement>('main');
const sideToggle = $<HTMLButtonElement>('sidetoggle');
const sideIconClose = $<HTMLSpanElement>('sidetog-i-close');
const sideIconOpen = $<HTMLSpanElement>('sidetog-i-open');
const legend = $<HTMLUListElement>('legend');
const detail = $<HTMLDListElement>('detail');
const drop = $<HTMLDivElement>('drop');
const loading = $<HTMLDivElement>('loading');
const loadingText = $<HTMLSpanElement>('loadingtext');
const progressBar = $<HTMLDivElement>('progressbar');
const progressFill = $<HTMLDivElement>('progressfill');
const loadingHint = $<HTMLSpanElement>('loadinghint');
const wrap = $<HTMLDivElement>('canvaswrap');
const promptBox = $<HTMLFormElement>('promptbox');

let summary: CrSummary | null = null;
let worker: Worker | null = null;
/** Parse-request sequence: the id of the newest request the screen waits for. */
let workerSeq = 0;
let wantedWorkerId = -1;
/**
 * Island names typed into the sidebar, for the report that is open now, plus the
 * id of that report. They live in `localStorage` under that id, so the same file
 * comes back with the names it was given; the report's own `Insel` tags stay
 * untouched in the parsed data.
 */
let renames = new Map<string, string>();
let report: string | null = null;
let selected: Region | null = null;
let pendingJump: Region | null = null;
const calculatorState: CalculatorState = {
  get summary() {
    return summary;
  },
  get selected() {
    return selected;
  },
  routeAnchor: null,
};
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
        // a switch overtook the parse: the newer request owns the map, stale is dropped
        if (message.id !== wantedWorkerId) return;
        if (!message.ok) {
          loading.hidden = true;
          if (!summary) drop.hidden = false; // empty viewer: hint again
          statusEl.textContent = `Parsen fehlgeschlagen: ${message.error}`;
          return;
        }
        show(message.summary, message.name);
      },
    );
  }
  return worker;
}

/**
 * Hand bytes to the parse worker under a sequence id: when a switch overtakes the
 * parse, the response for the older id is dropped — the newer parse owns the map.
 */
function postParse(buffer: ArrayBuffer, name: string): void {
  wantedWorkerId = ++workerSeq;
  getWorker().postMessage(
    { buffer, name, id: wantedWorkerId } satisfies WorkerRequest,
    [buffer],
  );
}

const view = new MapView(canvas);
const minimapCanvas = $<HTMLCanvasElement>('minimap');
const sidebarMinimap = new Minimap(minimapCanvas, view);
// Der aktive Instanz-Varial: beim Popout zeigt sie auf den frischen PiP-Canvas,
// sonst auf den Sidebar-Canvas. Alle Refresh-Hooks rufen `minimap.refresh()`.
let minimap = sidebarMinimap;
let pipMinimap: Minimap | null = null;

/**
 * Popout der Minimap in ein schwebendes Fenster — wie das Preview-Popout in
 * Markup Forge: Document Picture-in-Picture. Wichtig: wir adoptieren keinen
 * lebenden Canvas (der schließt das PiP-Fenster unter Chrome 158 sofort),
 * sondern legen einen frischen Canvas in den PiP-Root und binden eine zweite
 * `Minimap`-Instanz daran. Bake und Viewport-State kommen aus der geteilten
 * `view`, eine postMessage-Bridge braucht es deshalb nicht.
 */
const minimapPop = $<HTMLButtonElement>('minimappop');
const minimapPipped = $<HTMLDivElement>('minimappipped');
let pipWin: Window | null = null;
let pipBusy = false; // Sperre gegen einen zweiten Klick, solange requestWindow läuft
const canDetach =
  typeof window.documentPictureInPicture?.requestWindow === 'function';
minimapPop.hidden = !canDetach;

function reattachMinimap(): void {
  const win = pipWin;
  if (!pipWin) return; // schon zurückgeholt (pagehide + bewusster Close)
  pipWin = null;
  // Beim Schließen über die Fensterschleife ist win.closed schon gesetzt;
  // sonst (API-Return) schließen wir selbst.
  if (win && !win.closed) win.close();
  pipMinimap?.dispose();
  pipMinimap = null;
  minimap = sidebarMinimap;
  minimapCanvas.hidden = false;
  minimapPipped.hidden = true;
  minimapPop.hidden = !canDetach;
  minimap.refresh();
}

async function detachMinimap(): Promise<void> {
  const pip = window.documentPictureInPicture;
  if (!canDetach || !pip || pipWin || pipBusy) return;
  pipBusy = true;
  let win: Window;
  try {
    win = await pip.requestWindow({ width: 360, height: 320 });
  } catch (err) {
    pipBusy = false;
    // z.B. fehlende User-Activation: sichtbar machen statt still verschlucken
    statusEl.textContent = `Popout fehlgeschlagen: ${String(err)}`;
    return;
  }
  // Styles mit cloning, damit die Tailwind-Klassen des Canvas im PiP-Dokument
  // dieselbe Erscheinung haben (wie in Markup Forge' useDocumentPictureInPicture).
  for (const node of document.querySelectorAll('style, link[rel="stylesheet"]'))
    win.document.head.appendChild(node.cloneNode(true));
  win.document.title = 'portolan · Übersicht';
  win.document.body.style.cssText =
    'margin: 0; overflow: hidden; background: #000;';
  // Frischer Canvas im PiP-Dokument (keine Adoption des lebenden Sidebar-Canvas):
  // randlos, füllt das Fenster — der Bake wird letterboxt hineingeskaliert.
  // Die Größe kommt aus der PiP-Fenster selbst (px), nicht aus einer %-Kette:
  // Firefox löst `height: 100%` im PiP-Dokument nicht determinativ auf (Fallback
  // aufs intrinsische Verhältnis → Canvas bleibt auf beliebiger Höhe stehen und
  // folgt Fenster-Resizes nicht). Ein `resize`-Listener auf dem PiP-Fenster
  // setzt die px-Größe neu; der ResizeObserver des Minimap zeichnen dann.
  const pipCanvas = win.document.createElement('canvas');
  pipCanvas.style.cssText =
    'display: block; cursor: pointer; touch-action: none;';
  const fitPipCanvas = (): void => {
    pipCanvas.style.width = `${win.innerWidth}px`;
    pipCanvas.style.height = `${win.innerHeight}px`;
  };
  fitPipCanvas();
  win.document.body.appendChild(pipCanvas);
  win.addEventListener('resize', () => {
    fitPipCanvas();
    pipMinimap?.refresh();
  });
  minimapCanvas.hidden = true; // die Seitenleiste zeigt den Hint
  pipMinimap = new Minimap(pipCanvas, view, { fill: true });
  minimap = pipMinimap; // Refresh-Hooks folgen jetzt dem PiP-Canvas
  minimapPipped.hidden = false;
  minimapPop.hidden = true;
  win.addEventListener('pagehide', () => reattachMinimap());
  pipWin = win;
  pipBusy = false;
  minimap.refresh();
}

minimapPop.addEventListener('click', (e) => {
  // Ein Klick im <summary> toggle sonst zuerst die Fold-State.
  e.preventDefault();
  e.stopPropagation();
  void detachMinimap();
});

/**
 * The header toggles are the map's look, so they survive a reload. Storage can be
 * missing (private mode) or throw; `settings.ts` falls back to the defaults then.
 */
const store: FlagStore | undefined =
  typeof localStorage === 'undefined' ? undefined : localStorage;
const savedView = readView(store);
for (const radio of styleRadios)
  radio.checked = radio.value === savedView.style;
whirlsToggle.checked = savedView.whirls;
deepToggle.checked = savedView.deepOcean;
view.showDeep = savedView.deepOcean;
regionNamesToggle.checked = savedView.regionNames;
view.showRegionNames = savedView.regionNames;
coordsToggle.checked = savedView.coords;
view.showCoords = savedView.coords;
coastalToggle.checked = savedView.coastalHighlight;
view.showCoastal = savedView.coastalHighlight;
harborsToggle.checked = savedView.harbors;
view.showHarbors = savedView.harbors;
shipsToggle.checked = savedView.ships;
view.showShips = savedView.ships;
landingToggle.checked = savedView.landing;
view.showLanding = savedView.landing;
rulerToggle.checked = savedView.ruler;
view.showRuler = savedView.ruler;
pngCartouche.checked = savedView.cartouche;
lhradiusToggle.checked = savedView.lighthouseRadius;
view.showLighthouseRadius = savedView.lighthouseRadius;
userzonesToggle.checked = savedView.userZones;
view.showUserZones = savedView.userZones;
userpinsToggle.checked = savedView.userPins;
view.showUserPins = savedView.userPins;
islandsToggle.checked = savedView.islands;
highlightToggle.checked = savedView.highlight;
minimapBox.open = savedView.minimapOpen;
legendBox.open = savedView.terrainOpen;
exportBox.open = savedView.exportOpen;
regionBox.open = savedView.regionOpen;
view.mapStyle = savedView.style;
view.showWhirls = savedView.whirls;
view.showIslands = savedView.islands;
view.showHighlight = savedView.highlight;

const persistView = (): void =>
  writeView(
    {
      style: view.mapStyle,
      whirls: whirlsToggle.checked,
      islands: islandsToggle.checked,
      highlight: highlightToggle.checked,
      minimapOpen: minimapBox.open,
      terrainOpen: legendBox.open,
      exportOpen: exportBox.open,
      regionOpen: regionBox.open,
      sidebarOpen,
      deepOcean: deepToggle.checked,
      regionNames: regionNamesToggle.checked,
      coords: coordsToggle.checked,
      coastalHighlight: coastalToggle.checked,
      harbors: harborsToggle.checked,
      ships: shipsToggle.checked,
      landing: landingToggle.checked,
      ruler: rulerToggle.checked,
      cartouche: pngCartouche.checked,
      lighthouseRadius: lhradiusToggle.checked,
      userZones: userzonesToggle.checked,
      userPins: userpinsToggle.checked,
    },
    store,
  );

const calculator = setupCalculatorUI({
  view,
  state: calculatorState,
  promptBox,
  scheduleSession,
  gotoPlace,
  terrainSwatch,
  applyTerrainSwatch,
});
const showStatus = calculator.showStatus;
view.onSelect = (region) => {
  selected = region;
  calculator.clearRouteAnchor();
  view.clearGhost();
  scheduleSession();
  renderDetail(region);
  if (summary) renderLegend(summary);
  calculator.applyRouteInput();
};

const overlay = setupOverlayUI({
  view,
  store,
  getReport: () => report,
  getSummary: () => summary,
  showStatus,
  renderLegend,
});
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

const islandEditor = setupIslandEditor({
  view,
  store,
  getReport: () => report,
  getRenames: () => renames,
  getSelected: () => selected,
  getSummary: () => summary,
  renderDetail,
  renderLegend,
  updateExport,
});

function applyTerrainSwatch(el: HTMLElement, terrain: Terrain): void {
  el.style.background = flatColor(view.mapStyle, terrain);
  const tile =
    view.mapStyle === 'classic' ? sprites?.urlFor(terrain) : undefined;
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
  // Mit einer Regions-Auswahl (§14) zählt das Terrain-Panel die markierten
  // Hexe statt der ganzen Karte — die Auswahl ist der Arbeitskontext. Ohne
  // Markierung zählt es die Insel der ausgewählten Region, sonst die Karte.
  // Eine Auswahl von einer anderen Ebene zählt nicht (setData leert sie).
  const marked = view.selectionRegions();
  const land =
    marked.length === 0 && selected && selected.plane === view.currentPlane
      ? view.islandAt(selected)
      : undefined;
  const cells = marked.length > 0 ? marked : land ? land.cells : s.regions;
  const counts = new Map<Terrain, number>();
  for (const r of cells)
    counts.set(r.terrain, (counts.get(r.terrain) ?? 0) + 1);

  const title = legendBox.querySelector('summary');
  if (title)
    title.textContent =
      marked.length > 0
        ? `Terrain · Auswahl (${marked.length} Hex)`
        : land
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
  islandEditor.render(region);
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

function show(s: CrSummary, name: string): void {
  // only a stored view of *this* report is restored; a freshly dropped file starts fitted
  const restore =
    pendingRestore && pendingRestore.report === reportId(name, s.turn)
      ? pendingRestore
      : null;
  pendingRestore = null;
  summary = s;
  currentName = name;
  drop.hidden = true; // the idle hint belongs to the empty view; a drag re-shows it
  // the Taschenrechner keeps its text unless the report on screen changes
  const sameMap = restore !== null || reportId(name, s.turn) === report;
  report = reportId(name, s.turn);
  renames = readIslandNames(report, store);
  view.setUserZones(readUserZones(report, store)); // Zonen kommen mit der Karte zurück
  view.setPins(readPins(report, store)); // Pins kommen mit der Karte zurück
  afterPaint(`zeichne ${s.regions.length} Regionen …`, () => {
    renderPlanes(s);
    view.renames = renames;
    const plane =
      restore && s.planes.includes(restore.plane)
        ? restore.plane
        : (s.planes[0] ?? 0);
    view.setData(s.regions, plane);
    overlay.renderZoneList(); // die Zonenliste folgt der Ebene
    overlay.renderPinList();
    calculator.postTerrain(); // the route worker needs the terrain of this plane
    markPlane(plane);
    if (restore) view.setView(restore); // same zoom, same corner of the map as before the reload
    minimap.refresh();
    persistSession(); // the view as it now stands: here, not from the packing that runs beside it
    selected = null;
    renderDetail(null);
    renderLegend(s); // nach dem Reset: immer die Gesamtstatistik der neuen Karte
    promptBox.hidden = false;
    if (sameMap) {
      calculator.restorePrompt(restore?.route, restore?.ansStack);
    } else {
      calculator.clearRoutePrompt();
    }
    // the selection comes back with the session — when the region still
    // sits on the plane that is on screen (selectRegion fires onSelect,
    // so detail panel and route anchor follow)
    const sel = restore?.sel;
    if (sel && sel.plane === plane) {
      const region = s.regions.find(
        (r) => r.plane === plane && r.x === sel.x && r.y === sel.y,
      );
      if (region) view.selectRegion(region);
    }
    calculator.rebuildSearchIndex();
    loading.hidden = true;
    statusEl.textContent = '';
    showReportMeta(s);
  });
  updateForget();
  updateExport();
  if (upgradePending) void upgradeReport(s);
  else if (!restore) void rememberReport(name, s);
}

/** There is something to throw away only if a map is open or one was remembered. */
function updateForget(): void {
  const disabled = !summary && storageNote === '';
  forgetButton.disabled = disabled;
  forgetButton.hidden = disabled;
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
      : scope === 'selection'
        ? 'Auswahl'
        : 'ganze Karte';
}

const megabytes = (bytes: number): string =>
  `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** The report metadata line shown at the top of the sidebar: what the map is,
 *  plus the two things that went wrong if they did. */
function reportLine(s: CrSummary): string {
  return (
    `${currentName ?? 'Karte'} · ${s.regions.length} Regionen · Runde ${s.turn ?? '?'}` +
    (spritesFailed ? ' · ohne Geländebilder' : '') +
    storageNote
  );
}

function showReportMeta(s: CrSummary): void {
  const line = reportLine(s);
  reportMetaEl.textContent = line;
  reportMetaEl.title = line;
  reportMetaEl.hidden = false;
}

/** The parsed map in `encodeMap` form, or null when the summary does not fit. */
function binaryFor(s: CrSummary): Uint8Array | null {
  try {
    return encodeMap(s);
  } catch {
    return null; // the report bytes alone still save the map; only slowly
  }
}

/**
 * Keep the report that was just read, so the next visit opens with the same map.
 * IndexedDB gets the parsed map as a binary (a reopen reads it in milliseconds)
 * and the report bytes deflated beside it; the write runs after the map is on screen.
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
        binary: binaryFor(s),
        data: bytes,
        regions: s.regions.length,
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
    // packing runs after the first paint, so the metadata needs the note added
    // to it, and only while it is still the line for this report
    if (summary === s) showReportMeta(s);
  }
  updateForget();
  if (!mapsPanel.classList.contains('hidden')) void renderMapsPanel();
}

/** Save where the map is looking: plane, zoom and pan. */
function persistSession(): void {
  if (!report || !currentName) return;
  const prompt = calculator.getPromptSession();
  writeSession(
    {
      report,
      name: currentName,
      ...view.viewport,
      route: prompt.route,
      ...(selected
        ? { sel: { x: selected.x, y: selected.y, plane: selected.plane } }
        : {}),
      ...(prompt.ansStack.length > 0 ? { ansStack: prompt.ansStack } : {}),
    },
    store,
  );
}

let sessionTimer: number | undefined;
function scheduleSession(): void {
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(persistSession, 400);
}

view.onView = () => {
  closeCtxMenu(); // ein pan/zoom/fit lässt das Kopiermenü am alten Ort zurück
  minimap.refresh(); // der Viewport-Rahmen folgt
  scheduleSession();
};

/**
 * A stored map without a usable binary (migrated from v2, or written by a version
 * that could not encode one): after the worker has parsed it, the binary is
 * written into the store once, so the visit after that reopens fast.
 */
let upgradePending: {
  report: string;
  name: string;
  turn: number | null;
  savedAt: number;
  data: Uint8Array<ArrayBuffer>;
} | null = null;

/** Re-save a restored map with the binary it was parsed without. */
async function upgradeReport(s: CrSummary): Promise<void> {
  const pending = upgradePending;
  upgradePending = null;
  if (!pending) return;
  const binary = binaryFor(s);
  if (!binary) return;
  try {
    await writeReport({ ...pending, binary, regions: s.regions.length });
  } catch {
    // the store refused: the next visit takes the worker path again
  }
}

/** Re-open the map this browser was last shown. Only with a session: after
 *  „Schließen“ gibt es keine, und dann bleibt der Start leer — die Karte
 *  liegt weiter in der Bibliothek und lässt sich dort wieder öffnen. */
async function restoreReport(): Promise<void> {
  const session = readSession(store);
  if (!session) return; // nothing open on the last visit
  const stored = await readReport(store);
  if (!stored || session.report !== stored.report) return;
  await openStored(stored, session);
  void touchReport(stored.report);
}

/**
 * Put one stored map on screen. With a binary on file the parsed map is read
 * straight back — no worker, no text parse — and the report bytes sit by for the
 * `.cr` export; without one (or with one this version cannot read) the bytes go
 * through the same worker a drop uses, and the result is saved back with a
 * binary. Either way the plane, the zoom and the pan come back.
 */
async function openStored(
  stored: StoredReport,
  session: MapSession | null,
): Promise<void> {
  const bytes = stored.data; // a structured clone out of IndexedDB: ours to keep
  pendingRestore = session;
  currentBytes = bytes;

  if (stored.binary) {
    const summary = decodeMap(stored.binary);
    if (summary) {
      show(summary, stored.name);
      return;
    }
    // a binary from another format version: fall through to the text parse
  }
  upgradePending = {
    report: stored.report,
    name: stored.name,
    turn: stored.turn,
    savedAt: stored.savedAt,
    data: bytes,
  };

  stage(`stelle ${stored.name} wieder her …`);
  const buffer = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  );
  postParse(buffer, stored.name);
}

async function loadFile(file: File): Promise<void> {
  const size = `${(file.size / 1024 / 1024).toFixed(1)} MB`;
  stage(`lese ${file.name} (${size}) …`);
  const buffer = await file.arrayBuffer();
  pendingBytes = new Uint8Array(buffer.slice(0)); // keep a copy: the buffer itself is moved to the worker
  currentBytes = pendingBytes;
  pendingRestore = null; // a file the user just picked is not the stored view's map
  upgradePending = null; // a fresh file saves itself; nothing to upgrade
  currentName = file.name;
  storageNote = '';
  stage(`parsen ${file.name} (${size}) …`);
  postParse(buffer, file.name);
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
    overlay.renderZoneList(); // die Zonenliste folgt der Ebene
    overlay.renderPinList();
    calculator.postTerrain(); // the route worker needs the terrain of this plane
    minimap.refresh(); // neue Ebene: der Bake und der Rahmen gehören zur alten Ebene
    loading.hidden = true; // otherwise the stage indicator outlives the plane it was for
    statusEl.textContent = '';
    showReportMeta(s);
    calculator.applyRouteInput(); // the text stays; the arrows re-anchor once a region on this plane is picked
    view.setPath(null); // a path is computed on one plane's grid — it does not follow the switch
    calculator.clearRouteAnchor();
    if (summary) renderLegend(summary); // die Insel-Zählung gehört zur alten Ebene
    calculator.clearPreview();
    view.clearGhost(); // a path is computed on one plane's grid only
    calculator.rebuildSearchIndex(); // the island half of the index belongs to the old plane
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
  minimap.refresh();
  scheduleSession();
});

for (const box of [minimapBox, legendBox, exportBox, regionBox]) {
  box.addEventListener('toggle', persistView);
}

/**
 * Take the current map off the screen — the library keeps it. The session
 * loses its map, so the next visit starts empty instead of falling back to
 * the library's newest entry; the typed island names stay with the map.
 */
function closeCurrentMap(): void {
  if (!report) return;
  resetViewer();
  clearSession(store);
  if (!mapsPanel.classList.contains('hidden')) void renderMapsPanel();
}

/** Clear the screen back to the empty viewer — storage stays untouched. */
function resetViewer(): void {
  view.setPath(null);
  calculator.clearRouteAnchor();
  calculator.clearPreview();
  view.clearGhost();
  summary = null;
  currentName = null;
  report = null;
  renames = new Map();
  view.setUserZones([]); // Zonen gehören zur geschlossenen Karte
  view.setPins([]); // Pins gehören zur geschlossenen Karte
  overlay.renderZoneList();
  overlay.renderPinList();
  selected = null;
  pendingBytes = null;
  currentBytes = null;
  pendingRestore = null;
  upgradePending = null;
  storageNote = '';
  view.renames = renames;
  view.setData([], 0); // empty plane: the paint is just the cleared canvas
  minimap.refresh(); // die Minimap zeigt wieder „keine Karte geladen“
  legend.innerHTML = '';
  const legendTitle = legendBox.querySelector('summary');
  if (legendTitle) legendTitle.textContent = 'Terrain';
  planePanel.innerHTML = '';
  planeBox.hidden = true;
  renderDetail(null);
  loading.hidden = true;
  statusEl.textContent = 'keine Karte geladen';
  reportMetaEl.hidden = true;
  reportMetaEl.textContent = '';
  reportMetaEl.removeAttribute('title');
  drop.hidden = false; // the hint is for an empty viewer
  promptBox.hidden = true;
  calculator.clearRoutePrompt();
  calculator.clearSearchIndex();
  updateForget();
  closeCtxMenu();
}

forgetButton.addEventListener('click', closeCurrentMap);

// --- Das Karten-Popover: die Bibliothek gespeicherter Karten -----------------

/** Die Ansicht auf eine andere gespeicherte Karte umschalten; die offene
 *  Karte schließt nur das Panel. */
async function switchToMap(id: string): Promise<void> {
  togglePanel(mapsPanel, false);
  if (id === report) return; // schon auf dem Schirm
  const stored = await readStoredReport(id);
  if (!stored) {
    await renderMapsPanel(); // inzwischen verschwunden: die Liste frisiert sich neu
    return;
  }
  const session = readSession(store);
  await openStored(stored, session && session.report === id ? session : null);
  void touchReport(id);
}

/**
 * Eine Karte schließen: aus der Bibliothek weg, ihre Inselnamen gehen mit —
 * und vom Schirm, wenn sie die offene ist.
 */
async function closeMap(id: string): Promise<void> {
  await deleteReport(id);
  clearIslandNames(id, store);
  if (id === report) resetViewer();
  await renderMapsPanel();
}

/** Das Popover füllen: jede gespeicherte Karte, die offene markiert, jede
 *  Zeile schließbar. */
async function renderMapsPanel(): Promise<void> {
  mapsPanel.innerHTML = '';
  const entries = await listReports(store);
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'px-2 py-1.5 text-sm text-muted';
    empty.textContent = 'keine gespeicherten Karten';
    mapsPanel.append(empty);
    mapsPanel.append(forgetButton);
    return;
  }
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'flex items-center gap-0.5 rounded hover:bg-control';
    row.dataset['map'] = entry.report;
    const active = entry.report === report;
    const open = document.createElement('button');
    open.type = 'button';
    // eine Zeile: Name links (kürzt), Regionzahl und Größe rechtsbündig dahinter
    open.className = `flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-left${
      active ? ' bg-control text-accent' : ''
    }`;
    open.title = active ? `${entry.name} ist offen` : `${entry.name} öffnen`;
    const name = document.createElement('span');
    name.className = 'min-w-0 flex-1 truncate';
    // die Endung braucht die Zeile nicht zu nennen — Title und aria-label
    // führen den vollen Dateinamen weiter
    name.textContent = entry.name.replace(/\.(cr|txt)$/i, '');
    const meta = document.createElement('span');
    meta.className = 'shrink-0 text-xs tabular-nums text-muted';
    const parts: string[] = [];
    if (entry.regions != null) parts.push(`${entry.regions} Regionen`);
    if (entry.turn != null) parts.push(`Runde ${entry.turn}`);
    const sizeKB = entry.size / 1024;
    parts.push(
      sizeKB < 1024
        ? `${Math.max(1, Math.round(sizeKB))} KB`
        : `${(sizeKB / 1024).toFixed(1)} MB`,
    );
    meta.textContent = parts.join(' · ');
    open.append(name, meta);
    open.addEventListener('click', () => {
      void switchToMap(entry.report);
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className =
      'cursor-pointer rounded p-1 text-base leading-none text-muted hover:text-text';
    close.title = 'Karte aus der Bibliothek löschen';
    close.setAttribute('aria-label', `${entry.name} löschen`);
    // Direkt als SVG: ein zweiter createIcons-Lauf würde das ganze Dokument
    // scannen und für bereits gesetzte Header-Icons Warnungen streuen.
    close.append(
      createLucideElement(Trash2, {
        width: 15,
        height: 15,
        class: 'block',
        'aria-hidden': 'true',
      }),
    );
    close.addEventListener('click', (event) => {
      event.stopPropagation();
      void closeMap(entry.report);
    });
    row.append(open, close);
    mapsPanel.append(row);
  }
  mapsPanel.append(forgetButton);
}

mapsButton.addEventListener('click', () => {
  const opening = mapsPanel.classList.contains('hidden');
  togglePanel(mapsPanel, opening);
  if (opening) void renderMapsPanel();
});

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
  const plan = planImage(view, scope, hexPx, pngRuler.checked);
  if (!plan) {
    pngSize.textContent =
      scope === 'selection'
        ? 'Erst Regionen auf der Karte markieren.'
        : 'Erst eine Insel auf der Karte wählen.';
    pngSave.disabled = true;
    return;
  }
  pngSave.disabled = false;

  // the chart paints its own paper
  pngBg.disabled = pngStyle.value === 'chart';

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
  const selectionOption = pngScope.options.namedItem('selection');
  if (selectionOption) selectionOption.disabled = view.selectionCount === 0;
  if (selectionOption?.disabled && pngScope.value === 'selection')
    pngScope.value = 'plane';
  pngZoom.value = 'auto';
  pngNames.checked = true;
  pngCoords.checked = true;
  pngIslands.checked = islandsToggle.checked;
  pngStyle.value = view.mapStyle;
  pngCoast.checked = coastalToggle.checked;
  pngDeep.checked = deepToggle.checked;
  pngBg.value = 'dark';
  pngRuler.checked = view.showRuler;
  updatePngPlan();
  pngDlg.showModal();
}

/** Title of the cartouche: the island that is exported, else the report. */
function cartoucheText(
  scope: ImageScope,
  island: string | undefined,
): { title: string; subtitle: string } {
  const report = (currentName ?? 'Karte').replace(/\.cr2?$/i, '');
  const turn = summary?.turn;
  return {
    title: (scope === 'island' && island) || report,
    subtitle: turn === undefined ? 'Eressea' : `Eressea · Runde ${turn}`,
  };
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
        : scope === 'selection'
          ? exportFilename(currentName ?? 'karte', 'auswahl', 'png')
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
          // the screenshot shows the screen, whatever the dialog says
          style:
            scope === 'view' || !isMapStyle(pngStyle.value)
              ? view.mapStyle
              : pngStyle.value,
          deepOcean: pngDeep.checked,
          coastalHighlight: pngCoast.checked,
          islandNames: pngIslands.checked,
          showNames: pngNames.checked,
          showCoords: pngCoords.checked,
          background: pngBg.value === 'white' ? '#ffffff' : undefined,
          ruler: pngRuler.checked,
          cartouche: pngCartouche.checked
            ? cartoucheText(scope, island?.name)
            : undefined,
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
pngStyle.addEventListener('change', updatePngPlan);
pngNames.addEventListener('change', updatePngPlan);
pngCoords.addEventListener('change', updatePngPlan);
pngRuler.addEventListener('change', updatePngPlan);
pngCartouche.addEventListener('change', persistView);
$<HTMLButtonElement>('pngcancel').addEventListener('click', () =>
  pngDlg.close(),
);
pngSave.addEventListener('click', runPngExport);

// Versionshistorie-Dialog (DESIGN.md §13): CHANGELOG.md kommt als ?raw-Import
// beim Build mit hinein; der Parser (src/changelog.ts) ist pure, hier
// entsteht das DOM — ohne innerHTML, damit changelog-Text nie als Markup
// läuft. Neueste zuerst, Reihenfolge wie in der Datei.
const changelogDlg = $<HTMLDialogElement>('changelogdlg');
// SHA und Datum in eigenen Mono-Spans: das `·` zwischen ihnen steht in
// normaler Schrift — in Monospace wäre der Punkt eine volle Zellbreite und
// die Punkte im Fuß säßen ungleich.
$<HTMLSpanElement>('changelogbuild').textContent = __BUILD__.sha;
$<HTMLSpanElement>('changelogbuilddate').textContent = __BUILD__.date;

function appendChangelogSpans(el: HTMLElement, spans: ChangelogSpan[]): void {
  for (const span of spans) {
    if (span.href) {
      const a = document.createElement('a');
      a.className = 'bluelink';
      a.href = span.href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = span.text;
      el.append(a);
    } else if (span.code) {
      const c = document.createElement('code');
      c.className = 'rounded bg-control px-1 font-mono text-[12px]';
      c.textContent = span.text;
      el.append(c);
    } else {
      const s = document.createElement(span.bold ? 'strong' : 'span');
      s.textContent = span.text;
      el.append(s);
    }
  }
}

function renderChangelog(
  root: HTMLElement,
  sections: ChangelogSection[],
): void {
  root.replaceChildren();
  for (const section of sections) {
    const head = document.createElement('h3');
    head.className =
      'mt-3 mb-1 text-[12px] font-semibold text-accent tabular-nums first:mt-0';
    head.textContent = section.date;
    const list = document.createElement('ul');
    list.className = 'grid list-disc gap-1 pl-4 leading-relaxed';
    for (const item of section.items) {
      const li = document.createElement('li');
      if ('items' in item) {
        // Gruppe: Label-Punkt mit verschachtelter Unterliste (circle-Marker
        // zur Hierarchie).
        appendChangelogSpans(li, item.label);
        const sub = document.createElement('ul');
        sub.className = 'grid list-[circle] gap-1 pl-4 leading-relaxed';
        for (const spans of item.items) {
          const subli = document.createElement('li');
          appendChangelogSpans(subli, spans);
          sub.append(subli);
        }
        li.append(sub);
      } else {
        appendChangelogSpans(li, item.spans);
      }
      list.append(li);
    }
    root.append(head, list);
  }
}

renderChangelog($('changelogbody'), parseChangelog(changelogMd));
$('changelogbtn').addEventListener('click', () => changelogDlg.showModal());
$<HTMLButtonElement>('changelogclose').addEventListener('click', () =>
  changelogDlg.close(),
);

deepToggle.addEventListener('change', () => {
  view.showDeep = deepToggle.checked;
  view.draw();
  minimap.refresh(); // der Overview-Bake wird bei der Wahl neu gebacken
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
  minimap.refresh(); // der Overview-Bake wird bei der Wahl neu gebacken
  persistView();
});

harborsToggle.addEventListener('change', () => {
  view.showHarbors = harborsToggle.checked;
  view.draw();
  persistView();
});

shipsToggle.addEventListener('change', () => {
  view.showShips = shipsToggle.checked;
  view.draw();
  persistView();
});

landingToggle.addEventListener('change', () => {
  view.showLanding = landingToggle.checked;
  view.draw();
  persistView();
});

rulerToggle.addEventListener('change', () => {
  view.showRuler = rulerToggle.checked;
  view.draw();
  persistView();
});

lhradiusToggle.addEventListener('change', () => {
  view.showLighthouseRadius = lhradiusToggle.checked;
  view.draw();
  persistView();
});

userzonesToggle.addEventListener('change', () => {
  view.showUserZones = userzonesToggle.checked;
  view.draw();
  persistView();
});

userpinsToggle.addEventListener('change', () => {
  view.showUserPins = userpinsToggle.checked;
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
  if (!mapsPanel.classList.contains('hidden') && !mapsBox.contains(target)) {
    togglePanel(mapsPanel, false);
  }
  if (!ctxMenu.classList.contains('hidden') && !ctxMenu.contains(target)) {
    closeCtxMenu();
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!viewPanel.classList.contains('hidden')) togglePanel(viewPanel, false);
  if (!planePanel.classList.contains('hidden')) togglePanel(planePanel, false);
  if (!mapsPanel.classList.contains('hidden')) togglePanel(mapsPanel, false);
  closeCtxMenu();
});
// Ein zweiter Rechtsklick schließt ein offenes Kopiermenü — in der Capture-
// Phase, damit der Klick auf eine Region das gerade geöffnete Menü nicht
// sofort wieder schließt (der Canvas-Handler öffnet erst in der Bubble-Phase).
document.addEventListener(
  'contextmenu',
  (event) => {
    if (!ctxMenu.contains(event.target as Node)) closeCtxMenu();
  },
  true,
);

/**
 * Rechtsklick-Kontextmenü: Kopieren von Koordinaten, Name, Terrain und
 * Inselname — csmapfx' Popup „Zwischenablage“ (`map.cpp`), ohne dessen
 * Bearbeitungs-Einträge (Umbenennen, Terraformen, Insel benennen). Steht am
 * Cursor, geklemmt in den Viewport; Einträge ohne Wert fehlen (`copyEntries`).
 * Der Rechtsklick selbst ändert die Selektion nicht — wie in csmapfx.
 */
const ctxMenu = $<HTMLDivElement>('ctxmenu');

function closeCtxMenu(): void {
  togglePanel(ctxMenu, false);
}

view.onContextPick = (region, clientX, clientY) => {
  ctxMenu.innerHTML = '';
  const islandName = view.islandNameAt(region);
  for (const entry of copyEntries(region, islandName)) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className =
      'flex cursor-pointer items-baseline justify-between gap-4 rounded px-2 py-1 text-left hover:bg-control';
    const label = document.createElement('span');
    label.className = 'shrink-0 text-muted';
    label.textContent = entry.label;
    const value = document.createElement('span');
    value.className = 'wrap-anywhere text-right';
    value.textContent = entry.value;
    item.append(label, value);
    item.addEventListener('click', () => {
      closeCtxMenu();
      void copyValue(entry);
    });
    ctxMenu.append(item);
  }
  togglePanel(ctxMenu, true);
  // am Cursor platzieren, aber im Viewport bleiben
  const w = ctxMenu.offsetWidth;
  const h = ctxMenu.offsetHeight;
  ctxMenu.style.left = `${Math.max(4, Math.min(clientX, window.innerWidth - w - 4))}px`;
  ctxMenu.style.top = `${Math.max(4, Math.min(clientY, window.innerHeight - h - 4))}px`;
};

async function copyValue(entry: CopyEntry): Promise<void> {
  try {
    await navigator.clipboard.writeText(entry.value);
    showStatus(`${entry.label} kopiert`, false);
  } catch {
    showStatus('Kopieren fehlgeschlagen', true);
  }
}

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

for (const radio of styleRadios)
  radio.addEventListener('change', () => {
    if (!isMapStyle(radio.value)) return;
    view.mapStyle = radio.value;
    view.draw();
    minimap.refresh();
    if (summary) renderLegend(summary); // its swatches follow the style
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

const resize = (): void => {
  view.resize(
    wrap.clientWidth,
    wrap.clientHeight,
    window.devicePixelRatio || 1,
  );
  minimap.refresh(); // der sichtbare Weltrechteck-Ausschnitt hängt an der Canvas-Größe
};
new ResizeObserver(resize).observe(wrap);
resize();

let dragDepth = 0;
const endDrag = (): void => {
  wrap.classList.remove('dragging');
  drop.classList.remove('on-map');
  drop.hidden = Boolean(summary); // keep the hint only while nothing is loaded
};
window.addEventListener('dragenter', (event) => {
  event.preventDefault();
  dragDepth++;
  wrap.classList.add('dragging');
  // über offener Karte zeigt derselbe Hinweis, was der Drop mit ihr macht
  drop.classList.toggle('on-map', summary !== null);
  drop.hidden = false;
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
