import type { Rename } from './render/islands.ts';
import { clampPinLabel, type UserPin } from './render/pins.ts';
import {
  emptyTerritories,
  packTerritories,
  parseTerritories,
  type TerritoryState,
} from './render/territory.ts';
import {
  clampFreeCells,
  clampZoneLabel,
  clampZoneRadius,
  isZoneColorId,
  type UserZone,
} from './render/zones.ts';

/** The localStorage-like store accepted by the local persistence helpers. */
export interface LocalStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/**
 * Island names the user typed into the sidebar, one page per game, so that
 * they carry over to next week's report. Until v3 the pages were per report.
 */
const NAME_KEY = 'portolan.island-names.v4';
const V3_NAME_KEY = 'portolan.island-names.v3';
const V2_NAME_KEY = 'portolan.island-names.v2';

type NameBook = Record<string, Record<string, Rename>>;

function readJson(store: LocalStore | undefined, key: string): unknown {
  try {
    return JSON.parse(store?.getItem(key) ?? 'null') as unknown;
  } catch {
    return null;
  }
}

function writeNameBook(book: NameBook, store: LocalStore | undefined): void {
  try {
    if (Object.keys(book).length === 0) store?.removeItem?.(NAME_KEY);
    else store?.setItem(NAME_KEY, JSON.stringify(book));
  } catch {
    // storage full or refused: the rename still holds for this session
  }
}

/**
 * The book; the old per-report pages move once into the game opened first,
 * a later turn overwriting an earlier one.
 */
function readNameBook(game: string, store: LocalStore | undefined): NameBook {
  const stored = readJson(store, NAME_KEY);
  const book =
    stored && typeof stored === 'object'
      ? (stored as NameBook)
      : ({} as NameBook);
  const v3 = readJson(store, V3_NAME_KEY) as NameBook | null;
  const v2 = readJson(store, V2_NAME_KEY) as {
    report?: unknown;
    names?: Record<string, string>;
  } | null;
  const old: NameBook = { ...(v3 && typeof v3 === 'object' ? v3 : {}) };
  if (typeof v2?.report === 'string' && v2.names) old[v2.report] ??= v2.names;
  const pages = Object.keys(old);
  if (pages.length === 0) return book;
  const turn = (report: string): number => Number(report.split('#').pop()) || 0;
  const names: Record<string, Rename> = {};
  for (const report of pages.sort((a, b) => turn(a) - turn(b)))
    Object.assign(names, old[report]);
  book[game] = { ...names, ...book[game] };
  try {
    store?.setItem(NAME_KEY, JSON.stringify(book));
    store?.removeItem?.(V3_NAME_KEY);
    store?.removeItem?.(V2_NAME_KEY);
  } catch {
    // refused: the old pages stay and move on a later visit
  }
  return book;
}

/**
 * Drops blank and unreadable entries, trims the names. A blank name with `was`
 * stays: it removes the report's name.
 */
function cleanRenames(
  entries: Iterable<[string, unknown]>,
): [string, Rename][] {
  const kept: [string, Rename][] = [];
  for (const [key, value] of entries) {
    const entry = value as { name?: unknown; was?: unknown } | null;
    const name = typeof value === 'string' ? value : entry?.name;
    if (typeof name !== 'string') continue;
    if (typeof value === 'string') {
      if (name.trim()) kept.push([key, name.trim()]);
    } else if (Array.isArray(entry?.was))
      kept.push([
        key,
        {
          name: name.trim(),
          was: entry.was.filter((w): w is string => typeof w === 'string'),
          ...((entry as { pin?: unknown }).pin === true ? { pin: true } : {}),
        },
      ]);
  }
  return kept;
}

/** The names typed for this game. */
export function readIslandNames(
  game: string,
  store: LocalStore | undefined,
): Map<string, Rename> {
  return new Map(
    cleanRenames(Object.entries(readNameBook(game, store)[game] ?? {})),
  );
}

/** Replace all names of a game; blank ones drop out. */
export function saveIslandNames(
  game: string,
  names: ReadonlyMap<string, Rename>,
  store: LocalStore | undefined,
): void {
  const book = readNameBook(game, store);
  const kept = cleanRenames(names);
  if (kept.length === 0) delete book[game];
  else book[game] = Object.fromEntries(kept);
  writeNameBook(book, store);
}

// ---------------------------------------------------------------------------
// Stored list books (user zones §11, user pins §12)
// ---------------------------------------------------------------------------

/** One localStorage key holds a book: report id to the list of entries. */
function readBook(
  key: string,
  store: LocalStore | undefined,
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
  store: LocalStore | undefined,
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

const ZONE_KEY = 'portolan.user-zones.v1';

/** Validate one stored zone; malformed entries are dropped. */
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
  store: LocalStore | undefined,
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
  store: LocalStore | undefined,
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

const PIN_KEY = 'portolan.user-pins.v1';

/** Validate one stored pin; malformed entries are dropped. */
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
  store: LocalStore | undefined,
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
  store: LocalStore | undefined,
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

/**
 * Territories (DESIGN.md §16), one page per game and not per report: they have
 * to carry over to next week's report.
 */
const TERRITORY_KEY = 'portolan.territories.v1';

function readTerritoryBook(
  store: LocalStore | undefined,
): Record<string, unknown> {
  try {
    const parsed = JSON.parse(store?.getItem(TERRITORY_KEY) ?? '{}') as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export function readTerritories(
  game: string,
  store: LocalStore | undefined,
): TerritoryState {
  const page = readTerritoryBook(store)[game];
  return page ? parseTerritories(page) : emptyTerritories();
}

export const TERRITORY_SAVE_FAILED =
  'Gebiete nicht gespeichert: Browserspeicher voll oder gesperrt';

export function saveTerritories(
  state: TerritoryState,
  game: string,
  store: LocalStore | undefined,
): boolean {
  const book = {
    ...readTerritoryBook(store),
    [game]: packTerritories(state),
  };
  try {
    store?.setItem(TERRITORY_KEY, JSON.stringify(book));
    return true;
  } catch {
    // storage full or refused: the areas still hold for this session
    return false;
  }
}
