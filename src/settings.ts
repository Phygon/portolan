/**
 * The three header checkboxes and the opened report, kept between visits.
 *
 * Small stuff (toggles, session, island names) lives in `localStorage`, which is
 * passed in rather than reached for, so the module works in a browser, in Node
 * tests, and in a browser that blocks storage (private mode) — in every blocked
 * or broken case the caller just gets the defaults. The report itself lives in
 * IndexedDB (`idb-keyval`): the parsed map as a compact binary (`encodeMap`) for
 * a fast reopen, and the report's own bytes deflated beside it — the bytes stay
 * the source for `.cr` export and for the text parser when the binary is absent
 * or from another format version.
 */
import { del, get, set } from 'idb-keyval';

import { deflateBytes, inflateBytes, unpackReport } from './cr/persist.ts';

export interface ViewSettings {
  /** region graphics instead of flat colours */
  tiles: boolean;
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
}

export interface FlagStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const KEY = 'portolan.view.v1';
/**
 * The report in IndexedDB (idb-keyval's default keyval store). v3 carries the
 * binary map plus the deflated report bytes; v2 stored the report bytes as-is
 * and is migrated once (without a binary, so the first visit after the update
 * still parses text — and then re-saves with a binary).
 */
const IDB_REPORT_KEY = 'portolan.report.v3';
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
  tiles: true,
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
    const stored = JSON.parse(raw) as Partial<ViewSettings>;
    return {
      tiles: bool(stored.tiles, DEFAULT_VIEW.tiles),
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
  /** the last committed answer and the line that produced it (`ans`) */
  ans?: number;
  ansLine?: string;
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
}

export type ReportSave = 'stored' | 'too-large' | 'failed';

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
    const ans = number(stored.ans);
    const ansLine = text(stored.ansLine);
    return {
      report,
      name,
      plane: number(stored.plane) ?? 0,
      scale,
      offsetX: number(stored.offsetX) ?? 0,
      offsetY: number(stored.offsetY) ?? 0,
      ...(route ? { route } : {}),
      ...(sel ? { sel } : {}),
      // the pair travels together: a value without its line (or the other
      // way round) says nothing, so a half is dropped
      ...(ans !== null && ansLine ? { ans, ansLine } : {}),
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

/**
 * The report of the last visit, from IndexedDB. A v2 record (report bytes as-is,
 * no binary) and a v1 report (deflated + base64 in `localStorage`) are moved to
 * v3 once — without a binary, so the first visit still parses text — and the old
 * keys are dropped after.
 */
export async function readReport(
  store: FlagStore | undefined,
): Promise<StoredReport | null> {
  let raw: unknown;
  try {
    raw = await get(IDB_REPORT_KEY);
  } catch {
    raw = undefined; // no IndexedDB (blocked, private mode): try the legacy keys below
  }
  const current = await fromRecordV3(raw, null);
  if (current) return current;

  // v2 migration: the report bytes move over deflated; the binary comes with the
  // next save (the restored map is re-saved once it has been parsed).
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
        await del(V2_REPORT_KEY);
      } catch {
        // IndexedDB refused: the v2 copy stays and migrates on a later visit
      }
      return migrated;
    }
    return null;
  }

  // v1 migration: one packed report in localStorage, read once, moved to IndexedDB.
  let legacy: string | null = null;
  try {
    legacy = store ? store.getItem(LEGACY_REPORT_KEY) : null;
  } catch {
    return null;
  }
  if (!legacy) return null;
  try {
    const stored = JSON.parse(legacy) as Partial<
      StoredReport & { data: string }
    >;
    const report = text(stored.report);
    const name = text(stored.name);
    if (!report || !name || typeof stored.data !== 'string') return null;
    const data = await unpackReport(stored.data);
    const migrated: StoredReport = {
      report,
      name,
      turn: number(stored.turn),
      savedAt: number(stored.savedAt) ?? 0,
      binary: null,
      data,
    };
    try {
      await storeRecord(migrated);
      store?.removeItem?.(LEGACY_REPORT_KEY);
    } catch {
      // IndexedDB refused: the legacy copy stays and migrates on a later visit
    }
    return migrated;
  } catch {
    return null;
  }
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
  await set(IDB_REPORT_KEY, record);
}

/** Keep the opened report, unless it is too big to be worth remembering. */
export async function writeReport(stored: StoredReport): Promise<ReportSave> {
  if (stored.data.byteLength > MAX_REPORT_BYTES) return 'too-large';
  try {
    await storeRecord(stored);
    return 'stored';
  } catch {
    return 'failed';
  }
}

export async function clearReport(store: FlagStore | undefined): Promise<void> {
  try {
    await del(IDB_REPORT_KEY);
  } catch {
    // nothing to forget
  }
  try {
    store?.removeItem?.(LEGACY_REPORT_KEY);
    store?.removeItem?.(SESSION_KEY);
  } catch {
    // nothing to forget
  }
}

/**
 * Island names the user typed into the sidebar, for the opened map only.
 *
 * The same anchor hex is a different island in a different map, so the names belong to
 * one report and its id is stored with them: a reload and a plane change keep them,
 * another report and `Schließen` clear them.
 *
 * v2: the landmass keys are `<x>,<y>,<plane>` now (v1 wrote `<plane>|<x>,<y>`), so what
 * v1 stored can no longer be matched and is not read any more.
 */
const NAME_KEY = 'portolan.island-names.v2';

/** Which report a set of renames belongs to. */
export function reportId(name: string, turn: number | undefined): string {
  return `${name}#${turn ?? 0}`;
}

interface StoredNames {
  report: string;
  names: Record<string, string>;
}

function readStoredNames(store: FlagStore | undefined): StoredNames | null {
  let raw: string | null = null;
  try {
    raw = store ? store.getItem(NAME_KEY) : null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredNames>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.report !== 'string' ||
      !parsed.names ||
      typeof parsed.names !== 'object'
    )
      return null;
    return {
      report: parsed.report,
      names: parsed.names as Record<string, string>,
    };
  } catch {
    return null;
  }
}

/**
 * The names typed for this report. Names kept for another one are dropped here, so
 * they cannot surface again when that report is opened later.
 */
export function readIslandNames(
  report: string,
  store: FlagStore | undefined,
): Map<string, string> {
  const stored = readStoredNames(store);
  if (!stored) return new Map();
  if (stored.report !== report) {
    clearIslandNames(store);
    return new Map();
  }
  return new Map(
    Object.entries(stored.names).filter(
      ([, name]) => typeof name === 'string' && name.trim() !== '',
    ),
  );
}

/**
 * Store one island name for the opened map. An empty name drops that entry, which
 * hands the island back to the name its report carries; with no names left the key is
 * dropped altogether.
 */
export function saveIslandName(
  report: string,
  key: string,
  name: string,
  store: FlagStore | undefined,
): void {
  const kept = readStoredNames(store);
  const names: Record<string, string> =
    kept && kept.report === report ? { ...kept.names } : {};
  if (name.trim()) names[key] = name.trim();
  else delete names[key];
  if (Object.keys(names).length === 0) {
    clearIslandNames(store);
    return;
  }
  try {
    store?.setItem(NAME_KEY, JSON.stringify({ report, names }));
  } catch {
    // storage full or refused: the rename still holds for this session
  }
}

/** Forget every typed island name. */
export function clearIslandNames(store: FlagStore | undefined): void {
  try {
    if (store?.removeItem) store.removeItem(NAME_KEY);
    else store?.setItem(NAME_KEY, '');
  } catch {
    // nothing to forget
  }
}
