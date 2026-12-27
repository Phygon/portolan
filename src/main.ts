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
import { cellCenter } from './render/hex.ts';
import { islandKey } from './render/islands.ts';
import { flatColor, isMapStyle } from './render/map-style.ts';
import { MapView, type OverlayTool } from './render/map-view.ts';
import { Minimap } from './render/minimap.ts';
import {
  expandIslands,
  extendSelection,
  invertSelection,
  selectAll,
  selectAllIslands,
} from './render/selection.ts';
import { shippingHover } from './render/shipping.ts';
import { FlipbookOverlay, TerrainSprites } from './render/sprites.ts';
import {
  clampFreeCells,
  ZONE_COLORS,
  type ZoneColorId,
  zoneCenter,
  zoneColor,
} from './render/zones.ts';
import type { HexPos } from './route/astar.ts';
import { computeRouteCore, type RouteOutcome } from './route/compute.ts';
import {
  EXPR_HELP,
  VARIABLES as EXPR_VARIABLES,
  type ExprVars,
  evaluateExpression,
  failedTokenRange,
  regionAttrMatches,
  regionHasAttr,
  type ScalarVar,
} from './route/expr.ts';
import {
  directionOf,
  isRouteInput,
  parseRoute,
  pathToTokens,
  ROUTE_DIRS,
  unknownTokens,
} from './route/route.ts';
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
  saveIslandName,
  savePins,
  saveUserZones,
  touchReport,
  writeReport,
  writeSession,
  writeView,
} from './settings.ts';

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

const $ = <T extends Element>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as unknown as T;
};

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
const zonetoolButton = $<HTMLButtonElement>('zonetool');
const zonePanel = $<HTMLDivElement>('zonepanel');
const zoneColors = $<HTMLDivElement>('zonecolors');
const zoneLabelInput = $<HTMLInputElement>('zonelabel');
const zoneList = $<HTMLDivElement>('zonelist');
const zoneCount = $<HTMLSpanElement>('zonecount');
const pintoolButton = $<HTMLButtonElement>('pintool');
const pinPanel = $<HTMLDivElement>('pinpanel');
const pinColors = $<HTMLDivElement>('pincolors');
const pinLabelInput = $<HTMLInputElement>('pinlabel');
const pinList = $<HTMLDivElement>('pinlist');
const pinCount = $<HTMLSpanElement>('pincount');
const selecttoolButton = $<HTMLButtonElement>('selecttool');
const selectPanel = $<HTMLDivElement>('selectpanel');
const selectCount = $<HTMLSpanElement>('selectcount');
const selectAllButton = $<HTMLButtonElement>('select-all');
const selectIslandsAllButton = $<HTMLButtonElement>('select-islands-all');
const selectNoneButton = $<HTMLButtonElement>('select-none');
const selectInvertButton = $<HTMLButtonElement>('select-invert');
const selectExtendButton = $<HTMLButtonElement>('select-extend');
const selectExpandIslandsButton = $<HTMLButtonElement>('select-expand-islands');
const selectToZoneButton = $<HTMLButtonElement>('select-to-zone');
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
const promptMode = $<HTMLSpanElement>('promptmode');
const ansLineEl = $<HTMLElement>('ansline');
const routeHl = $<HTMLDivElement>('routehl');
const promptSearchWrap = $<HTMLDivElement>('promptsearchwrap');
const promptSearch = $<HTMLUListElement>('promptsearch');
const promptHelpWrap = $<HTMLDivElement>('prompthelpwrap');
const promptHelp = $<HTMLUListElement>('prompthelp');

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
/**
 * Where the next route starts — the „Zielmarker“ Shift+clicks chain into one
 * route. The calculator line is the source of truth: `applyRouteInput`
 * derives the anchor from the parsed line's end (so a reload continues at
 * the line's goal, not the selection); commits set it explicitly. An empty
 * line, a plane switch or _Karte verwerfen_ ends the chain (the next route
 * starts at the selection).
 */
let routeAnchor: HexPos | null = null;
const routeStart = (): HexPos | null =>
  routeAnchor ?? (selected ? { x: selected.x, y: selected.y } : null);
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

// ---------------------------------------------------------------------------
// User zones (DESIGN.md §11): the tool button toggles the zone mode, the
// panel offers the palette strip, the caption field of the selected zone, and
// the list of the plane's zones. Every mutation flows back through
// `view.onZonesChange`, which persists it under the open report — the same
// per-report book as the island names.
// ---------------------------------------------------------------------------

view.onZonesChange = (zones) => {
  if (report !== null) saveUserZones(zones, report, store);
  renderZoneList();
};

// Eine frische oder geklickte Zone rückt ihr Beschriftungsfeld in den Fokus:
// das Feld übernimmt den Text, die Tastatur gehört der Zone — wie beim Pin
// (§12, Entscheidung 2026-12-14).
view.onZoneSelect = (zone) => {
  if (view.overlayTool !== 'zone') return;
  if (zone === null) {
    zoneLabelInput.value = '';
    return;
  }
  zoneLabelInput.value = zone.label;
  zoneLabelInput.focus();
  // Die Zeilen-Hervorhebung folgt der Auswahl sofort — auch wenn der Klick
  // vom Karten-Canvas kommt und kein onZonesChange (keine Mutation) auslöst.
  renderZoneList();
};

/** The palette strip: one swatch per entry; the active one is ringed. */
const colorButtons = new Map<ZoneColorId, HTMLButtonElement>();
for (const c of ZONE_COLORS) {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.title = `Neue Zone in ${c.label}`;
  swatch.className =
    'h-5 w-5 flex-none cursor-pointer rounded-full border border-line';
  swatch.style.backgroundColor = c.hex;
  swatch.addEventListener('click', () => {
    view.setZoneColor(c.id);
    for (const [id, btn] of colorButtons) {
      btn.classList.toggle('ring-2', id === c.id);
      btn.classList.toggle('ring-white/80', id === c.id);
    }
  });
  zoneColors.appendChild(swatch);
  colorButtons.set(c.id, swatch);
}
colorButtons.get('red')?.classList.add('ring-2', 'ring-white/80');

/** One row per zone of the plane on screen: dot, label, delete. */
function renderZoneList(): void {
  zoneList.replaceChildren();
  const plane = view.currentPlane;
  let index = 0;
  let total = 0;
  for (const zone of view.userZoneList) {
    total++;
    if (zone.plane !== plane) continue;
    const color = zoneColor(zone.color);
    const row = document.createElement('div');
    row.className =
      'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-control' +
      (zone.id === view.selectedZone ? ' bg-control' : '');
    row.title = 'Klick zentriert die Karte auf die Zone';

    // the dot toggles visibility: filled = shown, hollow = hidden
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.title = zone.hidden ? 'Zone zeigen' : 'Zone verstecken';
    dot.className = 'h-3 w-3 flex-none cursor-pointer rounded-full border';
    dot.style.borderColor = color.hex;
    if (!zone.hidden) dot.style.backgroundColor = color.hex;
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      view.setZoneHidden(zone.id, !zone.hidden);
    });

    const label = document.createElement('span');
    label.className = 'min-w-0 flex-1 truncate text-[12px]';
    const shape =
      zone.shape.kind === 'disk'
        ? `Radius ${zone.shape.radius}`
        : `${zone.shape.cells.length} Hex`;
    label.textContent =
      zone.label === ''
        ? `Zone ${index + 1} · ${color.label} · ${shape}`
        : zone.label;
    index++;

    const del = document.createElement('button');
    del.type = 'button';
    del.title = 'Zone löschen';
    del.className =
      'flex-none cursor-pointer rounded px-1 text-[13px] leading-none text-muted hover:text-text';
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      view.deleteZone(zone.id);
    });

    row.addEventListener('click', () => {
      view.selectZone(zone.id);
      const c = zoneCenter(zone);
      const { px, py } = cellCenter(c.x, c.y);
      view.centerOn(px, py);
    });

    row.append(dot, label, del);
    zoneList.appendChild(row);
  }
  // das Beschriftungsfeld folgt der Auswahl, außer es ist gerade aktiv —
  // ohne Auswahl steht es leer (etwa nach dem Öffnen einer anderen Karte)
  const selected = view.userZoneList.find((z) => z.id === view.selectedZone);
  if (document.activeElement !== zoneLabelInput)
    zoneLabelInput.value = selected?.label ?? '';
  if (total === 0) zoneCount.textContent = '';
  else if (index === total)
    zoneCount.textContent = total === 1 ? '1 Zone' : `${total} Zonen`;
  else zoneCount.textContent = `${index} von ${total} Zonen`;
}

// Das Beschriftungsfeld editiert die gewählte Zone: jeder Tastenschlag
// zeichnet die Karte neu und persistiert den Text; Enter oder Blur beenden
// die Bearbeitung einfach — dasselbe Feld-Muster wie beim Pin (§12).
zoneLabelInput.addEventListener('input', () => {
  const id = view.selectedZone;
  if (id === null) return;
  view.setZoneLabel(id, zoneLabelInput.value);
});

// ---------------------------------------------------------------------------
// User pins (DESIGN.md §12): the tool button toggles the pin mode, the panel
// offers the palette strip, the caption field of the selected pin, and the
// list of the plane's pins. Every mutation flows back through
// `view.onPinsChange`, which persists it under the open report.
// ---------------------------------------------------------------------------

view.onPinsChange = (pins) => {
  if (report !== null) savePins(pins, report, store);
  renderPinList();
};

// Ein frischer oder geklickter Pin rückt sein Beschriftungsfeld in den
// Fokus: das Feld übernimmt den Text, die Tastatur gehört dem Pin.
view.onPinSelect = (pin) => {
  if (view.overlayTool !== 'pin') return;
  if (pin === null) {
    pinLabelInput.value = '';
    return;
  }
  pinLabelInput.value = pin.label;
  pinLabelInput.focus();
  // Die Zeilen-Hervorhebung folgt der Auswahl sofort — auch wenn der Klick
  // vom Karten-Canvas kommt und kein onPinsChange (keine Mutation) auslöst.
  renderPinList();
};

/** Der Farbstreifen für Pins: ein Swatch pro Eintrag; der aktive trägt den Ring. */
const pinColorButtons = new Map<ZoneColorId, HTMLButtonElement>();
for (const c of ZONE_COLORS) {
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.title = `Neuen Pin in ${c.label}`;
  swatch.className =
    'h-5 w-5 flex-none cursor-pointer rounded-full border border-line';
  swatch.style.backgroundColor = c.hex;
  swatch.addEventListener('click', () => {
    view.setPinColor(c.id);
    for (const [id, btn] of pinColorButtons) {
      btn.classList.toggle('ring-2', id === c.id);
      btn.classList.toggle('ring-white/80', id === c.id);
    }
  });
  pinColors.appendChild(swatch);
  pinColorButtons.set(c.id, swatch);
}
pinColorButtons.get('red')?.classList.add('ring-2', 'ring-white/80');

/** One row per pin of the plane on screen: dot, caption, delete. */
function renderPinList(): void {
  pinList.replaceChildren();
  const plane = view.currentPlane;
  let index = 0;
  let total = 0;
  for (const pin of view.pinList) {
    total++;
    if (pin.plane !== plane) continue;
    const color = zoneColor(pin.color);
    const row = document.createElement('div');
    row.className =
      'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-control' +
      (pin.id === view.selectedPin ? ' bg-control' : '');
    row.title = 'Klick zentriert die Karte auf den Pin';

    // the dot toggles visibility: filled = shown, hollow = hidden
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.title = pin.hidden ? 'Pin zeigen' : 'Pin verstecken';
    dot.className = 'h-3 w-3 flex-none cursor-pointer rounded-full border';
    dot.style.borderColor = color.hex;
    if (!pin.hidden) dot.style.backgroundColor = color.hex;
    dot.addEventListener('click', (e) => {
      e.stopPropagation();
      view.setPinHidden(pin.id, !pin.hidden);
    });

    const label = document.createElement('span');
    label.className = 'min-w-0 flex-1 truncate text-[12px]';
    label.textContent =
      pin.label === '' ? `Pin ${index + 1} · ${color.label}` : pin.label;
    index++;

    const del = document.createElement('button');
    del.type = 'button';
    del.title = 'Pin löschen';
    del.className =
      'flex-none cursor-pointer rounded px-1 text-[13px] leading-none text-muted hover:text-text';
    del.textContent = '×';
    del.addEventListener('click', (e) => {
      e.stopPropagation();
      view.deletePin(pin.id);
    });

    row.addEventListener('click', () => {
      view.selectPin(pin.id);
      const { px, py } = cellCenter(pin.x, pin.y);
      view.centerOn(px, py);
    });

    row.append(dot, label, del);
    pinList.appendChild(row);
  }
  // das Beschriftungsfeld folgt der Auswahl, außer es ist gerade aktiv —
  // ohne Auswahl steht es leer (etwa nach dem Öffnen einer anderen Karte)
  const selected = view.pinList.find((p) => p.id === view.selectedPin);
  if (document.activeElement !== pinLabelInput)
    pinLabelInput.value = selected?.label ?? '';
  if (total === 0) pinCount.textContent = '';
  else if (index === total)
    pinCount.textContent = total === 1 ? '1 Pin' : `${total} Pins`;
  else pinCount.textContent = `${index} von ${total} Pins`;
}

// Das Beschriftungsfeld editiert den gewählten Pin: jeder Tastenschlag
// zeichnet die Karte neu und persistiert den Text; Enter oder Blur beenden
// die Bearbeitung einfach.
pinLabelInput.addEventListener('input', () => {
  const id = view.selectedPin;
  if (id === null) return;
  view.setPinLabel(id, pinLabelInput.value);
});

/** Overlay-Modus umschalten: Zone und Pin schließen sich aus. Button-Akzent,
 * Panel und Cursor folgen; der Karten-Zustand lebt in map-view. */
function setOverlayTool(tool: OverlayTool): void {
  view.setOverlayTool(tool);
  const zoneOn = tool === 'zone';
  const pinOn = tool === 'pin';
  const selectOn = tool === 'select';
  zonetoolButton.setAttribute('aria-pressed', String(zoneOn));
  togglePanel(zonePanel, zoneOn);
  pintoolButton.setAttribute('aria-pressed', String(pinOn));
  togglePanel(pinPanel, pinOn);
  selecttoolButton.setAttribute('aria-pressed', String(selectOn));
  togglePanel(selectPanel, selectOn);
  if (zoneOn) renderZoneList();
  if (pinOn) renderPinList();
  if (selectOn) renderSelectCount();
  if (!zoneOn) zoneLabelInput.value = '';
  if (!pinOn) pinLabelInput.value = '';
}

/** Panel count and the enabled state of the operations that need a selection. */
function renderSelectCount(): void {
  const count = view.selectionCount;
  selectCount.textContent = count > 0 ? `${count} markiert` : '';
  selectExtendButton.disabled = count === 0;
  selectExpandIslandsButton.disabled = count === 0;
  selectToZoneButton.disabled = count === 0;
}

/** A panel operation on the current plane's regions. */
function applySelection(next: ReadonlySet<string>): void {
  view.setSelection(next);
}

selectAllButton.addEventListener('click', () =>
  applySelection(selectAll(view.currentRegions)),
);
selectIslandsAllButton.addEventListener('click', () =>
  applySelection(selectAllIslands(view.currentRegions)),
);
selectNoneButton.addEventListener('click', () => view.clearSelection());
selectInvertButton.addEventListener('click', () =>
  applySelection(invertSelection(currentSelectionSet(), view.currentRegions)),
);
selectExtendButton.addEventListener('click', () =>
  applySelection(extendSelection(currentSelectionSet(), view.currentRegions)),
);
selectExpandIslandsButton.addEventListener('click', () =>
  applySelection(expandIslands(currentSelectionSet(), view.currentRegions)),
);

// Die Auswahl wird zur freien Zone (DESIGN.md §14): Zellen in Ebenen-
// Reihenfolge, gestutzt auf MAX_FREE_CELLS. Danach gehört die Zone der
// Auswahl — die Markierung leert sich und das Zonen-Werkzeug übernimmt,
// damit die frische Zone gleich beschriftet werden kann.
selectToZoneButton.addEventListener('click', () => {
  const marked = view.selectionRegions();
  if (marked.length === 0) return;
  const cells = clampFreeCells(
    marked.map((r) => [r.x, r.y] as [number, number]),
  );
  // Erst das Werkzeug wechseln, dann anlegen: onZoneSelect fokussiert das
  // Beschriftungsfeld nur, wenn das Zonen-Werkzeug aktiv ist.
  setOverlayTool('zone');
  view.addFreeZone(cells);
  view.clearSelection();
  showStatus(
    cells.length < marked.length
      ? `Zone mit ${cells.length} Hex erstellt (von ${marked.length} markiert)`
      : `Zone mit ${cells.length} Hex erstellt`,
    false,
  );
});

/** The live selection as a set — the panel ops start from the map's own state. */
function currentSelectionSet(): Set<string> {
  const set = new Set<string>();
  for (const r of view.selectionRegions()) set.add(`${r.x},${r.y},${r.plane}`);
  return set;
}

selecttoolButton.addEventListener('click', () => {
  setOverlayTool(view.overlayTool === 'select' ? 'none' : 'select');
});

zonetoolButton.addEventListener('click', () => {
  setOverlayTool(view.overlayTool === 'zone' ? 'none' : 'zone');
});

pintoolButton.addEventListener('click', () => {
  setOverlayTool(view.overlayTool === 'pin' ? 'none' : 'pin');
});

// Die Auswahl ist flüchtig: Zählung und Legende folgen ihr sofort, nichts wird
// gespeichert (§14).
view.onSelectionChange = () => {
  renderSelectCount();
  if (summary) renderLegend(summary);
};

// Esc verlässt den Overlay-Modus, Delete löscht das gewählte Element.
// Textboxen behalten ihre Tasten — das Werkzeug gehört der Karte, nicht der
// Zeile. Ausnahme (Entscheidung 2026-12-15): ENTF/Backspace im *leeren*
// Beschriftungsfeld löscht die Auswahl. Eine frische Zone oder ein frischer
// Pin landet mit Fokus im Feld, und im leeren Feld hat die Taste nichts zu
// editieren — vorher verschluckte sie das Feld und die Zone ließ sich erst
// nach einem Esc-Blur löschen.
window.addEventListener('keydown', (event) => {
  const tool = view.overlayTool;
  if (tool === 'none') return;
  const target = event.target;
  const inField =
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement;
  if (inField) {
    if (event.key === 'Escape' && target instanceof HTMLInputElement)
      target.blur();
    const caption = tool === 'zone' ? zoneLabelInput : pinLabelInput;
    const deleteEmptyCaption =
      (event.key === 'Delete' || event.key === 'Backspace') &&
      target === caption &&
      caption.value === '';
    if (!deleteEmptyCaption) return;
    event.preventDefault();
  }
  if (event.key === 'Escape') {
    setOverlayTool('none');
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    if (tool === 'zone' && view.deleteSelectedZone())
      showStatus('Zone gelöscht', false);
    if (tool === 'pin' && view.deleteSelectedPin())
      showStatus('Pin gelöscht', false);
  }
});

// Rechtsklick verlässt den Overlay-Modus wie Esc — auf der Karte wie auf einem
// Overlay-Panel — ohne das native Menü. Textfelder (Pin-Label, Prompt-Box) und
// das Kopiermenü bleiben außen vor: sie behalten ihr natives Menü, und ein
// Rechtsklick mitten im Label-Edit soll das Werkzeug nicht beenden. Ein
// Panel-Rechtsklick außerhalb der Felder schließt das Werkzeug, auch wenn der
// Zeiger nicht auf der Karte sitzt.
function exitOverlayOnContextMenu(event: MouseEvent): void {
  if (view.overlayTool === 'none') return;
  if (event.target instanceof HTMLInputElement) return;
  event.preventDefault();
  setOverlayTool('none');
}
canvas.addEventListener('contextmenu', exitOverlayOnContextMenu);
zonePanel.addEventListener('contextmenu', exitOverlayOnContextMenu);
pinPanel.addEventListener('contextmenu', exitOverlayOnContextMenu);
selectPanel.addEventListener('contextmenu', exitOverlayOnContextMenu);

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
 * Alt+Shift+Enter in the searches), Shift+click chains the sketch into the
 * calculator box. The preview runs on a reduced expansion budget: it is
 * interactive, the committed route keeps the full one.
 */
const PREVIEW_MAX_EXPAND = 77777;

/** Search rows show their route distance. The A* budget (ROW_EXPAND_BUDGET)
 *  bounds how far the search may explore per row; past it the row shows the
 *  lower bound „≥N Hex“ — the goal is at least N away, not an artificial cap. */
const ROW_EXPAND_BUDGET = 77777;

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

/**
 * Status lines that outlive the hover line: what a click or Shift+Enter was
 * about stays on the bar until the pointer moves to another cell — releasing
 * Shift must not replace it with the hover text of the cell the pointer
 * happens to rest on. A fresh live preview supersedes the pin explicitly.
 */
let pinnedStatus: { text: string; warn: boolean; cell: string } | null = null;

/**
 * Flashes the pill twice: whenever a commit is refused or fails to parse
 * (blocked Shift+click, Enter on a broken formula or on a route whose tokens
 * run out), the box points at itself as the reason.
 */
function flashPromptBox(): void {
  promptBox.classList.remove('flash-error');
  void promptBox.offsetWidth; // restart the animation if it is still running
  promptBox.classList.add('flash-error');
}
// the class must not linger: a stale one would let any state-dependent rule
// on #promptbox re-run the flash later (hover used to restart it)
promptBox.addEventListener('animationend', (e) => {
  if (e.animationName === 'promptbox-flash')
    promptBox.classList.remove('flash-error');
});

function showStatus(text: string, warn: boolean): void {
  pinnedStatus = {
    text,
    warn,
    cell: lastHover ? `${lastHover.cell.x},${lastHover.cell.y}` : '',
  };
  statusEl.textContent = text;
  statusEl.classList.toggle('warn', warn);
}

function applyHoverStatus(): void {
  if (pinnedStatus) {
    const cell = lastHover ? `${lastHover.cell.x},${lastHover.cell.y}` : '';
    if (cell === pinnedStatus.cell) {
      statusEl.textContent = pinnedStatus.text;
      statusEl.classList.toggle('warn', pinnedStatus.warn);
      return;
    }
    pinnedStatus = null; // the pointer moved on: the hover line is what matters now
  }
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

let hoverToken = 0;

async function updateHoverPreview(force = false): Promise<void> {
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
    ++hoverToken; // invalidate an in-flight preview so it cannot overwrite this clear
    clearPreview();
    previewSuffix = '';
    // while the popover is open the search owns the preview — its delta stays;
    // otherwise the hover preview is gone and so is the chip's delta
    if (promptSearchWrap.hidden) {
      previewHexes = null;
      renderRouteLab();
    }
    applyHoverStatus();
    return;
  }
  const r = hover.region;
  const { x, y } = hover.cell;
  if (!force && previewCell && previewCell.x === x && previewCell.y === y)
    return; // same cell — nothing new to draw or say
  previewCell = { x, y };
  // the preview leaves from the chain's current start: the last pin, or the
  // selection — so Shift+clicks keep chaining what you see
  const start = routeStart() ?? { x: selected.x, y: selected.y };
  if (r.x === start.x && r.y === start.y) {
    ++hoverToken; // invalidate an in-flight preview so it cannot overwrite this clear
    view.setPreview(null); // the route to yourself is a dot
    view.setBlockedCursor(false);
    previewSuffix = '';
    previewWarn = false;
    previewHexes = null;
    renderRouteLab();
    applyHoverStatus();
    return;
  }
  const token = ++hoverToken;
  const res = await computeRouteAsync(
    start,
    { x: r.x, y: r.y },
    altHeld,
    PREVIEW_MAX_EXPAND,
  );
  // latest wins: a newer pointermove (or a key release) posted after this one,
  // so this result is stale — drop it, the newer preview owns the map
  if (token !== hoverToken) return;
  if (res.ok) {
    pinnedStatus = null; // a fresh sketch supersedes the pinned message
    view.setPreview(res.path, res.mode);
    view.setBlockedCursor(false);
    const kind = res.mode === 'sea' ? 'Seeweg' : 'Landweg';
    previewSuffix = ` · ${kind} ${res.path.length - 1} Hex`;
    previewWarn = false;
    previewHexes = res.path.length - 1; // the chip's „+N Regionen“ delta
    renderRouteLab();
  } else {
    // no way through: the best partial walk shows how far either mode got,
    // ending in a red ✕ — and the cursor says "no" before anyone clicks
    previewWarn = true;
    view.setBlockedCursor(true);
    if (res.partial) {
      pinnedStatus = null; // a fresh sketch supersedes the pinned message
      view.setPreview(res.partial.cells, res.partial.mode, res.partial.end);
      previewSuffix = ` · kein Weg — Teilpfad ${res.partial.cells.length - 1} Hex`;
    } else {
      view.setPreview(null);
      previewSuffix = ' · kein Weg';
    }
    // no way through: the chip must not claim a „+N“ for an unreachable goal
    previewHexes = null;
    renderRouteLab();
  }
  applyHoverStatus();
}

view.onHover = (region, cell) => {
  if (!loading.hidden) return; // the loading line owns the status bar meanwhile
  // null cell = the pointer left the canvas — drop the hover, no fake (0,0)
  lastHover = cell ? { region, cell } : null;
  // overlay tool: the status line names the zone or pin under the cursor
  if (view.overlayTool === 'zone' && cell) {
    const zone = view.zoneAtCell(cell.x, cell.y);
    if (zone) {
      const color = zoneColor(zone.color);
      const shape =
        zone.shape.kind === 'disk'
          ? `Radius ${zone.shape.radius}`
          : `${zone.shape.cells.length} Hex`;
      hoverStatus =
        zone.label === ''
          ? `Zone · ${color.label} · ${shape}`
          : `Zone · ${color.label} · ${shape} · ${zone.label}`;
      applyHoverStatus();
      return;
    }
  }
  if (view.overlayTool === 'pin' && cell) {
    const pin = view.pinAtCell(cell.x, cell.y);
    if (pin) {
      const color = zoneColor(pin.color);
      hoverStatus =
        pin.label === ''
          ? `Pin · ${color.label}`
          : `Pin · ${color.label} · ${pin.label}`;
      applyHoverStatus();
      return;
    }
  }
  if (region) {
    const island = view.islandAt(region);
    const where = island?.name
      ? ` auf ${island.name}`
      : island
        ? ` · unbenannte Insel (${island.cells.length} Hex)`
        : '';
    const shipping = shippingHover(region);
    hoverStatus = `${region.name ?? '(unbenannt)'} (${region.x},${region.y})${where}${shipping ? ` · ${shipping}` : ''}`;
  } else if (summary)
    hoverStatus = cell
      ? `${summary.regions.length} Regionen · Kein Hex (${cell.x},${cell.y})`
      : `${summary.regions.length} Regionen`;
  else hoverStatus = 'keine Karte geladen';
  if (shiftHeld) updateHoverPreview();
  // without Shift the suffix is stale anyway — recompose cleanly
  else applyHoverStatus();
};
view.onSelect = (region) => {
  selected = region;
  routeAnchor = null; // applyRouteInput re-derives it from the box's line
  view.clearGhost(); // a pinned failure marker does not follow a new selection
  scheduleSession(); // the selection is part of the session
  renderDetail(region);
  // das Terrain-Panel folgt der Auswahl: Insel- statt Gesamtstatistik
  if (summary) renderLegend(summary);
  // a drawn route follows the selection: re-anchor it to the new region
  // instead of dropping it, so the arrows move with what you select
  applyRouteInput();
};

// Shift+click chains the route into the calculator box — no overlay path:
// the route shows as `ROUTE O NO …` tokens (arrows drawn from the selection)
// and in the hover preview. The selection stays; the chain continues from the
// last token's hex.
view.onShiftCommit = (from, to) => {
  view.clearGhost(); // a pinned failure marker belongs to the previous attempt
  const blocked = blockedBoxMessage(false);
  if (blocked) {
    // a box that is not a route line cannot accept the tokens: the click
    // then does nothing at all — no box write, no marker, no success claim
    flashPromptBox();
    showStatus(blocked, true);
    return;
  }
  clearPreview(); // the sketch became part of the line
  const targetName = to.name ?? '(unbenannt)';
  const start = routeStart() ?? { x: from.x, y: from.y };
  // Shift+click on the line's current end — its target — marks a pause there
  // instead of routing: csmapfx's pause token (`P`, any prefix of PAUSE)
  // appended once; a second click changes nothing. With no route line in the
  // box there is no line end to pause on
  if (start.x === to.x && start.y === to.y) {
    const text = routeInput.value.trim();
    const tokens = text.split(/\s+/);
    const last = (tokens[tokens.length - 1] ?? '').toUpperCase();
    if (!isRouteInput(text)) {
      showStatus(`Keine Route-Zeile — ${targetName} hat noch kein Ziel`, false);
    } else if ('PAUSE'.startsWith(last)) {
      showStatus(`Pause bei ${targetName} steht schon`, true);
    } else {
      routeInput.value = `${text} P`;
      showStatus(`Pause bei ${targetName}`, false);
      scheduleRouteInput();
    }
    return;
  }
  const res = computeRoute(start, { x: to.x, y: to.y }, altHeld);
  if (!res.ok) {
    // the attempt stays visible on the map: the partial path pinned, ending
    // in the red ✕ where the walk stopped
    if (res.partial)
      view.setGhost(res.partial.cells, res.partial.mode, res.partial.end);
    const part = res.partial
      ? ` — Teilpfad ${res.partial.cells.length - 1} Hex markiert`
      : '';
    showStatus(
      altHeld
        ? `Kein Seeweg nach ${targetName}${part}`
        : `Kein Land- oder Seeweg nach ${targetName}${part}`,
      true,
    );
    return;
  }
  routeAnchor = res.path[res.path.length - 1]!;
  const kind = res.mode === 'sea' ? 'Seeweg' : 'Landweg';
  showStatus(
    `${kind}: ${res.path.length - 1} Hex · ${from.name ?? '(unbenannt)'} → ${targetName}`,
    false,
  );
  writeCommittedRouteToBox(res.path);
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
/** The answer stack above the pill: committed `{line, value}` pairs, oldest
 *  first, capped at ANSWER_STACK_MAX — the newest is `ans`, and the stack shows
 *  the last few. Only Enter writes it, so an uncommitted edit never
 *  re-references a value it just changed. */
const ANSWER_STACK_MAX = 3;
let answerStack: { line: string; value: number }[] = [];

function pushAnswer(line: string, value: number): void {
  answerStack.push({ line, value });
  if (answerStack.length > ANSWER_STACK_MAX) answerStack.shift();
}

function lastAnswer(): { line: string; value: number } | undefined {
  return answerStack[answerStack.length - 1];
}

/** The shell-style line history: every committed formula or route line (raw
 *  text, oldest first), capped and deduplicated. ↑/↓ walk it in the
 *  calculator and route modes — a `/` query keeps its keys for the popover. */
const history: string[] = [];
const HISTORY_MAX = 100;
/** -1 = not browsing; otherwise the index into `history` on screen. */
let histCursor = -1;
/** what the box held when browsing started, restored past the newest line */
let historyDraft = '';

function pushHistory(line: string): void {
  if (history[history.length - 1] === line) return; // a re-commit duplicates
  history.push(line);
  if (history.length > HISTORY_MAX) history.shift();
}

function showHistoryLine(): void {
  routeInput.value = history[histCursor] ?? '';
  routeInput.setSelectionRange(
    routeInput.value.length,
    routeInput.value.length,
  );
  // a programmatic value change fires no input event: chip, pill and arrows
  // must follow the browsed line at once, or the previous error's mark lingers
  applyRouteInput();
}

// the answer stack: a click on any line puts that committed line back
ansLineEl.addEventListener('click', (event) => {
  const btn = (event.target as HTMLElement).closest('button[data-ans-index]');
  if (!(btn instanceof HTMLElement)) return;
  const entry = answerStack[Number(btn.dataset['ansIndex'])];
  if (!entry) return;
  routeInput.value = entry.line;
  routeInput.focus();
  histCursor = -1; // editing what the stack put back ends any browsing
  applyRouteInput();
});

/** ↑/↓/Esc while the box is not a search line: the browsing is stateless
 *  around the box itself — typing ends it, Esc restores the draft. */
function historyKeys(event: KeyboardEvent): void {
  if (event.key === 'ArrowUp') {
    if (!history.length) return;
    event.preventDefault();
    if (histCursor === -1) {
      historyDraft = routeInput.value;
      histCursor = history.length - 1;
    } else if (histCursor > 0) histCursor--;
    showHistoryLine();
  } else if (event.key === 'ArrowDown') {
    if (histCursor === -1) return;
    event.preventDefault();
    if (histCursor < history.length - 1) {
      histCursor++;
      showHistoryLine();
    } else {
      histCursor = -1;
      routeInput.value = historyDraft; // past the newest: the draft returns
      applyRouteInput();
    }
  } else if (event.key === 'Escape' && histCursor !== -1) {
    event.preventDefault();
    histCursor = -1;
    routeInput.value = historyDraft;
    applyRouteInput();
  }
}

/** The answer stack above the pill: the last few committed lines and their
 *  values, newest closest to the pill; a click puts a line back. */
function updateAnsLine(): void {
  ansLineEl.textContent = '';
  if (answerStack.length === 0) {
    ansLineEl.hidden = true;
    return;
  }
  for (const [i, entry] of answerStack.entries()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset['ansIndex'] = String(i);
    btn.textContent = `${entry.line} = ${formatValue(entry.value)}`;
    ansLineEl.append(btn);
  }
  ansLineEl.hidden = false;
}

/** The formula's variables: `ans` always; the coordinates and plane only
 *  with a selection — using x/y/plane without one then says so. `region`
 *  carries the selected region's CR tags for `REGION.<Attribut>`; an empty
 *  record is a selection whose region carries none, `undefined` no selection. */
function exprVars(): ExprVars {
  const vars: ExprVars = { ans: lastAnswer()?.value };
  if (selected) {
    vars.x = selected.x;
    vars.y = selected.y;
    vars.plane = selected.plane;
    vars.region = selected.tags ?? {};
  }
  vars.regionAt = regionAtTags();
  return vars;
}

/** `REGION[x,y]` resolves on the plane on screen — a selection never anchors
 *  across planes, so neither do coordinates; `REGION[x,y,z]` names its plane
 *  exactly, as in Vorlage. All planes live in one map, so a plane switch
 *  needs no rebuild. A region without tags stays in the map as an empty
 *  record, so „nicht gefunden“ means the coordinates hold no region, not
 *  that it has no tags. */
let regionAtCache: {
  src: CrSummary;
  byPos: Map<string, Record<string, number>>;
} | null = null;

function regionAtTags():
  | ((
      x: number,
      y: number,
      plane?: number | undefined,
    ) => Record<string, number> | undefined)
  | undefined {
  if (!summary) return undefined;
  if (regionAtCache === null || regionAtCache.src !== summary) {
    const byPos = new Map<string, Record<string, number>>();
    for (const region of summary.regions) {
      byPos.set(`${region.x},${region.y},${region.plane}`, region.tags ?? {});
    }
    regionAtCache = { src: summary, byPos };
  }
  const byPos = regionAtCache.byPos;
  return (x, y, plane) => byPos.get(`${x},${y},${plane ?? view.currentPlane}`);
}

/** Chip and committed answer: trim float noise, no exponent games. */
function formatValue(value: number): string {
  return String(Math.round(value * 1e10) / 1e10);
}

let routeTimer: number | undefined;

function scheduleRouteInput(): void {
  window.clearTimeout(routeTimer);
  routeTimer = window.setTimeout(applyRouteInput, 150);
}

function applyRouteInput(): void {
  window.clearTimeout(routeTimer);
  scheduleSession(); // the typed text is part of the session: it survives a reload with this map
  const text = routeInput.value;
  // the popovers belong to the focused box: a map click re-anchors the
  // selection and reparses the line, but with the box unfocused (its blur
  // timer already closed the list) the reparse must not pop it back open
  const boxFocused = document.activeElement === routeInput;
  if (text.startsWith('/')) {
    // search mode: the line queries names instead of route or equation, so
    // the chip and the highlight layer stand down while the popover runs
    closePromptHelp();
    view.setRoute(null);
    setRouteLab('');
    renderRouteHighlight('', []);
    setPromptMode('search');
    if (!searchPaused && boxFocused) renderPromptSearch();
    return;
  }
  // `$` queries the function/variable cheat sheet — anywhere in the line,
  // since `$` is no formula character; route lines keep a `$` as the unknown
  // token it is (the walk stays drawn there, like a mid-line `/name`)
  const help = isRouteInput(text) ? null : helpToken(text);
  if (help) {
    view.setRoute(null);
    setRouteLab('');
    renderRouteHighlight('', []);
    setPromptMode('expr');
    if (boxFocused) renderPromptHelp();
    return;
  }
  closePromptHelp(); // the line moved off `$`: the cheat sheet goes with it
  // `REGION.` opens the attribute list here too — picking the row from the
  // `$` sheet lands `REGION.` through this reparse, with no input event to
  // open the list, so the reparse has to. The guards are the input
  // listener's: a selection to read, a word that is not yet an attribute,
  // at least one match, the line not dismissed, and the box focused (a map
  // click re-anchors and reparses — the list must not pop over the map)
  if (boxFocused && text !== promptHelpDismissed && regionHelpOpen(text)) {
    view.setRoute(null);
    setRouteLab('');
    renderRouteHighlight('', []);
    setPromptMode('expr');
    renderPromptHelp();
    return;
  }
  // a `/name` token mid-line opens the same popover list — Enter appends
  // the picked hit's leg to the line (like a Shift+click does)
  const nameTok = routeNameToken(text);
  if (!nameTok) closePromptSearch();
  if (!summary || !text.trim()) {
    view.setRoute(null);
    setRouteLab('');
    renderRouteHighlight('', []);
    view.clearGhost(); // an empty line ends the chain — and the marker with it
    routeAnchor = null; // an empty line ends the chain — the next route
    // starts at the selection again
    setPromptMode('none');
    return;
  }

  const route = parseRoute(text, selected ?? { x: 0, y: 0 });
  if (route) {
    setPromptMode('route');
    // every typo in the line gets a pill, not just the one that ended the route
    renderRouteHighlight(text, unknownTokens(text));
    view.clearGhost(); // a route line supersedes the pinned failure marker
    // routes need a start region — on this plane, not a stale one from a
    // plane switch (its coordinates would land elsewhere on this grid)
    if (!selected || selected.plane !== view.currentPlane) {
      view.setRoute(null);
      setRouteLab('Hex wählen');
      return;
    }
    view.setRoute(route);
    // the line is the chain: the next Shift+click continues where it ends —
    // after a reload that is the ROUTE text's goal, not the selection
    routeAnchor = route.end;
    // an unknown token ends the route (csmapfx) — portolan says so, in red
    // a `/`-token is the name search, not an error: no pill, no red chip —
    // the popover explains it while the line waits for the pick
    const bad =
      route.stoppedAt && !route.stoppedAt.token.startsWith('/')
        ? route.stoppedAt
        : undefined;
    routeChip = {
      kind: 'route',
      steps: route.steps.length,
      unknown: bad?.token,
    };
    renderRouteLab();
    // the name token being typed gets the popover list like a leading `/`
    if (nameTok && !searchPaused && boxFocused) renderPromptSearch();
    return;
  }

  view.setRoute(null);
  setPromptMode('expr');
  const expr = evaluateExpression(text, exprVars());
  // the calculator pills the word it choked on just like route typos do;
  // semantic errors (division by zero) have no token to mark
  const bad = failedTokenRange(text, expr);
  renderHighlight(text, bad ? [bad] : []);
  if (expr.ok) {
    setRouteLab(formatValue(expr.value));
  } else {
    setRouteLab(expr.error); // neither route nor equation: say why, quietly
  }
}

/** What the chip itself carries, without the preview delta: a route's step
 *  count plus an optional unknown-token suffix, plain text (equation value,
 *  error, „Hex wählen“), or nothing (empty/search line). */
type RouteChip =
  | { kind: 'route'; steps: number; unknown?: string | undefined }
  | { kind: 'text'; text: string }
  | { kind: 'none' };

let routeChip: RouteChip = { kind: 'none' };

/** Hex distance of the active preview — hover sketch or popover hit. Null:
 *  none. The chip appends it as „+N Regionen“ in the accent colour, so the
 *  distance to the preview's goal sits right where the line is typed. */
let previewHexes: number | null = null;

function setRouteLab(text: string): void {
  routeChip = text ? { kind: 'text', text } : { kind: 'none' };
  renderRouteLab();
}

/** The chip: its own content, plus the preview delta „+N“ while a preview is
 *  active. A route line reads „3 +2 Regionen“ (the delta in the accent
 *  colour); a „ROUTE“ without steps or a search line shows the delta alone;
 *  an equation keeps its value — the delta belongs to the route/search world.
 *  An unknown route token still tints the whole chip route-red. */
function renderRouteLab(): void {
  routeLab.textContent = '';
  routeLab.classList.remove('warn');
  const n = previewHexes;
  const showDelta = n !== null && n > 0;
  if (routeChip.kind === 'route') {
    if (routeChip.steps > 0) {
      routeLab.append(`${routeChip.steps} `);
      // the noun agrees with the number right before it: the delta when one
      // is shown („3 +2 Regionen“), the step count otherwise („3 Regionen“)
      if (showDelta && n !== null)
        routeLab.append(deltaSpan(n), ` ${n === 1 ? 'Region' : 'Regionen'}`);
      else routeLab.append(routeChip.steps === 1 ? 'Region' : 'Regionen');
    } else if (showDelta && n !== null) {
      routeLab.append(deltaSpan(n), ` ${n === 1 ? 'Region' : 'Regionen'}`);
    } else {
      routeLab.textContent = 'keine Schritte';
    }
    if (routeChip.unknown) {
      routeLab.append(` · „${routeChip.unknown}" unbekannt`);
      routeLab.classList.add('warn');
    }
    return;
  }
  if (routeChip.kind === 'text') {
    routeLab.textContent = routeChip.text;
    return;
  }
  if (showDelta && n !== null)
    routeLab.append(deltaSpan(n), ` ${n === 1 ? 'Region' : 'Regionen'}`);
}

function deltaSpan(n: number): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = 'text-accent';
  el.textContent = `+${n}`;
  return el;
}

/** The leading mode glyph: a map pin while the line walks a route, a
 *  magnifier while it queries names, a calculator while it computes. Hidden
 *  on an empty line — there is no mode to point at yet. Same span+hidden
 *  pattern as the sidebar toggle, so createIcons' SVGs just sit inside. */
function setPromptMode(mode: 'none' | 'route' | 'search' | 'expr'): void {
  // only the glyph toggles — the container keeps its slot even with none
  // showing, so the line's text never shifts when the icon appears
  for (const el of promptMode.children) {
    (el as HTMLElement).hidden = el.getAttribute('data-mode') !== mode;
  }
}

/** Mirror the input's text into the highlight layer behind it, wrapping the
 *  unknown route token in a red pill. The layer is transparent text, so
 *  the input's own glyphs stay the visible ones; only scroll position and
 *  the token's character range have to line up. */
function renderRouteHighlight(
  text: string,
  bad: readonly { index: number }[],
): void {
  // parseRoute numbers tokens over the trimmed split — the same order and
  // spans as every `\S+` run in the raw text
  const spans: { start: number; len: number }[] = [];
  for (const m of text.matchAll(/\S+/g))
    spans.push({ start: m.index, len: m[0].length });
  const ranges = bad
    .map(({ index }) => spans[index])
    .filter((s): s is { start: number; len: number } => s !== undefined);
  renderHighlight(text, ranges);
}

/** Mirror the input's text into the highlight layer behind it, wrapping the
 *  marked character ranges in a route-red pill. The layer is transparent
 *  text, so the input's own glyphs stay the visible ones; only scroll
 *  position and the ranges have to line up. */
function renderHighlight(
  text: string,
  bad: readonly { start: number; len: number }[],
): void {
  routeHl.textContent = '';
  if (bad.length === 0) return;
  let last = 0;
  for (const { start, len } of bad) {
    if (start < last) continue;
    routeHl.append(document.createTextNode(text.slice(last, start)));
    const pill = document.createElement('span');
    pill.className = 'bad';
    pill.textContent = text.slice(start, start + len);
    routeHl.append(pill);
    last = start + len;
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
  closePromptHelp();
  setRouteLab('');
  renderRouteHighlight('', []);
  view.setRoute(null);
}

routeInput.addEventListener('input', () => {
  // typing ends the browsing: the edited line becomes the new draft base
  histCursor = -1;
  searchPaused = false; // … and resumes the search list
  // the search mode answers at once (the index scan is a fraction of a
  // millisecond); route and equation stay debounced
  if (routeInput.value.startsWith('/')) {
    scheduleSession();
    // a former equation's error must not linger over the search ("dagus"
    // shows its parse error, "/dagus" opens the popover — the label steps aside)
    closePromptHelp();
    setRouteLab('');
    renderRouteHighlight('', []);
    setPromptMode('search'); // this branch returns before the debounced applyRouteInput
    renderPromptSearch();
    return;
  }
  // `$` opens the formula cheat sheet at once, like the search does — the
  // name list is a scan, not a parse, so it needs no debounce either
  if (!isRouteInput(routeInput.value) && helpToken(routeInput.value)) {
    scheduleSession();
    setRouteLab('');
    renderRouteHighlight('', []);
    setPromptMode('expr');
    renderPromptHelp();
    return;
  }
  // `REGION.` opens the attribute list at once too — and only while the word
  // behind the dot is not yet an attribute: a finished `REGION.Bauern` is a
  // formula, its Enter is the commit, and the list must not stand in its way
  if (
    regionHelpOpen(routeInput.value) &&
    routeInput.value !== promptHelpDismissed
  ) {
    scheduleSession();
    closePromptSearch(); // the attribute list takes the popover slot
    setRouteLab('');
    renderRouteHighlight('', []);
    setPromptMode('expr');
    renderPromptHelp();
    return;
  }
  closePromptHelp(); // typing moved the line off `$` or `REGION.`
  // a `/name` token mid-line opens the list at once too — the index scan is
  // a fraction of a millisecond, and a debounced open would let Enter pick
  // from a stale list (the line itself still draws debounced)
  if (routeNameToken(routeInput.value)) renderPromptSearch();
  scheduleRouteInput();
});
promptBox.addEventListener('submit', (event) => {
  event.preventDefault();
  window.clearTimeout(routeTimer); // the pending tick must not land after the commit
  const text = routeInput.value;
  // search lines keep their Enter (jump); the calculator's and the route
  // line's Enter are commits: the answer becomes `ans` and the line
  // clears, so the next formula starts clean
  if (!text.trim()) {
    // Enter on the empty line clears the saved answer: the thread goes with
    // it, and an empty line is no mistake — nothing flashes
    answerStack.length = 0;
    updateAnsLine();
    applyRouteInput(); // chip, highlight and chain reset with the empty line
    scheduleSession(); // … and the cleared answer is what a reload restores
    return;
  }
  if (text.startsWith('/')) {
    applyRouteInput();
    return;
  }
  if (!isRouteInput(text) && helpToken(text)) {
    // `$` is the help token, not a formula: Enter (re)opens the list — with
    // the popover open the keydown handler took this Enter already
    renderPromptHelp();
    return;
  }
  if (regionHelpOpen(text) && text !== promptHelpDismissed) {
    // the `REGION.` list works like the `$` sheet: Enter (re)opens it — and
    // after an Esc it stays dismissed, so Enter commits the line instead
    renderPromptHelp();
    return;
  }
  if (isRouteInput(text)) {
    const route = parseRoute(text, selected ?? { x: 0, y: 0 });
    // a `/`-token is the search, not an error: Enter neither commits nor flashes
    if (route?.stoppedAt?.token.startsWith('/')) return;
    if (route?.stoppedAt) {
      // an unknown token ends the route: Enter refuses to commit a line it
      // cannot read to the end — nothing clears, the flash says why
      flashPromptBox();
      return;
    }
    if (route) {
      // a route's answer is its length: `route o o` commits ans = 2
      pushAnswer(text, route.steps.length);
      routeInput.value = '';
      applyRouteInput(); // the empty line takes the arrows and the chain with it
      // the chip empties with the line — the answer stack carries the answer
      scheduleSession();
      pushHistory(text);
      histCursor = -1;
      updateAnsLine();
      return;
    }
  }
  const expr = evaluateExpression(text, exprVars());
  if (!expr.ok) {
    flashPromptBox(); // the chip says why, the flash says where
    applyRouteInput(); // a typo stays in the box until it is fixed
    return;
  }
  pushAnswer(text, expr.value);
  routeInput.value = '';
  applyRouteInput(); // the empty line resets chip, highlight and chain
  // the chip empties with the line — the answer stack carries the answer
  scheduleSession(); // … and the empty box is what a reload restores
  pushHistory(text);
  histCursor = -1;
  updateAnsLine();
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
 * Paint an element as a terrain swatch in the current map style: the terrain
 * colour, with the csmapfx tile on top in „Klassisch" once the sprites are
 * loaded — shared by the legend rows and the search results.
 */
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
  onJump?: (place: Place) => void,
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
    // no `Region` type prefix — the terrain swatch and the row colour carry
    // the type; the kind is just the island and the coordinates
    const parts: string[] = [];
    if (r.plane !== 0) parts.push(`Ebene ${r.plane}`);
    if (island) parts.push(island);
    parts.push(`(${r.x},${r.y})`);
    kind.textContent = parts.join(' · ');
  } else {
    // no `Insel` type prefix — the glyph and the bold row carry it
    kind.textContent = `${place.cells} Hex`;
  }
  // typo-tolerant hits are marked, so a fuzzy match never looks like a real name
  if (hit.distance !== undefined) kind.textContent = `≈ ${kind.textContent}`;
  // the route distance is **not** computed here — thirty per-row A* searches
  // blocked the thread. updateActiveRowDistance appends it to the active row
  // only; the base text (with the ≈ mark) is kept there for that.
  kind.dataset['kindBase'] = kind.textContent;
  li.append(ic, name, kind);
  // a row click is a pick, not a click-away: keep the input focused (the <li>
  // is not focusable, so a plain click would blur it) — otherwise the blur
  // handler closes the popover 150 ms later even when the pick failed. A
  // successful pick closes via insertHitLeg itself; a „Kein Weg“ pick must
  // leave the list open, exactly like Enter does.
  li.addEventListener('mousedown', (event) => event.preventDefault());
  // a plain click appends the hit's leg to the line; Shift+click jumps to the
  // region — the mouse counterpart of Shift+Enter. Jumping works with or
  // without a selection; appending flashes when no selection anchors the leg.
  li.addEventListener('click', (event) => {
    if (event.shiftKey && onJump) onJump(place);
    else onPick(place);
  });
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
 * pill. A `/name` token **inside** a route line (`ROUTE O /Festland`) opens
 * the same list for the token being typed. ↑/↓ selects, **Enter appends the
 * hit's route leg to the line** (`insertHitLeg`, the way a Shift+click
 * does; with no selection the hit is jumped to instead), **Shift+Enter
 * jumps to the region** (`jumpToHit`), Esc clears the query — or, mid-line,
 * drops just the token; losing the `/`, a blur or a `Schließen` closes the
 * box. `/` collides with nothing: routes start with `NACH`/`ROUTE`, and a
 * `/` inside an equation (`12/2`) is no trigger.
 */
let promptSearchHits: SearchHit[] = [];
let promptSearchActive = -1;
/** the box text the open list was rendered for — Enter refuses a stale list */
let promptSearchFor = '';
/** a jump keeps the line but pauses the list: the new selection re-parses
 *  the line, and the popover must not pop back up over the map the user
 *  just jumped to — the next keystroke (or ⌘/) resumes it */
let searchPaused = false;

function closePromptSearch(): void {
  promptSearchWrap.hidden = true;
  promptSearchHits = [];
  promptSearchActive = -1;
  clearSearchPreview();
}

/** The route distance the active search row shows: from the chain's current start (the
 *  line's end, or the selection — the same anchor the preview uses) to the
 *  hit's goal. A whole route reads „N Hex“ (exact). A **partial path** (no way
 *  through, or the A* budget spent) is not silent — the row shows the true
 *  distance's lower bound as „≥N Hex“, the `≥` marking that the goal lies at N
 *  or beyond (the search proved it reached N-1). Null only when there is no
 *  anchor or the goal sits on another plane. */
async function rowRouteHex(hit: SearchHit): Promise<string | null> {
  const anchor = routeStart();
  if (!anchor) return null;
  const resolved = resolvePlaceGoal(hit.place);
  if (!resolved.ok) return null;
  if (resolved.goal.x === anchor.x && resolved.goal.y === anchor.y)
    return '0 Hex';
  const res = await computeRouteAsync(
    anchor,
    resolved.goal,
    false,
    ROW_EXPAND_BUDGET,
  );
  if (res.ok) return `${res.path.length - 1} Hex`;
  // Teilpfad / Budget erschöpft: „≥N Hex“, N = reach+1 — lower bound on the true distance.
  if (res.partial) return `≥${res.partial.cells.length} Hex`;
  return null;
}

function renderPromptSearch(): void {
  const text = routeInput.value;
  promptSearchFor = text;
  const query = text.startsWith('/')
    ? text.slice(1)
    : (routeNameToken(text)?.slice(1) ?? '');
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
      hitRow(hit, i === promptSearchActive, query, insertHitLeg, jumpToHit),
    );
  appendSearchTail(promptSearch, hits.length, total);
  // only the active row pays for a distance: thirty per-row A* searches used
  // to block the thread on every render — ↑/↓ moves the single computation
  updateActiveRowDistance();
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
 * The distance is computed for the **active row only** — thirty per-row A*
 * searches per render used to block the thread. The base kind text lives in
 * `dataset.kindBase`, so the distance is appended to (or stripped from) the
 * active row without rebuilding the list; ↑/↓ and a fresh render move it.
 */
let rowToken = 0;

async function updateActiveRowDistance(): Promise<void> {
  for (const el of promptSearch.querySelectorAll<HTMLElement>('.kind'))
    el.textContent = el.dataset['kindBase'] ?? '';
  const hit = promptSearchHits[promptSearchActive];
  const kind =
    promptSearch.children[promptSearchActive]?.querySelector<HTMLElement>(
      '.kind',
    );
  if (!hit || !kind) return;
  const base = kind.dataset['kindBase'] ?? '';
  const token = ++rowToken;
  const dist = await rowRouteHex(hit);
  if (token !== rowToken) return; // stale: a newer ↑/↓ or render won
  kind.textContent = base;
  if (dist) {
    // the route distance is set apart in route red, not crammed into the
    // muted kind string — the eye finds it at a glance. The route glyph in
    // front of it is pure CSS (.dist::before), so no DOM/icon churn per row.
    kind.append(document.createTextNode(' · '));
    const d = document.createElement('span');
    d.className = 'dist';
    d.textContent = dist;
    kind.append(d);
  }
}

/**
 * Live preview inside the `/` popover: while the box is open and a region on
 * this plane is selected, the active hit draws its route like the hover
 * preview does — ↑/↓ redraws it, Alt redraws it in sea mode. While the
 * popover is open the search owns the preview; the map hover stands down.
 */
let searchPreviewOn = false;

function clearSearchPreview(): void {
  if (!searchPreviewOn) return;
  searchPreviewOn = false;
  view.setPreview(null);
  // the popover's preview is over — the chip loses its delta (a hover preview
  // may set a new one on the next pointer move)
  previewHexes = null;
  renderRouteLab();
}

let searchToken = 0;

async function updateSearchPreview(): Promise<void> {
  const place = promptSearchWrap.hidden
    ? undefined
    : promptSearchHits[promptSearchActive]?.place;
  const resolved =
    place && selected && selected.plane === view.currentPlane
      ? resolvePlaceGoal(place)
      : null;
  const token = ++searchToken;
  const res =
    resolved?.ok && selected
      ? await computeRouteAsync(
          routeStart() ?? { x: selected.x, y: selected.y },
          resolved.goal,
          altHeld,
          PREVIEW_MAX_EXPAND,
        )
      : null;
  if (token !== searchToken) return; // stale: a newer ↑/↓ or key won
  if (res?.ok) {
    pinnedStatus = null; // a fresh sketch supersedes the pinned message
    view.setPreview(res.path, res.mode);
    searchPreviewOn = true;
    previewHexes = res.path.length - 1; // the chip's „+N Regionen“ delta
    renderRouteLab();
  } else if (res?.partial) {
    // no way through — show how far the closest mode got (red ✕ at the end)
    pinnedStatus = null; // a fresh sketch supersedes the pinned message
    view.setPreview(res.partial.cells, res.partial.mode, res.partial.end);
    searchPreviewOn = true;
    // the chip must not claim a „+N“ for an unreachable goal
    previewHexes = null;
    renderRouteLab();
  } else {
    view.setPreview(null);
    searchPreviewOn = false;
    previewHexes = null;
    renderRouteLab();
  }
}

routeInput.addEventListener('keydown', (event) => {
  if (!promptHelpWrap.hidden) {
    helpKeys(event); // the `$` cheat sheet keeps the arrows and Enter for itself
    return;
  }
  if (promptSearchWrap.hidden) {
    historyKeys(event); // calculator/route mode: ↑/↓ walk the committed lines
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!promptSearchHits.length) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    promptSearchActive =
      (promptSearchActive + step + promptSearchHits.length) %
      promptSearchHits.length;
    markPromptSearchActive();
    updateActiveRowDistance();
    updateSearchPreview();
  } else if (event.key === 'Enter') {
    event.preventDefault(); // pick the hit — the form must not submit
    // a list rendered for an older line must not feed the pick: refresh and
    // let the next Enter do the work
    if (routeInput.value !== promptSearchFor) {
      renderPromptSearch();
      return;
    }
    const place = promptSearchHits[promptSearchActive]?.place;
    if (event.shiftKey) {
      // Shift+Enter is the explicit jump to a region — with or without a
      // selection
      if (place) jumpToHit(place);
    } else if (place) {
      // a plain Enter appends the hit's leg to the line — the box is the
      // answer; insertHitLeg flashes when no selection anchors the leg
      insertHitLeg(place);
    } else if (!selected || selected.plane !== view.currentPlane) {
      // no hit to pick and no selection to anchor on: the box flashes so
      // the dead Enter is not silent — jumping is Shift+Enter's job now
      flashPromptBox();
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    const text = routeInput.value;
    if (text.trimStart().startsWith('/')) {
      routeInput.value = '';
    } else {
      // mid-line: drop the name token being typed, keep the route line
      const tokens = text.trim().split(/\s+/);
      for (let i = tokens.length - 1; i >= 1; i--)
        if (tokens[i]!.startsWith('/') && tokens[i]!.length > 1) {
          tokens.splice(i, 1);
          break;
        }
      routeInput.value = tokens.join(' ');
    }
    renderPromptSearch(); // closes the box (the token is gone)
    scheduleRouteInput(); // reparse the line without it
    scheduleSession();
  }
});

// clicking into the map blurs the input: close the popovers shortly after —
// but late enough that a row click still lands.
routeInput.addEventListener('blur', () => {
  window.setTimeout(() => {
    if (document.activeElement !== routeInput) {
      closePromptSearch();
      closePromptHelp();
    }
  }, 150);
});

/**
 * The `$` cheat sheet: a `$` anywhere in a non-route line turns the box into
 * a query over the formula's own vocabulary — every function (signature +
 * hint), the constants `pi` and `e`, and the variables `ans`/`x`/`y`/`plane`
 * **with a gloss and their current values** — so discoverability is the list
 * itself. The token is the **last** `$` in the line (the one being typed):
 * `1+$sq` queries `sq` and Enter replaces just that token, so `sqrt(` lands
 * mid-formula (`1+sqrt(`) and the rest of the line stays. The rows share the
 * search popover's `.hits` look; ↑/↓ selects, **Enter replaces the `$` token
 * with the pick** (a function as `name(`, the caret inside the parens; a
 * constant or variable as its name), Esc drops the token and keeps whatever
 * follows it. The calculator glyph in the mode slot opens the same list over
 * the untouched line (browse mode): there Enter inserts at the cursor
 * instead, and any typing closes it again. `$` collides with nothing — it is
 * no grammar character; a route line keeps its `$` as the unknown token it
 * is (the walk stays drawn there).
 */
type HelpRow = { label: string; detail: string; insert: string };

/**
 * The `$` token the sheet is open for: the **last** `$` in the line plus the
 * word behind it — leading spaces skipped, so `$ ans` queries `ans` like
 * `/ ritus` does. `end` is where the word ends (the replace range for the
 * pick, Esc's cut). `null` when the line holds no `$` — the glyph's browse
 * mode. Route lines never get here (the caller checks `isRouteInput` first).
 */
function helpToken(
  text: string,
): { start: number; end: number; query: string } | null {
  const start = text.lastIndexOf('$');
  if (start < 0) return null;
  const m = /^[ \t]*(\S*)/.exec(text.slice(start + 1)) ?? [];
  return {
    start,
    end: start + 1 + (m[0]?.length ?? 0),
    query: m[1] ?? '',
  };
}

/**
 * The `REGION.` token the autocomplete completes: the **last** `region.` in
 * the line (any case — the bracket form `REGION[x,y]` does not contain it,
 * so it never triggers) plus the attribute word behind it. `start` is where
 * the word begins — the pick replaces the word, the `region.` prefix stays —
 * `end` where it ends. `null` when the line holds no `REGION.`.
 */
function regionToken(
  text: string,
): { start: number; end: number; query: string } | null {
  const at = text.toLowerCase().lastIndexOf('region.');
  if (at < 0) return null;
  const prev = text[at - 1] ?? '';
  if (/[a-zäöüß0-9]/i.test(prev)) return null; // the tail of a longer word
  const start = at + 'region.'.length;
  const m = /^[a-zäöüß]*/i.exec(text.slice(start)) ?? [];
  const query = m[0] ?? '';
  return { start, end: start + query.length, query };
}

/**
 * Should the box open the `REGION.` attribute list for this line? A
 * selection to read the tags from, a `REGION.` token whose word is **not yet
 * an attribute**, and at least one tag under the filter — a finished
 * `REGION.Bauern` is a formula and keeps its Enter as the commit, and a word
 * with no match (`REGION.Käse`) leaves the line to its error chip.
 */
function regionHelpOpen(text: string): boolean {
  if (selected === null || isRouteInput(text)) return false;
  const region = regionToken(text);
  if (region === null) return false;
  const tags = exprVars().region;
  if (regionHasAttr(tags, region.query)) return false;
  return regionAttrMatches(tags, region.query).length > 0;
}

let promptHelpRows: HelpRow[] = [];
let promptHelpActive = -1;
/** the box text the open list was rendered for — Enter refuses a stale list */
let promptHelpFor = '';
/** which list is open: the `$` sheet, or the selection's `REGION.` tags */
let promptHelpMode: 'sheet' | 'region' = 'sheet';
/** the box text Esc dismissed — it stays dismissed until the line changes */
let promptHelpDismissed = '';

function closePromptHelp(): void {
  promptHelpWrap.hidden = true;
  promptHelpRows = [];
  promptHelpActive = -1;
  promptHelpMode = 'sheet';
}

/** The rows for a `$` query: variables first — they are the ones worth
 *  seeing *with* their value — then the catalog from `expr.ts`, the same
 *  table the parser's function list derives from. The filter runs over the
 *  signature (variables over their name alone) and over the hint from three
 *  characters on, so „wurzel“ finds sqrt while a lone „e“ matches only
 *  names. */
function helpRowsFor(query: string): HelpRow[] {
  const vars = exprVars();
  const rows: HelpRow[] = [];
  const push = (
    label: string,
    detail: string,
    insert: string,
    matchDetail = true,
  ): void => {
    if (query) {
      const hit =
        label.toLowerCase().includes(query) ||
        (matchDetail &&
          query.length >= 3 &&
          detail.toLowerCase().includes(query));
      if (!hit) return;
    }
    rows.push({ label, detail, insert });
  };
  // the variables lead with a short gloss, then their live value — the list
  // teaches what they are, not just that they exist
  const varGloss: Record<string, string> = {
    ans: 'letzte Antwort',
    x: 'X der Auswahl',
    y: 'Y der Auswahl',
    plane: 'Ebene der Auswahl',
  };
  for (const name of EXPR_VARIABLES) {
    const v = vars[name as ScalarVar];
    push(
      name,
      v === undefined
        ? `${varGloss[name] ?? name} — ${name === 'ans' ? 'nicht gesetzt' : 'ohne Auswahl'}`
        : `${varGloss[name] ?? name} = ${formatValue(v)}`,
      name,
      false,
    );
  }
  // REGION sits with the variables, not in the catalog: it is no value but a
  // path into the CR, and the pick lands as `REGION.` for the attribute to
  // follow — the one construct worth showing before it is typed
  push(
    'REGION.<Attribut>',
    selected
      ? 'CR-Werte der Auswahl — z. B. REGION.Bauern'
      : 'CR-Werte der Auswahl — ohne Auswahl; auch REGION[x,y].<Attribut>',
    'REGION.',
    false,
  );
  for (const entry of EXPR_HELP)
    push(
      entry.sig,
      entry.hint,
      entry.kind === 'function' ? `${entry.name}(` : entry.name,
    );
  return rows;
}

/** The rows for a `REGION.` query: the selection's tags with their values —
 *  the list answers „was hat diese Region?“ while the word is typed. The
 *  names fold like the lookups, so „bäume“ finds `Bäume` too. */
function regionHelpRows(query: string): HelpRow[] {
  return regionAttrMatches(exprVars().region, query).map((tag) => ({
    label: tag.name,
    detail: `= ${formatValue(tag.value)}`,
    insert: tag.name,
  }));
}

function renderPromptHelp(): void {
  const text = routeInput.value;
  promptHelpFor = text;
  promptHelpDismissed = '';
  // the `$` sheet leads; a `REGION.` word lists the selection's tags instead
  const help = helpToken(text);
  const region =
    help === null && regionHelpOpen(text) ? regionToken(text) : null;
  promptHelpMode = region === null ? 'sheet' : 'region';
  const query = (region?.query ?? help?.query ?? '').trim().toLowerCase();
  promptHelpWrap.hidden = false;
  promptHelp.innerHTML = '';
  const rows =
    promptHelpMode === 'region' ? regionHelpRows(query) : helpRowsFor(query);
  promptHelpRows = rows;
  promptHelpActive = rows.length ? 0 : -1;
  for (const [i, row] of rows.entries())
    promptHelp.append(helpRow(row, i === promptHelpActive));
  // the region list only opens with at least one match (regionHelpOpen), so
  // an empty list here is always the `$` sheet's "keine Treffer"
  if (!rows.length) appendSearchTail(promptHelp, 0, 0);
}

/** One cheat-sheet row: the signature (mono, via `#prompthelp .name`) and
 *  the hint or live value as the muted kind label. */
function helpRow(row: HelpRow, active: boolean): HTMLLIElement {
  const li = document.createElement('li');
  if (active) li.classList.add('active');
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = row.label;
  const kind = document.createElement('span');
  kind.className = 'kind';
  kind.textContent = row.detail;
  li.append(name, kind);
  li.addEventListener('click', () => {
    promptHelpActive = promptHelpRows.indexOf(row);
    insertHelpEntry();
  });
  return li;
}

function markPromptHelpActive(): void {
  const rows = promptHelp.children;
  for (let i = 0; i < rows.length; i++)
    rows[i]?.classList.toggle('active', i === promptHelpActive);
  rows[promptHelpActive]?.scrollIntoView({ block: 'nearest' });
}

/** Enter/click on a row: the `$` token is the query, so the pick replaces
 *  it (a function arrives as `name(`, the caret inside the parens); in
 *  browse mode the pick inserts at the cursor and the line stays. */
function insertHelpEntry(): void {
  const row = promptHelpRows[promptHelpActive];
  if (!row) return;
  const text = routeInput.value;
  // the region list replaces the word behind `REGION.` (the prefix stays);
  // the sheet replaces its whole `$` token; browse mode inserts at the caret
  const help = promptHelpMode === 'sheet' ? helpToken(text) : null;
  const region = promptHelpMode === 'region' ? regionToken(text) : null;
  let caret: number;
  if (help) {
    // the `$token` is the query — the pick replaces it in place, mid-formula
    // or at the line's start, and the rest of the line stays behind
    const rest = text.slice(help.end).replace(/^[ \t]+/, '');
    routeInput.value =
      text.slice(0, help.start) + row.insert + (rest ? ` ${rest}` : '');
    caret = help.start + row.insert.length;
  } else if (region) {
    routeInput.value =
      text.slice(0, region.start) + row.insert + text.slice(region.end);
    caret = region.start + row.insert.length;
  } else {
    const at = routeInput.selectionStart ?? text.length;
    routeInput.value =
      text.slice(0, at) +
      row.insert +
      text.slice(routeInput.selectionEnd ?? at);
    caret = at + row.insert.length;
  }
  closePromptHelp();
  // focus and caret before the reparse: a row click blurred the box, and
  // applyRouteInput's popovers belong to the *focused* box — focused now,
  // the `REGION.` list can open on the text this pick just landed
  routeInput.focus();
  routeInput.setSelectionRange(caret, caret);
  applyRouteInput();
  scheduleSession();
}

function helpKeys(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!promptHelpRows.length) return;
    const step = event.key === 'ArrowDown' ? 1 : -1;
    promptHelpActive =
      (promptHelpActive + step + promptHelpRows.length) % promptHelpRows.length;
    markPromptHelpActive();
  } else if (event.key === 'Enter') {
    event.preventDefault(); // pick — the form must not submit
    // a list rendered for an older line must not feed the pick
    if (routeInput.value !== promptHelpFor) {
      renderPromptHelp();
      return;
    }
    if (promptHelpRows.length) insertHelpEntry();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    if (promptHelpMode === 'region') {
      // dismiss the list for the line as it stands — the `REGION.` word
      // stays, and Enter still commits whatever the line says
      promptHelpDismissed = routeInput.value;
    } else {
      // drop the `$` token, keep the line around it — it survives
      const text = routeInput.value;
      const help = helpToken(text);
      if (help) {
        const after = /[ \t]/.test(text[help.end] ?? '')
          ? help.end + 1
          : help.end;
        routeInput.value = text.slice(0, help.start) + text.slice(after);
      }
    }
    closePromptHelp();
    applyRouteInput();
    scheduleSession();
  }
}

// The calculator glyph is the cheat sheet's door: it opens the list over the
// untouched line (browse mode — the token `$` stays the typed trigger). The
// glyph only shows in formula mode, where the click cannot collide with the
// line's own parsing.
promptMode
  .querySelector<HTMLElement>('[data-mode="expr"]')
  ?.addEventListener('click', () => {
    routeInput.focus();
    renderPromptHelp();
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
 * The route search on the main thread — the **box-write** path (Shift+click
 * chains a route, a popover pick appends a leg). It is a one-shot, not a
 * per-pointermove preview, so the brief block is fine; the mode choice and A*
 * live in `route/compute.ts` (`computeRouteCore`). `maxExpand` caps the search
 * (the interactive previews cap it low — see `computeRouteAsync`).
 */
function computeRoute(
  from: HexPos,
  goal: HexPos,
  forceSea: boolean,
  maxExpand?: number,
): RouteOutcome {
  return computeRouteCore(from, goal, forceSea, maxExpand, (x, y) =>
    view.terrainAt(x, y),
  );
}

/**
 * The route search **on the route worker** — off the GUI thread, so a
 * pointermove or keystroke never blocks it. The terrain of the plane on screen
 * is posted to the worker on map load / plane switch (`postTerrain`); each
 * request carries an id and resolves with its outcome. The interactive previews
 * wrap this with a latest-wins token so a stale pointermove does not overwrite
 * a newer preview.
 */
let routeWorker: Worker | null = null;
let routeReqId = 0;
const routePending = new Map<number, (outcome: RouteOutcome) => void>();

function getRouteWorker(): Worker {
  if (!routeWorker) {
    routeWorker = new Worker(
      new URL('./worker/route-worker.ts', import.meta.url),
      { type: 'module' },
    );
    routeWorker.addEventListener(
      'message',
      (event: MessageEvent<{ id: number; outcome: RouteOutcome }>) => {
        const { id, outcome } = event.data;
        const resolve = routePending.get(id);
        if (resolve) {
          routePending.delete(id);
          resolve(outcome);
        }
      },
    );
  }
  return routeWorker;
}

/** Post the terrain of the plane on screen to the route worker. */
function postTerrain(): void {
  if (!summary) return;
  const terrain = new Map<string, Terrain>();
  const plane = view.currentPlane;
  for (const r of summary.regions)
    if (r.plane === plane) terrain.set(`${r.x},${r.y}`, r.terrain);
  getRouteWorker().postMessage({ type: 'terrain', terrain });
}

function computeRouteAsync(
  from: HexPos,
  goal: HexPos,
  forceSea: boolean,
  maxExpand?: number,
): Promise<RouteOutcome> {
  const id = ++routeReqId;
  return new Promise<RouteOutcome>((resolve) => {
    routePending.set(id, resolve);
    getRouteWorker().postMessage({
      type: 'route',
      id,
      from,
      goal,
      forceSea,
      maxExpand,
    });
  });
}

/**
 * Status-line text when the calculator box cannot accept route tokens — an
 * equation or plain text: nothing committed may overtype it, so a Shift+click
 * against such a box does nothing and says so here. `allowSearch` keeps the
 * `/` line unblocked for Shift+Enter commits, which leave the query untouched;
 * a click has no such exemption, since appending tokens to a query would
 * overtype it.
 */
function blockedBoxMessage(allowSearch: boolean): string | null {
  const box = routeInput.value.trim();
  if (!box || isRouteInput(box)) return null;
  if (allowSearch && box.startsWith('/')) return null;
  const cut = box.length > 24 ? `${box.slice(0, 24)}…` : box;
  return `Box blockiert durch „${cut}" — Route nicht angehängt`;
}

/**
 * A committed path becomes calculator text: an empty box gets `ROUTE O NO …`,
 * a box that already holds a route gets the tokens appended. An equation or
 * a `/` search stays untouched — nothing committed may overtype what is being
 * typed. The line reparses at once, so chip and calculator arrows follow.
 * The Shift+click append uses it.
 */
function writeCommittedRouteToBox(path: HexPos[]): void {
  const tokens = pathToTokens(path);
  if (!tokens) return;
  // a trailing space: the next direction token can be typed straight on
  const text = routeInput.value;
  if (!text.trim()) routeInput.value = `ROUTE ${tokens} `;
  else if (isRouteInput(text))
    routeInput.value = `${text.replace(/\s+$/, '')} ${tokens} `;
  else return;
  scheduleRouteInput();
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

/**
 * The `/name` token a route line is waiting on: the **last** token that
 * starts with `/` — the one being typed. `null` when the line holds none (or
 * is not a route at all); a line that *starts* with `/` is the popover's own
 * query and never reaches here.
 */
function routeNameToken(text: string): string | null {
  if (!isRouteInput(text)) return null;
  const tokens = text.trim().split(/\s+/);
  for (let i = tokens.length - 1; i >= 1; i--)
    if (tokens[i]!.startsWith('/')) return tokens[i]!;
  return null;
}

/**
 * Rewrites a route line whose `/name` tokens resolve: each name becomes the
 * direction tokens of its A* leg (the walk mirrored from `parseRoute` —
 * PAUSE does not move, an embedded NACH/ROUTE restarts at the selection),
 * the rest of the line passes through. The token the popover shows
 * (`targetToken`) resolves to `forcedPlace` — the hit the user picked —
 * while any other name token takes the best search hit. A plain unknown
 * token keeps the remainder as typed (`parseRoute` still stops and pills
 * it); a name that does not resolve reports why.
 */
function expandNamedRoute(
  text: string,
  targetToken: string | null,
  forcedPlace: Place | null,
): { expanded: true; text: string } | { expanded: false; fail: string } {
  const start = selected; // the caller guarantees the plane
  if (!start) return { expanded: false, fail: 'Hex wählen' };
  const tokens = text.trim().split(/\s+/);
  const out: string[] = [tokens[0]!];
  let x = start.x;
  let y = start.y;
  let changed = false;
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]!;
    const up = t.toUpperCase();
    if ('PAUSE'.startsWith(up)) {
      out.push(t);
      continue;
    }
    if (up === 'NACH' || up === 'ROUTE') {
      x = start.x;
      y = start.y;
      out.push(t);
      continue;
    }
    if (t.startsWith('/')) {
      const query = t.slice(1);
      const place =
        t === targetToken && forcedPlace
          ? forcedPlace
          : query
            ? searchPlaces(placeIndex, query, 30).hits[0]?.place
            : undefined;
      if (!place)
        return {
          expanded: false,
          fail: query ? `${t}: keine Region` : `${t}: Name fehlt`,
        };
      const resolved = resolvePlaceGoal(place);
      if (!resolved.ok)
        return {
          expanded: false,
          fail: `${t}: ${resolved.reason.includes('Ebene') ? 'andere Ebene' : 'kein Weg'}`,
        };
      const leg = computeRoute({ x, y }, resolved.goal, false);
      if (!leg.ok) {
        if (leg.partial)
          view.setGhost(leg.partial.cells, leg.partial.mode, leg.partial.end);
        return { expanded: false, fail: `${t}: kein Weg` };
      }
      const legTokens = pathToTokens(leg.path);
      if (legTokens) out.push(legTokens); // already there: nothing to append
      x = leg.path[leg.path.length - 1]!.x;
      y = leg.path[leg.path.length - 1]!.y;
      changed = true;
      continue;
    }
    const dir = directionOf(up);
    if (dir < 0) {
      out.push(...tokens.slice(i));
      break;
    }
    x += ROUTE_DIRS[dir]!.dx;
    y += ROUTE_DIRS[dir]!.dy;
    out.push(t);
  }
  return changed
    ? { expanded: true, text: out.join(' ') }
    : { expanded: false, fail: '' };
}

/**
 * Enter on a popover hit appends its route leg to the box the way
 * Shift+click does — the line is the answer: a leading `/` line is replaced
 * by `ROUTE <tokens>`, a mid-line `/name` token by its leg's direction
 * tokens (the rest of the line stays, other name tokens take the best
 * hit). With no selection there is nothing to anchor on, so the box flashes
 * instead — selecting a region (or Shift+Enter to jump) comes first.
 */
function insertHitLeg(place: Place): void {
  if (!selected || selected.plane !== view.currentPlane) {
    // nothing to anchor the leg on: the box flashes instead of jumping —
    // Shift+Enter is the explicit jump to a region
    flashPromptBox();
    return;
  }
  const text = routeInput.value;
  if (!text.startsWith('/')) {
    // mid-line: the walk resolves every name token, the popover's to the pick
    const expansion = expandNamedRoute(text, routeNameToken(text), place);
    if (!expansion.expanded) {
      if (expansion.fail) showStatus(expansion.fail, true);
      return;
    }
    closePromptSearch();
    // a trailing space when the token was the line's end, so the next
    // direction token can be typed straight on
    const toks = text.trim().split(/\s+/);
    const atEnd = toks[toks.length - 1] === routeNameToken(text);
    routeInput.value = expansion.text + (atEnd ? ' ' : '');
    applyRouteInput(); // reparse: arrows, chip, chain and session follow
    return;
  }
  const resolved = resolvePlaceGoal(place);
  if (!resolved.ok) {
    showStatus(resolved.reason, true);
    return;
  }
  const res = computeRoute(
    routeStart() ?? { x: selected.x, y: selected.y },
    resolved.goal,
    altHeld,
  );
  if (!res.ok) {
    if (res.partial)
      view.setGhost(res.partial.cells, res.partial.mode, res.partial.end);
    const part = res.partial
      ? ` — Teilpfad ${res.partial.cells.length - 1} Hex markiert`
      : '';
    showStatus(`Kein Weg nach ${place.name}${part}`, true);
    return;
  }
  const leg = pathToTokens(res.path);
  closePromptSearch();
  routeInput.value = leg ? `ROUTE ${leg} ` : 'ROUTE ';
  applyRouteInput();
}

/**
 * Jump to a hit (Shift+Enter — the explicit jump; a plain Enter without a
 * selection flashes the box instead): the line stays the user's text, the
 * jump only pauses the list so the re-parse the new selection triggers does
 * not pop it back up over the map.
 */
function jumpToHit(place: Place): void {
  closePromptSearch();
  // the line stays the user's text — the jump only pauses the list, so the
  // re-parse the new selection triggers does not pop it back up
  searchPaused = true;
  gotoPlace(place);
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
  searchPaused = false; // the shortcut opens the list on purpose
  closePromptHelp(); // the search takes the box — the sheet steps aside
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
    renderZoneList(); // die Zonenliste folgt der Ebene
    renderPinList();
    postTerrain(); // the route worker needs the terrain of this plane
    markPlane(plane);
    if (restore) view.setView(restore); // same zoom, same corner of the map as before the reload
    minimap.refresh();
    persistSession(); // the view as it now stands: here, not from the packing that runs beside it
    selected = null;
    renderDetail(null);
    renderLegend(s); // nach dem Reset: immer die Gesamtstatistik der neuen Karte
    promptBox.hidden = false;
    if (sameMap) {
      if (restore?.route !== undefined) routeInput.value = restore.route;
      applyRouteInput(); // repaint the chip, the pills and the arrows for the kept text
      if (restore?.ansStack) {
        answerStack = restore.ansStack.slice(-ANSWER_STACK_MAX);
        updateAnsLine();
      }
    } else {
      clearRoutePrompt();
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
    rebuildSearchIndex();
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
  writeSession(
    {
      report,
      name: currentName,
      ...view.viewport,
      route: routeInput.value,
      ...(selected
        ? { sel: { x: selected.x, y: selected.y, plane: selected.plane } }
        : {}),
      ...(answerStack.length > 0 ? { ansStack: answerStack } : {}),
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
    renderZoneList(); // die Zonenliste folgt der Ebene
    renderPinList();
    postTerrain(); // the route worker needs the terrain of this plane
    minimap.refresh(); // neue Ebene: der Bake und der Rahmen gehören zur alten Ebene
    loading.hidden = true; // otherwise the stage indicator outlives the plane it was for
    statusEl.textContent = '';
    showReportMeta(s);
    applyRouteInput(); // the text stays; the arrows re-anchor once a region on this plane is picked
    view.setPath(null); // a path is computed on one plane's grid — it does not follow the switch
    routeAnchor = null;
    if (summary) renderLegend(summary); // die Insel-Zählung gehört zur alten Ebene
    clearPreview();
    view.clearGhost(); // a path is computed on one plane's grid only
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
  routeAnchor = null;
  clearPreview();
  view.clearGhost();
  summary = null;
  currentName = null;
  report = null;
  renames = new Map();
  view.setUserZones([]); // Zonen gehören zur geschlossenen Karte
  view.setPins([]); // Pins gehören zur geschlossenen Karte
  renderZoneList();
  renderPinList();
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
  clearRoutePrompt();
  placeIndex = emptySearchIndex();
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
