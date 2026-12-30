import { clampPinLabel, type UserPin } from './render/pins.ts';
import {
  emptyTerritories,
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
 * Island names the user typed into the sidebar, one page per stored map.
 * v3 keeps every report's names in one book; v2 is migrated once.
 */
const NAME_KEY = 'portolan.island-names.v3';
const LEGACY_NAME_KEY = 'portolan.island-names.v2';

type NameBook = Record<string, Record<string, string>>;

function readNameBook(store: LocalStore | undefined): NameBook {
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

function writeNameBook(book: NameBook, store: LocalStore | undefined): void {
  try {
    if (Object.keys(book).length === 0) store?.removeItem?.(NAME_KEY);
    else store?.setItem(NAME_KEY, JSON.stringify(book));
  } catch {
    // storage full or refused: the rename still holds for this session
  }
}

/** The names typed for this report. */
export function readIslandNames(
  report: string,
  store: LocalStore | undefined,
): Map<string, string> {
  const names = readNameBook(store)[report];
  if (!names) return new Map();
  return new Map(
    Object.entries(names).filter(
      ([, name]) => typeof name === 'string' && name.trim() !== '',
    ),
  );
}

/** Store one island name for one map; an empty name drops that entry. */
export function saveIslandName(
  report: string,
  key: string,
  name: string,
  store: LocalStore | undefined,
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
  store: LocalStore | undefined,
): void {
  const book = readNameBook(store);
  if (!(report in book)) return;
  delete book[report];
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

export function saveTerritories(
  state: TerritoryState,
  game: string,
  store: LocalStore | undefined,
): void {
  const book = { ...readTerritoryBook(store), [game]: state };
  try {
    store?.setItem(TERRITORY_KEY, JSON.stringify(book));
  } catch {
    // storage full or refused: the areas still hold for this session
  }
}
