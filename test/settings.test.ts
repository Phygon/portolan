import { describe, expect, it } from 'vitest';
import {
  clearIslandNames,
  clearReport,
  DEFAULT_VIEW,
  type FlagStore,
  MAX_REPORT_BYTES,
  MAX_REPORT_CHARS,
  readIslandNames,
  readReport,
  readSession,
  readView,
  saveIslandName,
  writeReport,
  writeSession,
  writeView,
} from '../src/settings.ts';

/** localStorage stand-in: a Map, plus the two failure modes a browser can hand us. */
function memoryStore(): Map<string, string> & FlagStore {
  const map = new Map<string, string>();
  return Object.assign(map, {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  });
}

describe('saved view toggles', () => {
  it('starts with everything on when nothing is stored', () => {
    expect(readView(memoryStore())).toEqual(DEFAULT_VIEW);
    expect(readView(undefined)).toEqual(DEFAULT_VIEW);
  });

  it('round-trips what the checkboxes and the folded panels decided', () => {
    const store = memoryStore();
    writeView(
      {
        tiles: false,
        islands: true,
        highlight: false,
        terrainOpen: false,
        exportOpen: false,
        regionOpen: true,
      },
      store,
    );
    expect(readView(store)).toEqual({
      tiles: false,
      islands: true,
      highlight: false,
      terrainOpen: false,
      exportOpen: false,
      regionOpen: true,
    });
  });

  it('falls back to the defaults for unreadable or partial data', () => {
    const broken = memoryStore();
    broken.setItem('portolan.view.v1', 'not json');
    expect(readView(broken)).toEqual(DEFAULT_VIEW);

    const partial = memoryStore();
    partial.setItem('portolan.view.v1', JSON.stringify({ tiles: false }));
    expect(readView(partial)).toEqual({ ...DEFAULT_VIEW, tiles: false });

    const wrongTypes = memoryStore();
    wrongTypes.setItem(
      'portolan.view.v1',
      JSON.stringify({ tiles: 'no', highlight: 1 }),
    );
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

describe('the map that was on screen', () => {
  it('has nothing to restore when nothing is stored', () => {
    expect(readSession(memoryStore())).toBeNull();
    expect(readSession(undefined)).toBeNull();
    expect(readReport(memoryStore())).toBeNull();
  });

  it('round-trips plane, zoom and pan', () => {
    const store = memoryStore();
    const session = {
      report: 'OCR.cr#1430',
      name: 'OCR.cr',
      plane: 1,
      scale: 0.34,
      offsetX: -210.5,
      offsetY: 88,
    };
    writeSession(session, store);
    expect(readSession(store)).toEqual(session);
  });

  it('keeps the Taschenrechner text, and drops an empty one', () => {
    const store = memoryStore();
    const session = {
      report: 'OCR.cr#1430',
      name: 'OCR.cr',
      plane: 1,
      scale: 0.34,
      offsetX: -210.5,
      offsetY: 88,
      route: 'K3 5 10 + 2',
    };
    writeSession(session, store);
    expect(readSession(store)).toEqual(session);

    const empty = memoryStore();
    writeSession({ ...session, route: '' }, empty);
    const back = readSession(empty);
    expect(back).not.toBeNull();
    expect(back && 'route' in back).toBe(false);
  });

  it('refuses a view it cannot apply', () => {
    const store = memoryStore();
    store.setItem('portolan.session.v1', 'not json');
    expect(readSession(store)).toBeNull();

    const partial = memoryStore();
    partial.setItem(
      'portolan.session.v1',
      JSON.stringify({ report: 'a.cr#1', name: 'a.cr', scale: 0.5 }),
    );
    expect(readSession(partial)).toEqual({
      report: 'a.cr#1',
      name: 'a.cr',
      plane: 0,
      scale: 0.5,
      offsetX: 0,
      offsetY: 0,
    });

    for (const bad of [
      { scale: 0 },
      { scale: -1 },
      { scale: Number.NaN },
      { name: '' },
    ]) {
      const broken = memoryStore();
      broken.setItem(
        'portolan.session.v1',
        JSON.stringify({ report: 'a.cr#1', name: 'a.cr', ...bad }),
      );
      expect(readSession(broken)).toBeNull();
    }
  });

  it('keeps a report and reads it back whole', () => {
    const store = memoryStore();
    expect(
      writeReport(
        {
          report: 'a.cr#7',
          name: 'a.cr',
          turn: 7,
          savedAt: 1234,
          data: 'eNp==',
        },
        store,
      ),
    ).toBe('stored');
    expect(readReport(store)).toEqual({
      report: 'a.cr#7',
      name: 'a.cr',
      turn: 7,
      savedAt: 1234,
      data: 'eNp==',
    });

    clearReport(store);
    expect(readReport(store)).toBeNull();
    expect(readSession(store)).toBeNull(); // the view of a forgotten map is useless too
  });

  it('says no to a packed map bigger than storage', () => {
    const store = memoryStore();
    const huge = 'x'.repeat(MAX_REPORT_CHARS + 1);
    expect(
      writeReport(
        { report: 'big.cr#1', name: 'big.cr', turn: 1, savedAt: 1, data: huge },
        store,
      ),
    ).toBe('too-large');
    expect(readReport(store)).toBeNull();
    expect(MAX_REPORT_BYTES).toBeGreaterThan(MAX_REPORT_CHARS); // the raw ceiling comes before packing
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
    expect(readSession(hostile)).toBeNull();
    expect(readReport(hostile)).toBeNull();
    expect(
      writeSession(
        {
          report: 'a.cr#1',
          name: 'a.cr',
          plane: 0,
          scale: 1,
          offsetX: 0,
          offsetY: 0,
        },
        hostile,
      ),
    ).toBeUndefined();
    expect(
      writeReport(
        { report: 'a.cr#1', name: 'a.cr', turn: 1, savedAt: 1, data: 'eNp=' },
        hostile,
      ),
    ).toBe('failed');
    expect(() => clearReport(hostile)).not.toThrow();
  });
});

describe('typed-in island names', () => {
  it('comes back for the same report', () => {
    const store = memoryStore();
    saveIslandName('Weltkarte.cr#1430', '0|-46,-9', 'Hulrid', store);
    expect(readIslandNames('Weltkarte.cr#1430', store)).toEqual(
      new Map([['0|-46,-9', 'Hulrid']]),
    );
  });

  it('another report clears them for good', () => {
    const store = memoryStore();
    saveIslandName('Weltkarte.cr#1430', '0|-46,-9', 'Hulrid', store);
    expect(readIslandNames('Andune.cr#1237', store)).toEqual(new Map());
    expect(store.has('portolan.island-names.v2')).toBe(false);
    // and they do not surface again when the first report is opened a second time
    expect(readIslandNames('Weltkarte.cr#1430', store)).toEqual(new Map());
  });

  it('an empty name hands the island back to its report', () => {
    const store = memoryStore();
    saveIslandName('r#1', '0,0,0', 'Neu', store);
    saveIslandName('r#1', '0,0,0', '   ', store);
    expect(readIslandNames('r#1', store)).toEqual(new Map());
    expect(store.has('portolan.island-names.v2')).toBe(false);
  });

  it('clearIslandNames forgets them', () => {
    const store = memoryStore();
    saveIslandName('r#1', '0,0,0', 'Neu', store);
    clearIslandNames(store);
    expect(readIslandNames('r#1', store)).toEqual(new Map());
    expect(() => clearIslandNames(undefined)).not.toThrow();
  });

  it('reads as empty when nothing or nothing usable is stored', () => {
    expect(readIslandNames('r#1', memoryStore())).toEqual(new Map());
    expect(readIslandNames('r#1', undefined)).toEqual(new Map());

    const broken = memoryStore();
    broken.setItem('portolan.island-names.v2', 'not json');
    expect(readIslandNames('r#1', broken)).toEqual(new Map());

    const hostile: FlagStore = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readIslandNames('r#1', hostile)).toEqual(new Map());
    expect(() => saveIslandName('r#1', '0,0,0', 'Neu', hostile)).not.toThrow();
    expect(() => clearIslandNames(hostile)).not.toThrow();
  });
});
