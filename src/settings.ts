/**
 * The three header checkboxes, the map library and the opened report, kept between
 * visits.
 *
 * Small stuff (toggles, session, island names) lives in `localStorage`, which is
 * passed in rather than reached for, so the module works in a browser, in Node
 * tests, and in a browser that blocks storage (private mode) — in every blocked
 * or broken case the caller just gets the defaults. The library lives in IndexedDB
 * (`idb-keyval`): every stored map has its own record — the parsed map as a
 * compact binary (`encodeMap`) for a fast reopen, and the report's own bytes
 * deflated beside it (the bytes stay the source for `.cr` export and for the text
 * parser when the binary is absent or from another format version) — and an index
 * key holds the library's metadata (name, size, when last opened) for the Karten
 * popover and the reopen-on-startup choice.
 */
import { del, get, set } from 'idb-keyval';

import { deflateBytes, inflateBytes, unpackReport } from './cr/persist.ts';
import { isMapStyle, type MapStyle } from './render/map-style.ts';
import { clampPinLabel, type UserPin } from './render/pins.ts';
import {
  clampFreeCells,
  clampZoneLabel,
  clampZoneRadius,
  isZoneColorId,
  type UserZone,
} from './render/zones.ts';

export interface ViewSettings {
  /** the look of the map: flat colours, csmapfx graphics or sea chart */
  style: MapStyle;
  /** the animated overlays (off shows the static mahlstrom/volcano tiles) */
  whirls: boolean;
  /** island names and coastlines */
  islands: boolean;
  /** mark the whole landmass on hover */
  highlight: boolean;
  /** the terrain legend in the sidebar, unfolded or folded */
  terrainOpen: boolean;
  /** the minimap (overview) panel in the sidebar, unfolded or folded */
  minimapOpen: boolean;
  /** the Export panel in the sidebar, unfolded or folded */
  exportOpen: boolean;
  /** the Region panel in the sidebar, unfolded or folded */
  regionOpen: boolean;
  /** the whole sidebar visible or collapsed to a floating toggle button */
  sidebarOpen: boolean;
  /** deep sea (ocean without land neighbours) darkened */
  deepOcean: boolean;
  /** the region name line of the map's label layer */
  regionNames: boolean;
  /** the coordinate line of the map's label layer */
  coords: boolean;
  /** coastal waters (ocean with land neighbours) in their own teal tone */
  coastalHighlight: boolean;
  /** harbor and lighthouse icons on regions (BURG blocks) */
  harbors: boolean;
  /** ship icons on regions (SCHIFF blocks), with the ×N convoy badge */
  ships: boolean;
  /** landing spots: shore hexes with plains/forest or a finished harbor ringed */
  landing: boolean;
  /** coordinate ruler along the edges of the map */
  ruler: boolean;
  /** cartouche with scale bar on the exported PNG */
  cartouche: boolean;
  /** lighthouse protection zone: grey wash + white outline on the hexes within
   *  drift radius (log10(size)+1) of effective lighthouses (size ≥ 10) — where
   *  storms can't drift ships */
  lighthouseRadius: boolean;
  /** the user-drawn zones on the map (§11), on every plane */
  userZones: boolean;
  /** the user-set pins on the map (§12), on every plane */
  userPins: boolean;
}

export interface FlagStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const KEY = 'portolan.view.v1';
/**
 * The map library in IndexedDB (idb-keyval's default keyval store). Every map is
 * its own record under `portolan.map.v4.<report id>`; the index key lists them.
 * The older single-report formats are migrated into this layout once: the v3
 * record (binary + deflated bytes) under `portolan.report.v3`, the v2 bytes-as-is
 * record under `portolan.report.v2` (migrated without a binary, so the first
 * visit still parses text — and then re-saves with one), and the v1 packed report
 * in `localStorage`.
 */
const MAP_KEY_PREFIX = 'portolan.map.v4.';
const MAPS_INDEX_KEY = 'portolan.maps.v1';
const V3_REPORT_KEY = 'portolan.report.v3';
const V2_REPORT_KEY = 'portolan.report.v2';

/** What v3 actually holds in IndexedDB. */
interface StoredRecordV3 {
  name: string;
  turn: number | null;
  savedAt: number;
  /** the parsed map in `encodeMap` form, or null when the writer had none */
  binary: Uint8Array | null;
  /** the report's own bytes, deflated */
  cr: Uint8Array;
}

export const DEFAULT_VIEW: ViewSettings = {
  style: 'classic',
  whirls: true,
  islands: true,
  highlight: true,
  terrainOpen: true,
  minimapOpen: true,
  exportOpen: true,
  regionOpen: true,
  sidebarOpen: true,
  deepOcean: false,
  regionNames: true,
  coords: true,
  coastalHighlight: false,
  harbors: true,
  ships: true,
  landing: true,
  ruler: false,
  cartouche: false,
  lighthouseRadius: true,
  userZones: true,
  userPins: true,
};

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Stored settings, falling back to the defaults for anything missing or unreadable. */
export function readView(store: FlagStore | undefined): ViewSettings {
  let raw: string | null = null;
  try {
    raw = store ? store.getItem(KEY) : null;
  } catch {
    return { ...DEFAULT_VIEW };
  }
  if (!raw) return { ...DEFAULT_VIEW };
  try {
    const stored = JSON.parse(raw) as Partial<ViewSettings> & {
      /** until 2026-12-27 a checkbox: region graphics or flat colours */
      tiles?: unknown;
    };
    return {
      style: isMapStyle(stored.style)
        ? stored.style
        : stored.tiles === false
          ? 'plain'
          : DEFAULT_VIEW.style,
      whirls: bool(stored.whirls, DEFAULT_VIEW.whirls),
      islands: bool(stored.islands, DEFAULT_VIEW.islands),
      highlight: bool(stored.highlight, DEFAULT_VIEW.highlight),
      terrainOpen: bool(stored.terrainOpen, DEFAULT_VIEW.terrainOpen),
      minimapOpen: bool(stored.minimapOpen, DEFAULT_VIEW.minimapOpen),
      exportOpen: bool(stored.exportOpen, DEFAULT_VIEW.exportOpen),
      regionOpen: bool(stored.regionOpen, DEFAULT_VIEW.regionOpen),
      sidebarOpen: bool(stored.sidebarOpen, DEFAULT_VIEW.sidebarOpen),
      deepOcean: bool(stored.deepOcean, DEFAULT_VIEW.deepOcean),
      regionNames: bool(stored.regionNames, DEFAULT_VIEW.regionNames),
      coords: bool(stored.coords, DEFAULT_VIEW.coords),
      coastalHighlight: bool(
        stored.coastalHighlight,
        DEFAULT_VIEW.coastalHighlight,
      ),
      harbors: bool(stored.harbors, DEFAULT_VIEW.harbors),
      ships: bool(stored.ships, DEFAULT_VIEW.ships),
      landing: bool(stored.landing, DEFAULT_VIEW.landing),
      ruler: bool(stored.ruler, DEFAULT_VIEW.ruler),
      cartouche: bool(stored.cartouche, DEFAULT_VIEW.cartouche),
      lighthouseRadius: bool(
        stored.lighthouseRadius,
        DEFAULT_VIEW.lighthouseRadius,
      ),
      userZones: bool(stored.userZones, DEFAULT_VIEW.userZones),
      userPins: bool(stored.userPins, DEFAULT_VIEW.userPins),
    };
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

export function writeView(
  settings: ViewSettings,
  store: FlagStore | undefined,
): void {
  try {
    store?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage full or refused: the map still works, it just starts fresh next time
  }
}

/**
 * Which map was on screen: the report, its plane, and where the view was looking.
 *
 * The view is its own key because it changes on every pan and zoom while the
 * report bytes behind it are written once, and a 2 MB string does not belong in a
 * write that happens at pointer-up speed.
 */
const SESSION_KEY = 'portolan.session.v1';
/** v1 of the report lived in `localStorage` (deflated + base64); the migration reads it once. */
const LEGACY_REPORT_KEY = 'portolan.report.v1';

/** Ceiling: a report this big is used but not remembered. */
export const MAX_REPORT_BYTES = 20_000_000;

export interface MapSession {
  /** which report this view belongs to (`reportId`) */
  report: string;
  /** file name, for the status line */
  name: string;
  plane: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  /** the Taschenrechner text, kept while this report stays the one on screen */
  route?: string;
  /** the selected region — restored when it still sits on the plane on screen */
  sel?: { x: number; y: number; plane: number };
  /** the committed answer stack — `{line, value}` pairs, oldest first, newest
   *  last; the newest value is `ans` */
  ansStack?: { line: string; value: number }[];
}

export interface StoredReport {
  report: string;
  name: string;
  turn: number | null;
  savedAt: number;
  /** the parsed map in `encodeMap` form, or null when none was stored */
  binary: Uint8Array | null;
  /** the report's own bytes, inflated back to what a drop hands the parser */
  data: Uint8Array<ArrayBuffer>;
  /** the parsed map's region count, for the library's line */
  regions?: number;
}

export type ReportSave = 'stored' | 'too-large' | 'failed';

/**
 * One library entry — what the Karten popover lists, without the megabytes.
 * `lastOpenedAt` decides which map startup reopens first.
 */
export interface StoredMapMeta {
  report: string;
  name: string;
  savedAt: number;
  /** the report's turn, for the popover's line; null when the record has none */
  turn?: number | null;
  /** the report's byte length, for the popover's line */
  size: number;
  /** the parsed map's region count; absent or null on entries that predate it */
  regions?: number | null;
  lastOpenedAt: number;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function number(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function selection(
  value: unknown,
): { x: number; y: number; plane: number } | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const x = number(v['x']);
  const y = number(v['y']);
  const plane = number(v['plane']);
  if (x === null || y === null || plane === null) return null;
  return { x, y, plane };
}

/** the answer stack: only well-formed `{line, value}` pairs travel; a broken
 *  entry is dropped, and an empty result is no stack at all */
function answerStack(value: unknown): { line: string; value: number }[] | null {
  if (!Array.isArray(value)) return null;
  const stack: { line: string; value: number }[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const line = text(e['line']);
    const val = number(e['value']);
    if (line && val !== null) stack.push({ line, value: val });
  }
  return stack.length > 0 ? stack : null;
}

export function readSession(store: FlagStore | undefined): MapSession | null {
  let raw: string | null = null;
  try {
    raw = store ? store.getItem(SESSION_KEY) : null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Partial<MapSession>;
    const report = text(stored.report);
    const name = text(stored.name);
    const scale = number(stored.scale);
    if (!report || !name || !scale || scale <= 0) return null;
    const route = text(stored.route);
    const sel = selection(stored.sel);
    const ansStack = answerStack(stored.ansStack);
    return {
      report,
      name,
      plane: number(stored.plane) ?? 0,
      scale,
      offsetX: number(stored.offsetX) ?? 0,
      offsetY: number(stored.offsetY) ?? 0,
      ...(route ? { route } : {}),
      ...(sel ? { sel } : {}),
      // the stack travels as a whole: an entry without its line or value says
      // nothing, so a malformed half is dropped; an empty stack is no stack
      ...(ansStack ? { ansStack } : {}),
    };
  } catch {
    return null;
  }
}

export function writeSession(
  session: MapSession,
  store: FlagStore | undefined,
): void {
  try {
    store?.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // storage full or refused: the map still works, it just starts fresh next time
  }
}

/** Vergisst die gespeicherte Ansicht: nach dem Schließen einer Karte soll der
 *  Neustart leer bleiben, statt auf die neueste Karte der Bibliothek
 *  zurückzufallen. Die Bibliothek selbst bleibt unangetastet. */
export function clearSession(store: FlagStore | undefined): void {
  try {
    if (store?.removeItem) store.removeItem(SESSION_KEY);
    else store?.setItem(SESSION_KEY, ''); // readSession liest '' als „keine"
  } catch {
    // der Speicher verweigert: dann ist ohnehin nichts zu vergessen
  }
}

function fromRecordV3(
  raw: unknown,
  fallbackReport: string | null,
): Promise<StoredReport | null> {
  if (raw === undefined || raw === null) return Promise.resolve(null);
  const stored = raw as Partial<StoredRecordV3>;
  const name = text(stored.name);
  if (!name || !(stored.cr instanceof Uint8Array)) return Promise.resolve(null);
  const cr = stored.cr; // a local keeps the narrowing inside the closure below
  return (async () => {
    let data: Uint8Array<ArrayBuffer>;
    try {
      data = await inflateBytes(cr);
    } catch {
      return null; // bytes that were never deflated: nothing usable left
    }
    const turn = number(stored.turn);
    return {
      report: fallbackReport ?? reportId(name, turn ?? undefined),
      name,
      turn,
      savedAt: number(stored.savedAt) ?? 0,
      binary: stored.binary instanceof Uint8Array ? stored.binary : null,
      data,
    };
  })();
}

/** The v3 record behind a `StoredReport`: the report bytes go in deflated. */
async function storeRecord(stored: StoredReport): Promise<void> {
  const record: StoredRecordV3 = {
    name: stored.name,
    turn: stored.turn,
    savedAt: stored.savedAt,
    binary: stored.binary,
    cr: await deflateBytes(stored.data),
  };
  await set(MAP_KEY_PREFIX + stored.report, record);
}

function isMeta(value: unknown): value is StoredMapMeta {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['report'] === 'string' &&
    typeof v['name'] === 'string' &&
    typeof v['savedAt'] === 'number' &&
    typeof v['size'] === 'number' &&
    // `turn` and `regions` came later: an entry without them stays valid, it
    // just shows neither in the popover's line
    (v['turn'] === undefined ||
      v['turn'] === null ||
      typeof v['turn'] === 'number') &&
    (v['regions'] === undefined ||
      v['regions'] === null ||
      typeof v['regions'] === 'number') &&
    typeof v['lastOpenedAt'] === 'number'
  );
}

async function readIndex(): Promise<StoredMapMeta[]> {
  try {
    const raw = (await get(MAPS_INDEX_KEY)) as
      | { entries?: unknown }
      | undefined;
    if (!raw || !Array.isArray(raw['entries'])) return [];
    return raw['entries'].filter(isMeta);
  } catch {
    return []; // no IndexedDB (blocked, private mode): no library
  }
}

async function writeIndex(entries: StoredMapMeta[]): Promise<void> {
  await set(MAPS_INDEX_KEY, { entries });
}

/**
 * The older single-report formats move into the library once, then the old keys
 * are dropped. A refused IndexedDB leaves the copies in place for a later visit.
 */
async function migrateLegacyReports(
  store: FlagStore | undefined,
): Promise<void> {
  // v3: the single record with the binary, under its own key.
  let raw: unknown;
  try {
    raw = await get(V3_REPORT_KEY);
  } catch {
    raw = undefined;
  }
  if (raw !== undefined && raw !== null) {
    const migrated = await fromRecordV3(raw, null);
    try {
      if (migrated) {
        await storeRecord(migrated);
        const entries = await readIndex();
        if (!entries.some((e) => e.report === migrated.report)) {
          entries.push({
            report: migrated.report,
            name: migrated.name,
            savedAt: migrated.savedAt,
            turn: migrated.turn,
            size: migrated.data.byteLength,
            regions: null,
            lastOpenedAt: migrated.savedAt,
          });
          await writeIndex(entries);
        }
      }
      await del(V3_REPORT_KEY);
    } catch {
      // IndexedDB refused: the v3 copy stays and migrates on a later visit
    }
  }

  // v2: the report bytes move over deflated; the binary comes with the next save.
  let legacyV2: unknown;
  try {
    legacyV2 = await get(V2_REPORT_KEY);
  } catch {
    legacyV2 = undefined;
  }
  if (legacyV2 !== undefined && legacyV2 !== null) {
    const stored = legacyV2 as Partial<StoredReport>;
    const name = text(stored.name);
    const report = text(stored.report);
    if (report && name && stored.data instanceof Uint8Array) {
      const migrated: StoredReport = {
        report,
        name,
        turn: number(stored.turn),
        savedAt: number(stored.savedAt) ?? 0,
        binary: null,
        data: stored.data,
      };
      try {
        await storeRecord(migrated);
        const entries = await readIndex();
        if (!entries.some((e) => e.report === migrated.report)) {
          entries.push({
            report,
            name,
            savedAt: migrated.savedAt,
            turn: migrated.turn,
            size: migrated.data.byteLength,
            regions: null,
            lastOpenedAt: migrated.savedAt,
          });
          await writeIndex(entries);
        }
        await del(V2_REPORT_KEY);
      } catch {
        // IndexedDB refused: the v2 copy stays and migrates on a later visit
      }
    }
  }

  // v1: one packed report in localStorage, moved into the library once.
  let legacy: string | null = null;
  try {
    legacy = store ? store.getItem(LEGACY_REPORT_KEY) : null;
  } catch {
    legacy = null;
  }
  if (!legacy) return;
  try {
    const stored = JSON.parse(legacy) as Partial<
      StoredReport & { data: string }
    >;
    const report = text(stored.report);
    const name = text(stored.name);
    if (!report || !name || typeof stored.data !== 'string') return;
    const data = await unpackReport(stored.data);
    const migrated: StoredReport = {
      report,
      name,
      turn: number(stored.turn),
      savedAt: number(stored.savedAt) ?? 0,
      binary: null,
      data,
    };
    await storeRecord(migrated);
    const entries = await readIndex();
    if (!entries.some((e) => e.report === migrated.report)) {
      entries.push({
        report,
        name,
        savedAt: migrated.savedAt,
        turn: migrated.turn,
        size: migrated.data.byteLength,
        regions: null,
        lastOpenedAt: migrated.savedAt,
      });
      await writeIndex(entries);
    }
    store?.removeItem?.(LEGACY_REPORT_KEY);
  } catch {
    // IndexedDB refused: the legacy copy stays and migrates on a later visit
  }
}

/** The whole library, most recently opened first. */
export async function listReports(
  store: FlagStore | undefined,
): Promise<StoredMapMeta[]> {
  await migrateLegacyReports(store);
  const entries = await readIndex();
  return entries.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
}

/** One stored map out of the library, or null when it is not there (anymore). */
export async function readStoredReport(
  report: string,
): Promise<StoredReport | null> {
  let raw: unknown;
  try {
    raw = await get(MAP_KEY_PREFIX + report);
  } catch {
    return null;
  }
  return fromRecordV3(raw, report);
}

/**
 * The map to reopen on startup: the library's most recently opened entry.
 * `store` is only needed for the v1 legacy migration.
 */
export async function readReport(
  store: FlagStore | undefined,
): Promise<StoredReport | null> {
  const newest = (await listReports(store))[0];
  return newest ? readStoredReport(newest.report) : null;
}

/** Keep a map in the library, unless it is too big to be worth remembering. */
export async function writeReport(stored: StoredReport): Promise<ReportSave> {
  if (stored.data.byteLength > MAX_REPORT_BYTES) return 'too-large';
  try {
    await storeRecord(stored);
    const entries = await readIndex();
    const existing = entries.find((e) => e.report === stored.report);
    const meta: StoredMapMeta = {
      report: stored.report,
      name: stored.name,
      savedAt: stored.savedAt,
      turn: stored.turn ?? null,
      size: stored.data.byteLength,
      regions: stored.regions ?? null,
      lastOpenedAt: existing?.lastOpenedAt ?? stored.savedAt,
    };
    await writeIndex([
      ...entries.filter((e) => e.report !== stored.report),
      meta,
    ]);
    return 'stored';
  } catch {
    return 'failed';
  }
}

/** Note that a map was opened now, so startup reopens it first next time. */
export async function touchReport(report: string): Promise<void> {
  try {
    const entries = await readIndex();
    const hit = entries.find((e) => e.report === report);
    if (!hit) return;
    hit.lastOpenedAt = Date.now();
    await writeIndex(entries);
  } catch {
    // the index stays as it was: the map still reopens, just not first
  }
}

/** Drop one map from the library, bytes and index entry both. */
export async function deleteReport(report: string): Promise<void> {
  try {
    await del(MAP_KEY_PREFIX + report);
  } catch {
    // nothing to forget
  }
  try {
    const entries = await readIndex();
    if (entries.some((e) => e.report === report)) {
      await writeIndex(entries.filter((e) => e.report !== report));
    }
  } catch {
    // nothing to forget
  }
}

/** Forget every stored map, the library, and the view that belongs to it. */
export async function clearReport(store: FlagStore | undefined): Promise<void> {
  let entries: StoredMapMeta[] = [];
  try {
    entries = await readIndex();
  } catch {
    entries = [];
  }
  for (const entry of entries) {
    try {
      await del(MAP_KEY_PREFIX + entry.report);
    } catch {
      // keep going: the rest may still be forgettable
    }
  }
  for (const key of [MAPS_INDEX_KEY, V3_REPORT_KEY, V2_REPORT_KEY]) {
    try {
      await del(key);
    } catch {
      // nothing to forget
    }
  }
  try {
    store?.removeItem?.(LEGACY_REPORT_KEY);
    store?.removeItem?.(SESSION_KEY);
  } catch {
    // nothing to forget
  }
}

/**
 * Island names the user typed into the sidebar, one page per stored map.
 *
 * The same anchor hex is a different island in a different map, so the names belong
 * to one report: a reload, a plane change and a switch to another map keep them;
 * closing a map (`Schließen` or its row in the Karten popover) forgets its own only.
 *
 * v3 keeps every report's names in one book (`{ report: { key: name } }`), so the
 * library's maps hold their names side by side. v2 held one report's names and is
 * moved into the book once. (v1's `<plane>|<x>,<y>` landmass keys can no longer be
 * matched and are not read any more.)
 */
const NAME_KEY = 'portolan.island-names.v3';
const LEGACY_NAME_KEY = 'portolan.island-names.v2';

/** Which report a set of renames belongs to. */
export function reportId(name: string, turn: number | undefined): string {
  return `${name}#${turn ?? 0}`;
}

/** Every stored report's names, keyed by report id. */
type NameBook = Record<string, Record<string, string>>;

function readNameBook(store: FlagStore | undefined): NameBook {
  let raw: string | null = null;
  try {
    raw = store ? store.getItem(NAME_KEY) : null;
  } catch {
    return {};
  }
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object') return parsed as NameBook;
    } catch {
      // broken book: fall through, the legacy key may still answer
    }
  }
  // v2 migration: one report's names, moved into the book once.
  let legacy: string | null = null;
  try {
    legacy = store ? store.getItem(LEGACY_NAME_KEY) : null;
  } catch {
    return {};
  }
  if (!legacy) return {};
  try {
    const parsed = JSON.parse(legacy) as { report?: unknown; names?: unknown };
    if (
      typeof parsed.report === 'string' &&
      parsed.names &&
      typeof parsed.names === 'object'
    ) {
      const book: NameBook = {
        [parsed.report]: parsed.names as Record<string, string>,
      };
      try {
        store?.setItem(NAME_KEY, JSON.stringify(book));
        store?.removeItem?.(LEGACY_NAME_KEY);
      } catch {
        // refused: the v2 copy stays and migrates on a later visit
      }
      return book;
    }
  } catch {
    // not usable
  }
  return {};
}

function writeNameBook(book: NameBook, store: FlagStore | undefined): void {
  try {
    if (Object.keys(book).length === 0) store?.removeItem?.(NAME_KEY);
    else store?.setItem(NAME_KEY, JSON.stringify(book));
  } catch {
    // storage full or refused: the rename still holds for this session
  }
}

/**
 * The names typed for this report. The names kept for another report sit beside
 * them and surface again when that report is opened.
 */
export function readIslandNames(
  report: string,
  store: FlagStore | undefined,
): Map<string, string> {
  const names = readNameBook(store)[report];
  if (!names) return new Map();
  return new Map(
    Object.entries(names).filter(
      ([, name]) => typeof name === 'string' && name.trim() !== '',
    ),
  );
}

/**
 * Store one island name for one map. An empty name drops that entry, which hands
 * the island back to the name its report carries; with no names left the map's page
 * leaves the book.
 */
export function saveIslandName(
  report: string,
  key: string,
  name: string,
  store: FlagStore | undefined,
): void {
  const book = readNameBook(store);
  const names = { ...(book[report] ?? {}) };
  if (name.trim()) names[key] = name.trim();
  else delete names[key];
  if (Object.keys(names).length === 0) delete book[report];
  else book[report] = names;
  writeNameBook(book, store);
}

/** Forget the typed island names of one map. */
export function clearIslandNames(
  report: string,
  store: FlagStore | undefined,
): void {
  const book = readNameBook(store);
  if (!(report in book)) return;
  delete book[report];
  writeNameBook(book, store);
}

// ---------------------------------------------------------------------------
// Stored list books (user zones §11, user pins §12)
// ---------------------------------------------------------------------------

/**
 * One localStorage key holds a book: report id to the list of entries. The
 * zone book and the pin book both read and write through these two, so the
 * JSON handling lives once.
 */
function readBook(
  key: string,
  store: FlagStore | undefined,
): Record<string, unknown> {
  let raw: string | null = null;
  try {
    raw = store ? store.getItem(key) : null;
  } catch {
    return {};
  }
  if (raw == null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return {};
  return parsed as Record<string, unknown>;
}

function writeBook(
  key: string,
  book: Record<string, unknown>,
  store: FlagStore | undefined,
): void {
  try {
    if (Object.keys(book).length === 0) store?.removeItem?.(key);
    else store?.setItem(key, JSON.stringify(book));
  } catch {
    // storage full or blocked: entries just won't persist
  }
}

// ---------------------------------------------------------------------------
// User zones (DESIGN.md §11)
// ---------------------------------------------------------------------------

/** The user-drawn map zones, one localStorage key, like the island names. */
const ZONE_KEY = 'portolan.user-zones.v1';

/**
 * Validate one stored zone. Anything malformed is dropped, never trusted: a
 * hand-edited or half-written entry must not crash the map, and a disk radius
 * is clamped into the palette the tool offers (decision 2026-12-10).
 */
function parseZone(raw: unknown): UserZone | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const zone = raw as Record<string, unknown>;
  const id = zone['id'];
  const plane = zone['plane'];
  const color = zone['color'];
  const shape = zone['shape'];
  if (typeof id !== 'string' || id === '') return null;
  if (typeof plane !== 'number' || !Number.isInteger(plane)) return null;
  if (!isZoneColorId(color)) return null;
  if (typeof shape !== 'object' || shape === null) return null;
  const s = shape as Record<string, unknown>;
  const kind = s['kind'];
  const hidden = zone['hidden'] === true ? true : undefined;
  // older books predate the caption (decision 2026-12-14): it reads as empty
  const label =
    typeof zone['label'] === 'string' ? clampZoneLabel(zone['label']) : '';
  if (kind === 'disk') {
    const center = s['center'];
    if (typeof center !== 'object' || center === null) return null;
    const c = center as Record<string, unknown>;
    const cx = c['x'];
    const cy = c['y'];
    const radius = s['radius'];
    if (typeof cx !== 'number' || !Number.isFinite(cx)) return null;
    if (typeof cy !== 'number' || !Number.isFinite(cy)) return null;
    if (typeof radius !== 'number' || !Number.isFinite(radius)) return null;
    return {
      id,
      plane,
      color,
      shape: {
        kind: 'disk',
        center: { x: cx, y: cy },
        radius: clampZoneRadius(radius),
      },
      label,
      ...(hidden === undefined ? {} : { hidden }),
    };
  }
  if (kind === 'free' && Array.isArray(s['cells'])) {
    const cells: [number, number][] = [];
    for (const cell of s['cells'] as unknown[]) {
      if (!Array.isArray(cell) || cell.length !== 2) return null;
      const [x, y] = cell as [unknown, unknown];
      if (typeof x !== 'number' || !Number.isFinite(x)) return null;
      if (typeof y !== 'number' || !Number.isFinite(y)) return null;
      cells.push([x, y]);
    }
    return {
      id,
      plane,
      color,
      shape: { kind: 'free', cells: clampFreeCells(cells) },
      label,
      ...(hidden === undefined ? {} : { hidden }),
    };
  }
  return null;
}

/** Every user zone of one report, malformed entries dropped. */
export function readUserZones(
  report: string,
  store: FlagStore | undefined,
): UserZone[] {
  const zones = readBook(ZONE_KEY, store)[report];
  if (!Array.isArray(zones)) return [];
  const valid: UserZone[] = [];
  for (const raw of zones) {
    const zone = parseZone(raw);
    if (zone) valid.push(zone);
  }
  return valid;
}

/** Store the user zones of one report (an empty list removes the entry). */
export function saveUserZones(
  zones: readonly UserZone[],
  report: string,
  store: FlagStore | undefined,
): void {
  const book = readBook(ZONE_KEY, store);
  if (zones.length === 0) {
    if (!(report in book)) return;
    delete book[report];
  } else {
    book[report] = zones.map((z) => ({ ...z }));
  }
  writeBook(ZONE_KEY, book, store);
}

// ---------------------------------------------------------------------------
// User pins (DESIGN.md §12)
// ---------------------------------------------------------------------------

/** The user-set map pins, one localStorage key, like the zones. */
const PIN_KEY = 'portolan.user-pins.v1';

/**
 * Validate one stored pin. Anything malformed is dropped, never trusted: a
 * hand-edited or half-written entry must not crash the map. Pin coordinates
 * are hex indices, so they must be whole numbers; the caption is clamped into
 * the length the map keeps (decision 2026-12-11).
 */
function parsePin(raw: unknown): UserPin | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const pin = raw as Record<string, unknown>;
  const id = pin['id'];
  const plane = pin['plane'];
  const color = pin['color'];
  const x = pin['x'];
  const y = pin['y'];
  if (typeof id !== 'string' || id === '') return null;
  if (typeof plane !== 'number' || !Number.isInteger(plane)) return null;
  if (!isZoneColorId(color)) return null;
  if (typeof x !== 'number' || !Number.isInteger(x)) return null;
  if (typeof y !== 'number' || !Number.isInteger(y)) return null;
  const label =
    typeof pin['label'] === 'string' ? clampPinLabel(pin['label']) : '';
  const hidden = pin['hidden'] === true ? true : undefined;
  return {
    id,
    plane,
    color,
    x,
    y,
    label,
    ...(hidden === undefined ? {} : { hidden }),
  };
}

/** Every user pin of one report, malformed entries dropped. */
export function readPins(
  report: string,
  store: FlagStore | undefined,
): UserPin[] {
  const pins = readBook(PIN_KEY, store)[report];
  if (!Array.isArray(pins)) return [];
  const valid: UserPin[] = [];
  for (const raw of pins) {
    const pin = parsePin(raw);
    if (pin) valid.push(pin);
  }
  return valid;
}

/** Store the user pins of one report (an empty list removes the entry). */
export function savePins(
  pins: readonly UserPin[],
  report: string,
  store: FlagStore | undefined,
): void {
  const book = readBook(PIN_KEY, store);
  if (pins.length === 0) {
    if (!(report in book)) return;
    delete book[report];
  } else {
    book[report] = pins.map((p) => ({ ...p }));
  }
  writeBook(PIN_KEY, book, store);
}
