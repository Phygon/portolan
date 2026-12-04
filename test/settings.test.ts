import { describe, expect, it } from 'vitest';
import { DEFAULT_VIEW, readView, writeView, type FlagStore } from '../src/settings.ts';

/** localStorage stand-in: a Map, plus the two failure modes a browser can hand us. */
function memoryStore(): Map<string, string> & FlagStore {
  const map = new Map<string, string>();
  return Object.assign(map, {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  });
}

describe('saved view toggles', () => {
  it('starts with everything on when nothing is stored', () => {
    expect(readView(memoryStore())).toEqual(DEFAULT_VIEW);
    expect(readView(undefined)).toEqual(DEFAULT_VIEW);
  });

  it('round-trips what the checkboxes decided', () => {
    const store = memoryStore();
    writeView({ tiles: false, islands: true, highlight: false }, store);
    expect(readView(store)).toEqual({ tiles: false, islands: true, highlight: false });
  });

  it('falls back to the defaults for unreadable or partial data', () => {
    const broken = memoryStore();
    broken.setItem('portolan.view.v1', 'not json');
    expect(readView(broken)).toEqual(DEFAULT_VIEW);

    const partial = memoryStore();
    partial.setItem('portolan.view.v1', JSON.stringify({ tiles: false }));
    expect(readView(partial)).toEqual({ tiles: false, islands: true, highlight: true });

    const wrongTypes = memoryStore();
    wrongTypes.setItem('portolan.view.v1', JSON.stringify({ tiles: 'no', highlight: 1 }));
    expect(readView(wrongTypes)).toEqual(DEFAULT_VIEW);
  });

  it('survives a store that refuses to answer', () => {
    const hostile: FlagStore = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readView(hostile)).toEqual(DEFAULT_VIEW);
    expect(() => writeView(DEFAULT_VIEW, hostile)).not.toThrow();
  });
});
