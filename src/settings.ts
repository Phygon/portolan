/**
 * The three header checkboxes and the opened report, kept between visits.
 *
 * Small stuff (toggles, session, island names) lives in `localStorage`, which is
 * passed in rather than reached for, so the module works in a browser, in Node
 * tests, and in a browser that blocks storage (private mode) — in every blocked
 * or broken case the caller just gets the defaults. The report itself lives in
 * IndexedDB (`idb-keyval`): megabytes of bytes, stored as-is, no 5 M-character cap.
 */
import { del, get, set } from 'idb-keyval';

import { unpackReport } from './cr/persist.ts';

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
/** The report in IndexedDB (idb-keyval's default keyval store). */
const IDB_REPORT_KEY = 'portolan.report.v2';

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
  /** the report's own bytes; IndexedDB stores them as-is, no codec in between */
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

/**
 * The report of the last visit, from IndexedDB. A v1 report (deflated + base64 in
 * `localStorage`) is unpacked and moved over once; the legacy key is dropped after.
 */
export async function readReport(
  store: FlagStore | undefined,
): Promise<StoredReport | null> {
  let raw: unknown;
  try {
    raw = await get(IDB_REPORT_KEY);
  } catch {
    raw = undefined; // no IndexedDB (blocked, private mode): try the legacy key below
  }
  if (raw !== undefined && raw !== null) {
    const stored = raw as Partial<StoredReport>;
    const report = text(stored.report);
    const name = text(stored.name);
    if (!report || !name || !(stored.data instanceof Uint8Array)) return null;
    return {
      report,
      name,
      turn: number(stored.turn),
      savedAt: number(stored.savedAt) ?? 0,
      data: stored.data,
    };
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
      data,
    };
    try {
      await set(IDB_REPORT_KEY, migrated);
      store?.removeItem?.(LEGACY_REPORT_KEY);
    } catch {
      // IndexedDB refused: the legacy copy stays and migrates on a later visit
    }
    return migrated;
  } catch {
    return null;
  }
}

/** Keep the opened report, unless it is too big to be worth remembering. */
export async function writeReport(stored: StoredReport): Promise<ReportSave> {
  if (stored.data.byteLength > MAX_REPORT_BYTES) return 'too-large';
  try {
    await set(IDB_REPORT_KEY, stored);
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
