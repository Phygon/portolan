/**
 * The three header checkboxes, kept between visits.
 *
 * `localStorage` is passed in rather than reached for, so the module works in a
 * browser, in Node tests, and in a browser that blocks storage (private mode) —
 * in every blocked or broken case the caller just gets the defaults.
 */

export interface ViewSettings {
  /** region graphics instead of flat colours */
  tiles: boolean;
  /** island names and coastlines */
  islands: boolean;
  /** mark the whole landmass on hover */
  highlight: boolean;
}

export interface FlagStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'portolan.view.v1';

export const DEFAULT_VIEW: ViewSettings = { tiles: true, islands: true, highlight: true };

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
      islands: bool(stored.islands, DEFAULT_VIEW.islands),
      highlight: bool(stored.highlight, DEFAULT_VIEW.highlight),
    };
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

export function writeView(settings: ViewSettings, store: FlagStore | undefined): void {
  try {
    store?.setItem(KEY, JSON.stringify(settings));
  } catch {
    // storage full or refused: the map still works, it just starts fresh next time
  }
}
