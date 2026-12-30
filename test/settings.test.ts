import 'fake-indexeddb/auto'; // Node hat kein indexedDB; idb-keyval braucht es global
import { describe, expect, it } from 'vitest';
import { packReport } from '../src/cr/persist.ts';
import { MAX_FREE_CELLS } from '../src/render/zones.ts';
import {
  clearIslandNames,
  clearReport,
  clearSession,
  DEFAULT_VIEW,
  deleteReport,
  type FlagStore,
  listReports,
  MAX_REPORT_BYTES,
  readIslandNames,
  readPins,
  readReport,
  readSession,
  readStoredReport,
  readUserZones,
  readView,
  saveIslandName,
  savePins,
  saveUserZones,
  touchReport,
  writeReport,
  writeSession,
  writeView,
} from '../src/settings.ts';

/** IndexedDB ist pro Testdatei eine DB: jeden Report-Test mit einer leeren Platte starten. */
async function emptyPlate(): Promise<Map<string, string> & FlagStore> {
  const store = memoryStore();
  await clearReport(store);
  return store;
}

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
  it('starts from the defaults when nothing is stored', () => {
    expect(readView(memoryStore())).toEqual(DEFAULT_VIEW);
    expect(readView(undefined)).toEqual(DEFAULT_VIEW);
  });

  it('round-trips what the checkboxes and the folded panels decided', () => {
    const store = memoryStore();
    writeView(
      {
        style: 'chart',
        whirls: false,
        islands: true,
        highlight: false,
        terrainOpen: false,
        minimapOpen: true,
        exportOpen: false,
        reportOpen: false,
        regionOpen: true,
        islandOpen: false,
        sidebarOpen: false,
        deepOcean: false,
        regionNames: false,
        coords: false,
        coastalHighlight: true,
        harbors: false,
        ships: true,
        landing: false,
        ruler: true,
        cartouche: true,
        lighthouseRadius: true,
        userZones: false,
        userPins: false,
        territories: false,
      },
      store,
    );
    expect(readView(store)).toEqual({
      style: 'chart',
      whirls: false,
      islands: true,
      highlight: false,
      terrainOpen: false,
      minimapOpen: true,
      exportOpen: false,
      reportOpen: false,
      regionOpen: true,
      islandOpen: false,
      sidebarOpen: false,
      deepOcean: false,
      regionNames: false,
      coords: false,
      coastalHighlight: true,
      harbors: false,
      ships: true,
      landing: false,
      lighthouseRadius: true,
      ruler: true,
      cartouche: true,
      userZones: false,
      userPins: false,
      territories: false,
    });
  });

  it('falls back to the defaults for unreadable or partial data', () => {
    const broken = memoryStore();
    broken.setItem('portolan.view.v1', 'not json');
    expect(readView(broken)).toEqual(DEFAULT_VIEW);

    const partial = memoryStore();
    partial.setItem('portolan.view.v1', JSON.stringify({ islands: false }));
    expect(readView(partial)).toEqual({ ...DEFAULT_VIEW, islands: false });

    const wrongTypes = memoryStore();
    wrongTypes.setItem(
      'portolan.view.v1',
      JSON.stringify({ style: 'neon', tiles: 'no', highlight: 1 }),
    );
    expect(readView(wrongTypes)).toEqual(DEFAULT_VIEW);
  });

  it('turns the old Terrain-Bilder checkbox into a map style', () => {
    const styleFor = (stored: object): string => {
      const store = memoryStore();
      store.setItem('portolan.view.v1', JSON.stringify(stored));
      return readView(store).style;
    };
    expect(styleFor({ tiles: false })).toBe('plain');
    expect(styleFor({ tiles: true })).toBe('classic');
    expect(styleFor({ style: 'chart', tiles: false })).toBe('chart');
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
  it('has nothing to restore when nothing is stored', async () => {
    expect(readSession(memoryStore())).toBeNull();
    expect(readSession(undefined)).toBeNull();
    expect(await readReport(await emptyPlate())).toBeNull();
    expect(await readReport(undefined)).toBeNull();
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

  it('clearSession vergisst die Ansicht — der Neustart bleibt leer', () => {
    const store = memoryStore();
    writeSession(
      {
        report: 'OCR.cr#1430',
        name: 'OCR.cr',
        plane: 0,
        scale: 1,
        offsetX: 0,
        offsetY: 0,
      },
      store,
    );
    clearSession(store);
    expect(readSession(store)).toBeNull();
    clearSession(undefined); // keine Store: nichts zu vergessen, kein Wurf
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

  it('round-trips the selection, and drops a malformed one', () => {
    const store = memoryStore();
    const session = {
      report: 'OCR.cr#1430',
      name: 'OCR.cr',
      plane: 1,
      scale: 0.34,
      offsetX: 0,
      offsetY: 0,
      sel: { x: -3, y: 7, plane: 0 },
    };
    writeSession(session, store);
    expect(readSession(store)).toEqual(session);

    const junk = memoryStore();
    junk.setItem(
      'portolan.session.v1',
      JSON.stringify({ ...session, sel: { x: 'hier', y: 7, plane: 0 } }),
    );
    const back = readSession(junk);
    expect(back).not.toBeNull();
    expect(back && 'sel' in back).toBe(false);
  });

  it('round-trips the answer stack, and drops malformed entries', () => {
    const base = {
      report: 'OCR.cr#1430',
      name: 'OCR.cr',
      plane: 1,
      scale: 0.34,
      offsetX: 0,
      offsetY: 0,
    };
    const store = memoryStore();
    const session = {
      ...base,
      ansStack: [
        { line: '1+2', value: 3 },
        { line: 'route o o', value: 2 },
      ],
    };
    writeSession(session, store);
    expect(readSession(store)).toEqual(session);

    // a malformed entry says nothing: it is dropped, the rest travels
    const junk = memoryStore();
    junk.setItem(
      'portolan.session.v1',
      JSON.stringify({
        ...session,
        ansStack: [
          { line: '1+2', value: 3 },
          { line: '2+2' }, // ohne Wert
          { value: 9 }, // ohne Zeile
          { line: '', value: 1 }, // leere Zeile
        ],
      }),
    );
    const back = readSession(junk);
    expect(back?.ansStack).toEqual([{ line: '1+2', value: 3 }]);

    // an empty (or non-array) stack is no stack at all
    const empty = memoryStore();
    empty.setItem(
      'portolan.session.v1',
      JSON.stringify({ ...session, ansStack: [] }),
    );
    const backEmpty = readSession(empty);
    expect(backEmpty).not.toBeNull();
    expect(backEmpty && 'ansStack' in backEmpty).toBe(false);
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

  it('keeps a report and reads it back whole', async () => {
    const store = await emptyPlate();
    const bytes = Uint8Array.from([1, 2, 3, 250, 0, 65]);
    expect(
      await writeReport({
        report: 'a.cr#7',
        name: 'a.cr',
        turn: 7,
        savedAt: 1234,
        binary: null,
        data: bytes,
      }),
    ).toBe('stored');
    const back = await readReport(store);
    expect(back).not.toBeNull();
    expect(back!.report).toBe('a.cr#7');
    expect(back!.name).toBe('a.cr');
    expect(back!.turn).toBe(7);
    expect(back!.savedAt).toBe(1234);
    expect(back!.binary).toBeNull();
    expect(back!.data).toEqual(bytes); // deflated in, inflated back out: the very bytes

    // dieselbe Karte antwortet auch über ihre Id — der Umschalt-Weg des Popovers
    const single = await readStoredReport('a.cr#7');
    expect(single?.data).toEqual(bytes);

    await clearReport(store);
    expect(await readReport(store)).toBeNull();
    expect(await listReports(store)).toEqual([]);
  });

  it('lists the library, most recently opened first', async () => {
    const store = await emptyPlate();
    await writeReport({
      report: 'a.cr#7',
      name: 'a.cr',
      turn: 7,
      savedAt: 100,
      binary: null,
      data: Uint8Array.from([1, 2, 3]),
    });
    await writeReport({
      report: 'b.cr#2',
      name: 'b.cr',
      turn: 2,
      savedAt: 200,
      binary: null,
      data: Uint8Array.from([4, 5]),
      regions: 4,
    });
    let entries = await listReports(store);
    expect(entries.map((e) => e.report)).toEqual(['b.cr#2', 'a.cr#7']);
    expect(entries[0]!.name).toBe('b.cr');
    expect(entries[0]!.size).toBe(2);
    // die Zeile des Popovers liest Regionzahl und Runde aus dem Eintrag
    expect(entries[0]!.turn).toBe(2);
    expect(entries[0]!.regions).toBe(4);
    expect(entries[1]!.regions).toBeNull(); // ohne Regionzahl bleibt die Zeile gültig

    // opened maps go to the front of the line, and re-saving keeps them there
    await touchReport('a.cr#7');
    entries = await listReports(store);
    expect(entries.map((e) => e.report)).toEqual(['a.cr#7', 'b.cr#2']);
    await writeReport({
      report: 'b.cr#2',
      name: 'b.cr',
      turn: 2,
      savedAt: 300,
      binary: null,
      data: Uint8Array.from([4, 5]),
    });
    expect((await listReports(store)).map((e) => e.report)).toEqual([
      'a.cr#7',
      'b.cr#2',
    ]);
  });

  it('deletes one map and keeps the others', async () => {
    const store = await emptyPlate();
    for (const [report, name] of [
      ['a.cr#7', 'a.cr'],
      ['b.cr#2', 'b.cr'],
    ] as const) {
      await writeReport({
        report,
        name,
        turn: 0,
        savedAt: 1,
        binary: null,
        data: Uint8Array.from([9]),
      });
    }
    await deleteReport('a.cr#7');
    expect((await listReports(store)).map((e) => e.report)).toEqual(['b.cr#2']);
    expect(await readStoredReport('a.cr#7')).toBeNull();
    expect((await readStoredReport('b.cr#2'))?.name).toBe('b.cr');
  });

  it('keeps the binary map beside the report bytes', async () => {
    const store = await emptyPlate();
    const bytes = Uint8Array.from([9, 8, 7]);
    const binary = Uint8Array.from([80, 79, 82, 77, 1]); // 'PORM' + version, as stored
    expect(
      await writeReport({
        report: 'b.cr#2',
        name: 'b.cr',
        turn: 2,
        savedAt: 5,
        binary,
        data: bytes,
      }),
    ).toBe('stored');
    const back = await readReport(store);
    expect(back!.binary).toEqual(binary);
    expect(back!.data).toEqual(bytes);
  });

  it('moves a v2 report over once, without a binary', async () => {
    const store = await emptyPlate();
    const bytes = Uint8Array.from([4, 5, 6]);
    // write it the way v2 did: the record straight into the old key
    const { set } = await import('idb-keyval');
    await set('portolan.report.v2', {
      report: 'old.cr#3',
      name: 'old.cr',
      turn: 3,
      savedAt: 99,
      data: bytes,
    });

    const migrated = await readReport(store);
    expect(migrated).not.toBeNull();
    expect(migrated!.report).toBe('old.cr#3');
    expect(migrated!.binary).toBeNull(); // the first visit parses text; the save then adds one
    expect(migrated!.data).toEqual(bytes);

    // second visit: the library answers, the v2 key is gone
    expect((await readReport(store))?.report).toBe('old.cr#3');
    expect((await listReports(store)).map((e) => e.report)).toEqual([
      'old.cr#3',
    ]);
    const { get } = await import('idb-keyval');
    expect(await get('portolan.report.v2')).toBeUndefined();
  });

  it('moves a v1 report out of localStorage once', async () => {
    const store = await emptyPlate();
    const bytes = Uint8Array.from([9, 8, 7, 1, 2, 3]);
    store.setItem(
      'portolan.report.v1',
      JSON.stringify({
        report: 'old.cr#3',
        name: 'old.cr',
        turn: 3,
        savedAt: 99,
        data: await packReport(bytes),
      }),
    );

    const migrated = await readReport(store);
    expect(migrated).not.toBeNull();
    expect(migrated!.report).toBe('old.cr#3');
    expect(migrated!.binary).toBeNull();
    expect(migrated!.data).toEqual(bytes);
    expect(store.has('portolan.report.v1')).toBe(false); // the legacy key is gone

    // second visit: the library answers, the store is not even asked
    const blank = memoryStore();
    expect((await readReport(blank))?.report).toBe('old.cr#3');
    expect((await listReports(blank)).map((e) => e.report)).toEqual([
      'old.cr#3',
    ]);
    await clearReport(blank);
  });

  it('says no to a map bigger than the ceiling', async () => {
    const store = await emptyPlate();
    const huge = new Uint8Array(MAX_REPORT_BYTES + 1);
    expect(
      await writeReport({
        report: 'big.cr#1',
        name: 'big.cr',
        turn: 1,
        savedAt: 1,
        binary: null,
        data: huge,
      }),
    ).toBe('too-large');
    expect(await readReport(store)).toBeNull();
    expect(await listReports(store)).toEqual([]);
  });

  it('survives a store that refuses to answer', async () => {
    const hostile: FlagStore = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readSession(hostile)).toBeNull();
    expect(await readReport(hostile)).toBeNull();
    expect(await listReports(hostile)).toEqual([]);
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
    await expect(clearReport(hostile)).resolves.toBeUndefined();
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

  it('names of another report sit beside them', () => {
    const store = memoryStore();
    saveIslandName('Weltkarte.cr#1430', '0|-46,-9', 'Hulrid', store);
    saveIslandName('Andune.cr#1237', '0,0,0', 'Aldoran', store);
    expect(readIslandNames('Andune.cr#1237', store)).toEqual(
      new Map([['0,0,0', 'Aldoran']]),
    );
    // switching away and back keeps both: the book holds every map's page
    expect(readIslandNames('Weltkarte.cr#1430', store)).toEqual(
      new Map([['0|-46,-9', 'Hulrid']]),
    );
  });

  it('an empty name hands the island back to its report', () => {
    const store = memoryStore();
    saveIslandName('r#1', '0,0,0', 'Neu', store);
    saveIslandName('r#1', '0,0,0', '   ', store);
    expect(readIslandNames('r#1', store)).toEqual(new Map());
    expect(store.has('portolan.island-names.v3')).toBe(false);
  });

  it('clearIslandNames forgets one map only', () => {
    const store = memoryStore();
    saveIslandName('r#1', '0,0,0', 'Neu', store);
    saveIslandName('r#2', '0,0,0', 'Alte', store);
    clearIslandNames('r#1', store);
    expect(readIslandNames('r#1', store)).toEqual(new Map());
    expect(readIslandNames('r#2', store)).toEqual(new Map([['0,0,0', 'Alte']]));
    expect(() => clearIslandNames('r#1', undefined)).not.toThrow();
  });

  it('moves a v2 name set into the book once', () => {
    const store = memoryStore();
    store.setItem(
      'portolan.island-names.v2',
      JSON.stringify({ report: 'r#1', names: { '0,0,0': 'Neu' } }),
    );
    expect(readIslandNames('r#1', store)).toEqual(new Map([['0,0,0', 'Neu']]));
    expect(store.has('portolan.island-names.v2')).toBe(false);
    // the migrated page answers again
    expect(readIslandNames('r#1', store)).toEqual(new Map([['0,0,0', 'Neu']]));
  });

  it('reads as empty when nothing or nothing usable is stored', () => {
    expect(readIslandNames('r#1', memoryStore())).toEqual(new Map());
    expect(readIslandNames('r#1', undefined)).toEqual(new Map());

    const broken = memoryStore();
    broken.setItem('portolan.island-names.v3', 'not json');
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
    expect(() => clearIslandNames('r#1', hostile)).not.toThrow();
  });
});

describe('user zones', () => {
  const disk = (id: string, plane: number, radius: number) => ({
    id,
    plane,
    color: 'red' as const,
    shape: { kind: 'disk' as const, center: { x: 3, y: -2 }, radius },
    label: '',
  });
  const free = (id: string, plane: number, cells: [number, number][]) => ({
    id,
    plane,
    color: 'red' as const,
    shape: { kind: 'free' as const, cells },
    label: '',
  });

  it('come back for the same report', () => {
    const store = memoryStore();
    saveUserZones([disk('z1', 0, 4)], 'r#1', store);
    expect(readUserZones('r#1', store)).toEqual([disk('z1', 0, 4)]);
  });

  it('zones of another report sit beside them', () => {
    const store = memoryStore();
    saveUserZones([disk('z1', 0, 4)], 'r#1', store);
    saveUserZones([{ ...disk('z2', 1, 2), color: 'blue' }], 'r#2', store);
    expect(readUserZones('r#2', store)).toEqual([
      { ...disk('z2', 1, 2), color: 'blue' },
    ]);
    expect(readUserZones('r#1', store)).toEqual([disk('z1', 0, 4)]);
  });

  it('an empty list removes the entry', () => {
    const store = memoryStore();
    saveUserZones([disk('z1', 0, 4)], 'r#1', store);
    saveUserZones([], 'r#1', store);
    expect(readUserZones('r#1', store)).toEqual([]);
    expect(store.has('portolan.user-zones.v1')).toBe(false);
  });

  it('keeps the hidden flag of a zone', () => {
    const store = memoryStore();
    saveUserZones([{ ...disk('z1', 0, 4), hidden: true }], 'r#1', store);
    expect(readUserZones('r#1', store)).toEqual([
      { ...disk('z1', 0, 4), hidden: true },
    ]);
  });

  it('keeps the caption of a zone', () => {
    const store = memoryStore();
    saveUserZones(
      [{ ...disk('z1', 0, 4), label: 'Leuchtfeuer' }],
      'r#1',
      store,
    );
    expect(readUserZones('r#1', store)).toEqual([
      { ...disk('z1', 0, 4), label: 'Leuchtfeuer' },
    ]);
  });

  it('free-form zones come back with their cells', () => {
    const store = memoryStore();
    const cells: [number, number][] = [
      [0, 0],
      [1, 0],
      [1, 1],
    ];
    saveUserZones([free('z1', 0, cells)], 'r#1', store);
    expect(readUserZones('r#1', store)).toEqual([free('z1', 0, cells)]);
  });

  it('trims a stored free zone to MAX_FREE_CELLS on read', () => {
    const store = memoryStore();
    const cells: [number, number][] = Array.from(
      { length: MAX_FREE_CELLS + 10 },
      (_, i) => [i, 0] as [number, number],
    );
    store.setItem(
      'portolan.user-zones.v1',
      JSON.stringify({ 'r#1': [free('z1', 0, cells)] }),
    );
    const [zone] = readUserZones('r#1', store);
    const readCells = zone?.shape.kind === 'free' ? zone.shape.cells : [];
    expect(readCells).toHaveLength(MAX_FREE_CELLS);
  });

  it('drops malformed entries and clamps an over-long radius', () => {
    const store = memoryStore();
    store.setItem(
      'portolan.user-zones.v1',
      JSON.stringify({
        'r#1': [
          disk('z1', 0, 4),
          { ...disk('z2', 0, 3), color: 'rainbow' }, // unknown palette colour
          disk('z3', 0, 99), // radius clamps into the palette's cap
          { id: 'z4', plane: 0.5, color: 'red' }, // plane must be a whole hex
          'junk',
          { ...disk('z5', 0, 2), label: 'c'.repeat(70) }, // caption clamps to 60
          { ...disk('z6', 0, 2), label: 42 }, // a non-string caption reads empty
        ],
      }),
    );
    expect(readUserZones('r#1', store)).toEqual([
      disk('z1', 0, 4),
      { ...disk('z3', 0, 10) },
      { ...disk('z5', 0, 2), label: 'c'.repeat(60) },
      disk('z6', 0, 2),
    ]);
  });

  it('reads as empty when nothing or nothing usable is stored', () => {
    expect(readUserZones('r#1', memoryStore())).toEqual([]);
    expect(readUserZones('r#1', undefined)).toEqual([]);

    const broken = memoryStore();
    broken.setItem('portolan.user-zones.v1', 'not json');
    expect(readUserZones('r#1', broken)).toEqual([]);

    const hostile: FlagStore = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readUserZones('r#1', hostile)).toEqual([]);
    expect(() =>
      saveUserZones([disk('z1', 0, 4)], 'r#1', hostile),
    ).not.toThrow();
  });
});

describe('user pins', () => {
  const pin = (id: string, plane: number, x = 3, y = -2) => ({
    id,
    plane,
    color: 'red' as const,
    x,
    y,
    label: 'Fähre',
  });

  it('come back for the same report', () => {
    const store = memoryStore();
    savePins([pin('p1', 0)], 'r#1', store);
    expect(readPins('r#1', store)).toEqual([pin('p1', 0)]);
  });

  it('pins of another report sit beside them', () => {
    const store = memoryStore();
    savePins([pin('p1', 0)], 'r#1', store);
    savePins([{ ...pin('p2', 1), color: 'blue' }], 'r#2', store);
    expect(readPins('r#2', store)).toEqual([
      { ...pin('p2', 1), color: 'blue' },
    ]);
    expect(readPins('r#1', store)).toEqual([pin('p1', 0)]);
  });

  it('an empty list removes the entry', () => {
    const store = memoryStore();
    savePins([pin('p1', 0)], 'r#1', store);
    savePins([], 'r#1', store);
    expect(readPins('r#1', store)).toEqual([]);
    expect(store.has('portolan.user-pins.v1')).toBe(false);
  });

  it('keeps the hidden flag of a pin', () => {
    const store = memoryStore();
    savePins([{ ...pin('p1', 0), hidden: true }], 'r#1', store);
    expect(readPins('r#1', store)).toEqual([{ ...pin('p1', 0), hidden: true }]);
  });

  it('drops malformed entries and clamps an over-long caption', () => {
    const store = memoryStore();
    store.setItem(
      'portolan.user-pins.v1',
      JSON.stringify({
        'r#1': [
          pin('p1', 0),
          { ...pin('p2', 0), color: 'rainbow' }, // unknown palette colour
          { ...pin('p3', 0), x: 2.5 }, // hex coordinates must be whole
          { ...pin('p4', 0), label: 'c'.repeat(70) }, // caption clamps to 60
          { id: '', plane: 0, color: 'red', x: 0, y: 0, label: '' }, // empty id
          'junk',
        ],
      }),
    );
    expect(readPins('r#1', store)).toEqual([
      pin('p1', 0),
      { ...pin('p4', 0), label: 'c'.repeat(60) },
    ]);
  });

  it('reads as empty when nothing or nothing usable is stored', () => {
    expect(readPins('r#1', memoryStore())).toEqual([]);
    expect(readPins('r#1', undefined)).toEqual([]);

    const broken = memoryStore();
    broken.setItem('portolan.user-pins.v1', 'not json');
    expect(readPins('r#1', broken)).toEqual([]);

    const hostile: FlagStore = {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(readPins('r#1', hostile)).toEqual([]);
    expect(() => savePins([pin('p1', 0)], 'r#1', hostile)).not.toThrow();
  });
});
