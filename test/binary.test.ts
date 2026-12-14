import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BINARY_FORMAT_VERSION,
  decodeMap,
  encodeMap,
} from '../src/cr/binary.ts';
import { decodeCr } from '../src/cr/decode.ts';
import { type CrSummary, parseCr } from '../src/cr/parse.ts';

function summary(): CrSummary {
  return {
    charset: 'iso-8859-15',
    game: 'Eressea',
    turn: 1474,
    regions: [
      {
        x: 0,
        y: 0,
        plane: 0,
        terrain: 'ocean',
        shipTravel: true,
        lighthouses: [{ size: 10 }, { size: 302_809 }],
        ships: [
          {
            typ: 'Karavelle',
            anzahl: 777,
            name: 'Stolz',
            kueste: 5,
            schaden: 17,
            groesse: 250,
            capacity: 3000,
            cargo: 1200,
            speed: 7,
            kapitaen: '2941',
            partei: '1',
          },
          { typ: 'Boot', anzahl: 1 },
        ],
      },
      {
        x: -275,
        y: 516,
        plane: 0,
        terrain: 'plains',
        name: 'Hulrid',
        tags: { Bauern: 6000, Silber: 250 },
      },
      { x: 8761, y: -3634, plane: 59_034_966, terrain: 'fog' }, // OCR fog plane
      {
        x: 3,
        y: 4,
        plane: 1,
        terrain: 'unknown',
        terrainRaw: 'Sonderfall',
        name: 'Wüste ß ✅',
        island: 'Nebelland',
        id: '1634833622',
        harbor: { size: 25 },
        tags: { Bäume: 12 }, // a tag key with an umlaut
      },
    ],
    planes: [0, 1, 59_034_966],
    blockCounts: { VERSION: 1, REGION: 4, UNIT: 12 },
    regionsWithoutTerrain: 1,
  };
}

describe('the binary map form', () => {
  it('round-trips a summary with every field set', () => {
    const s = summary();
    const bytes = encodeMap(s);
    expect(bytes).not.toBeNull();
    expect(decodeMap(bytes!)).toEqual(s);
  });

  it('round-trips a summary without the optional header fields', () => {
    const s: CrSummary = {
      charset: 'utf-8',
      regions: [],
      planes: [0],
      blockCounts: { REGION: 0 },
      regionsWithoutTerrain: 0,
    };
    expect(decodeMap(encodeMap(s)!)).toEqual(s);
  });

  it('says null instead of squeezing what does not fit', () => {
    expect(
      encodeMap({
        ...summary(),
        regions: [{ x: 40_000, y: 0, plane: 0, terrain: 'ocean' }],
      }),
    ).toBeNull(); // x outside i16
    expect(
      encodeMap({
        ...summary(),
        regions: [{ x: 0, y: 0, plane: 2_147_483_648, terrain: 'ocean' }],
      }),
    ).toBeNull(); // plane outside i32
    expect(encodeMap({ ...summary(), turn: -1 })).toBeNull(); // a turn the layout cannot carry
    expect(
      encodeMap({
        ...summary(),
        regions: [
          {
            x: 0,
            y: 0,
            plane: 0,
            terrain: 'ocean',
            tags: { Boom: 2_147_483_648 },
          },
        ],
      }),
    ).toBeNull(); // a calculator tag outside i32
  });

  it('leaves a region without calculator tags tagless', () => {
    const s = summary();
    s.regions[2]!.tags = {}; // empty stays out of the layout
    const bytes = encodeMap(s);
    expect(bytes).not.toBeNull();
    const decoded = decodeMap(bytes!);
    expect(decoded?.regions[1]?.tags).toEqual({ Bauern: 6000, Silber: 250 });
    expect(decoded?.regions[2]?.tags).toBeUndefined();
    // everything else survived the round trip
    expect(decoded?.regions[0]).toEqual(s.regions[0]);
    expect(decoded?.regions[3]).toEqual(s.regions[3]);
  });

  it('says null to anything it cannot read whole', () => {
    const bytes = encodeMap(summary())!;
    expect(decodeMap(new Uint8Array())).toBeNull();
    expect(decodeMap(Uint8Array.from([1, 2, 3, 4, 5]))).toBeNull(); // no magic

    const wrongVersion = bytes.slice(0);
    wrongVersion[4] = BINARY_FORMAT_VERSION + 1;
    expect(decodeMap(wrongVersion)).toBeNull();

    // every truncation loses the tail it needs
    for (let cut = 1; cut < bytes.length; cut += 7) {
      expect(decodeMap(bytes.slice(0, cut))).toBeNull();
    }
  });
});

/**
 * Real reports, deliberately not in git. The round-trip must give back the very
 * summary the text parser produced — including the OCR fog plane 59034966 — and
 * the binary must be smaller than the report text it stands in for.
 */
describe('real reports in test/fixtures/real', () => {
  const dir = fileURLToPath(new URL('./fixtures/real/', import.meta.url));
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.cr'))
        .sort((a, b) => a.localeCompare(b))
    : [];

  it.skipIf(files.length === 0)(
    'round-trips each one through the binary',
    () => {
      for (const file of files) {
        const buffer = readFileSync(join(dir, file));
        const decoded = decodeCr(
          buffer.buffer.slice(
            buffer.byteOffset,
            buffer.byteOffset + buffer.byteLength,
          ) as ArrayBuffer,
        );
        const summary = parseCr(decoded.text, decoded.charset);
        const bytes = encodeMap(summary);
        expect(bytes, file).not.toBeNull();
        expect(decodeMap(bytes!), file).toEqual(summary);
        expect(bytes!.length, file).lessThan(buffer.length);
      }
    },
    // 27 MB of real reports through decodeCr + parseCr + encodeMap + decodeMap;
    // alone it runs ~4.4 s, but under the parallel workers it needs headroom
    30000,
  );
});
