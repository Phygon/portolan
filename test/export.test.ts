import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { decodeCr } from '../src/cr/decode.ts';
import { type InselPatch, patchInselNames } from '../src/cr/export-cr.ts';
import { parseCr } from '../src/cr/parse.ts';
import {
  buildReportExport,
  exportFilename,
  patchesForRenames,
  type ReportExport,
} from '../src/export/export.ts';
import {
  EXPORT_MAX_HEX_PX,
  EXPORT_MAX_PIXELS,
  EXPORT_MAX_SIDE,
  exportWindow,
  NATIVE_HEX_PX,
  rowsInWindow,
} from '../src/render/export-image.ts';
import { boundsOf, ROW_STEP_Y } from '../src/render/hex.ts';
import { cellId, islandKey, resolveIslands } from '../src/render/islands.ts';

const tiny = readFileSync(
  new URL('./fixtures/tiny.cr', import.meta.url),
  'utf-8',
).replace(/\r\n/g, '\n');

/** Every land hex of the tiny fixture's plane 0; the patch says which plane. */
const plane0Land: { x: number; y: number }[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: -1 },
  { x: -1, y: 2 },
  { x: 3, y: 7 },
];

const patch: InselPatch = { plane: 0, cells: plane0Land, name: 'Hulrid' };

/** Lines that are not an `Insel` tag: what a patch must leave alone. */
const withoutInsel = (text: string): string[] =>
  text.split('\n').filter((line) => !/;Insel$/.test(line));

describe('patchInselNames', () => {
  it('writes one Insel tag into every REGION block of the patch plane', () => {
    const out = patchInselNames(tiny, [patch]).text;

    const tags = out.split('\n').filter((line) => /;Insel$/.test(line));
    expect(tags).toEqual([
      '"Hulrid";Insel',
      '"Hulrid";Insel',
      '"Hulrid";Insel',
      '"Hulrid";Insel',
      '"Hulrid";Insel',
    ]);
    expect(out).not.toContain('"Insel Test";Insel'); // the name that was there is replaced
    expect(out).not.toContain('"Untergrund";Insel'); // plane 7 stays as it was
    expect(withoutInsel(out)).toEqual(withoutInsel(tiny));
  });

  it('changes nothing when there is nothing to patch', () => {
    const out = patchInselNames(tiny, []);
    expect(out.text).toBe(tiny);
    expect(out.written).toBe(0);
  });

  it('counts a patch whose plane has no region blocks as skipped', () => {
    const out = patchInselNames(tiny, [
      { plane: 9, cells: plane0Land, name: 'Nirgendwo' },
    ]);
    expect(out.text).toBe(tiny);
    expect(out.written).toBe(0);
    expect(out.skipped).toBe(1);
  });

  it('leaves other blocks, comments and trailing comments alone', () => {
    const out = patchInselNames(tiny, [patch]).text;
    expect(out).toContain('UNIT 100');
    expect(out).toContain('"Soldat";Name'); // the UNIT block is untouched
    expect(out).toContain('; A comment line must be ignored.');
    expect(out).toContain('REGION 3 7 ; trailing comment on a header line');
    expect(out).toContain('"Hex";Koordinaten');
  });

  it('keeps CR LF line endings', () => {
    const crlf = tiny.replace(/\n/g, '\r\n');
    const out = patchInselNames(crlf, [patch]).text;
    expect(out).toContain('"Hulrid";Insel\r\n');
    expect(
      out.split('\r\n').filter((line) => /;Insel$/.test(line)),
    ).toHaveLength(5);
    expect(out.replace(/\r\n/g, '\n')).toBe(
      patchInselNames(tiny, [patch]).text,
    );
  });

  it('drops characters a quoted value cannot hold', () => {
    const out = patchInselNames(tiny, [
      { ...patch, name: 'Insel "A"\nB' },
    ]).text;
    expect(out).toContain('"Insel AB";Insel');
    expect(withoutInsel(out)).toEqual(withoutInsel(tiny)); // no line was split
  });

  it('counts what was written and what had no region block', () => {
    const out = patchInselNames(tiny, [
      patch,
      { plane: 4, cells: [{ x: 0, y: 0 }], name: 'Nichts' }, // a plane this fixture has no blocks for
    ]);
    expect(out.text).toContain('"Hulrid";Insel');
    expect(out.text).not.toContain('Nichts');
    expect(out.written).toBe(5);
    expect(out.skipped).toBe(1);
  });
});

describe('buildReportExport', () => {
  it('writes the file back in the encoding it came in', async () => {
    const out = await buildReportExport(
      new TextEncoder().encode(tiny),
      [patch],
      'tiny-portolan.cr',
    );
    expect(out.charset).toBe('utf-8');
    expect(out.filename).toBe('tiny-portolan.cr');
    expect(out.written).toBe(5);
    expect(out.skipped).toBe(0);
    expect(out.replaced).toBe(0);

    const again = decodeCr(await bytesOf(out));
    expect(again.charset).toBe('utf-8');
    expect(again.bom).toBe(false);
    expect(again.text).toBe(patchInselNames(tiny, [patch]).text);
  });

  it('keeps a byte-order mark', async () => {
    const source = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode(tiny),
    ]);
    const out = await buildReportExport(source, [patch], 'tiny.cr');
    const bytes = await bytesOf(out);
    expect(bytes.subarray(0, 3)).toEqual(new Uint8Array([0xef, 0xbb, 0xbf]));
    expect(decodeCr(bytes).bom).toBe(true);
    expect(out.replaced).toBe(0);
  });

  it('keeps a latin-1 report byte-identical apart from the patched tags', async () => {
    const latin = `VERSION 69\n"Eressea";charset\n1474;Runde\n\nREGION 1 -1\n"W\xfcste";Terrain\n`;
    const bytes = new Uint8Array([...latin].map((ch) => ch.codePointAt(0)!));
    const decoded = decodeCr(bytes);
    expect(decoded.charset).toBe('iso-8859-15');

    const out = buildReportExport(
      bytes,
      [{ plane: 0, cells: [{ x: 1, y: -1 }], name: 'Salix' }],
      'k.cr',
    );
    const written = new TextDecoder('iso-8859-15').decode(
      await out.blob.arrayBuffer(),
    );
    expect(written).toContain('"Wüste";Terrain');
    expect(written).toContain('"Salix";Insel');
    expect(out.replaced).toBe(0);
  });

  it('counts characters the report encoding cannot hold', async () => {
    const out = await buildReportExport(
      latinBytes(
        `VERSION 69\n"Eressea";charset\n\nREGION 0 0\n"Ebene";Terrain\n`,
      ),
      [{ plane: 0, cells: [{ x: 0, y: 0 }], name: 'Insel 中' }],
      'k.cr',
    );
    expect(out.charset).toBe('iso-8859-15');
    expect(out.replaced).toBe(1);
    expect(out.written).toBe(1);
  });
});

describe('patchesForRenames', () => {
  const summary = parseCr(tiny, 'utf-8');

  it('finds the landmass a stored key belongs to and writes one tag', () => {
    const islands = resolveIslands(summary.regions);
    const land = islands.landmasses[0]!;
    const renames = new Map([[islandKey(land.cells), 'Hulrid']]);

    const patches = patchesForRenames(summary.regions, renames);
    expect(patches).toHaveLength(1);
    expect(patches[0]!.name).toBe('Hulrid');
    expect(patches[0]!.plane).toBe(0);
    expect(patches[0]!.cells).toEqual(land.cells.filter((r) => r.island));
  });

  it('takes the tags out for a removed name', () => {
    const land = resolveIslands(summary.regions).landmasses[0]!;
    const renames = new Map([
      [islandKey(land.cells), { name: '', was: [land.reported!] }],
    ]);

    const out = patchInselNames(
      tiny,
      patchesForRenames(summary.regions, renames),
    );
    const back = resolveIslands(parseCr(out.text, 'utf-8').regions);
    expect(back.landmasses[0]!.name).toBeUndefined();
  });

  it('drops a rename whose anchor hex is not land in this report', () => {
    const patches = patchesForRenames(
      summary.regions,
      new Map([['1,0,0', 'Ozean-Insel']]),
    );
    expect(patches).toEqual([]);
  });

  it('ignores a key it cannot read', () => {
    expect(
      patchesForRenames(summary.regions, new Map([['kaputt', 'X']])),
    ).toEqual([]);
  });
});

/** Bytes of a report in ISO-8859-15, the encoding classic reports use. */
function latinBytes(text: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array([...text].map((ch) => ch.codePointAt(0)!));
}

async function bytesOf(out: ReportExport): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await out.blob.arrayBuffer());
}

describe('exportFilename', () => {
  it('keeps the report name and adds what the file holds', () => {
    expect(
      exportFilename('Karte_Eigensichtung_1474.cr', 'ebene-0', 'png'),
    ).toBe('Karte_Eigensichtung_1474-ebene-0.png');
    expect(exportFilename('Andune', 'insel', 'cr', 'Hülrid')).toBe(
      'Andune-insel-Hülrid.cr',
    );
    expect(exportFilename('', 'ansicht', 'png')).toBe('karte-ansicht.png');
  });
});

describe('exportWindow', () => {
  const cells = (n: number, spread: number): { x: number; y: number }[] =>
    Array.from({ length: n }, (_, i) => ({
      x: i % spread,
      y: Math.floor(i / spread),
    }));

  it('fits a requested size in canvas pixels per hex', () => {
    const box = exportWindow(boundsOf(cells(9, 3)), { hexPx: NATIVE_HEX_PX });
    expect(box.hexPx).toBe(NATIVE_HEX_PX);
    expect(box.k).toBe(1); // native size: 1 canvas pixel per world pixel
    expect(box.width).toBe(256); // three columns of 64 px, last row offset by 2 * 32
    expect(box.height).toBe(160);
  });

  it('caps an explicit zoom at the top of the ladder and the automatic one at the art size', () => {
    // csmap's ladder runs to 128 px per region: the zoom may magnify past the
    // 64 px art, but no further — and only when a zoom was chosen at all.
    const asked = exportWindow(boundsOf(cells(4, 2)), { hexPx: 4000 });
    expect(asked.hexPx).toBe(EXPORT_MAX_HEX_PX);
    const auto = exportWindow(boundsOf(cells(4, 2)));
    expect(auto.hexPx).toBe(NATIVE_HEX_PX);
  });

  it('honours a chosen zoom below the art size', () => {
    const box = exportWindow(boundsOf(cells(4, 2)), { hexPx: 16 });
    expect(box.hexPx).toBe(16);
  });

  it('stays inside the pixel budget for a world-sized map', () => {
    const box = exportWindow(boundsOf(cells(121, 11))); // 11 rows x 11 columns of cells
    expect(box.width * box.height).toBeLessThanOrEqual(EXPORT_MAX_PIXELS);
    expect(box.width).toBeLessThanOrEqual(EXPORT_MAX_SIDE);
    expect(box.height).toBeLessThanOrEqual(EXPORT_MAX_SIDE);
    expect(box.hexPx).toBeGreaterThan(0);
  });

  it('keeps the canvas it promises inside the budget for any shape', () => {
    const spans: [number, number][] = [
      [4976, 5025], // the whole Eressea map, which is where the rounding used to slip
      [7000, 3000],
      [12000, 12000],
      [17500, 900],
      [1, 900000],
      [63, 64],
    ];
    for (const [spanX, spanY] of spans) {
      const box = exportWindow({ minX: 0, minY: 0, maxX: spanX, maxY: spanY });
      expect(box.width * box.height, `${spanX} x ${spanY}`).toBeLessThanOrEqual(
        EXPORT_MAX_PIXELS,
      );
      expect(box.width, `${spanX} x ${spanY} width`).toBeLessThanOrEqual(
        EXPORT_MAX_SIDE,
      );
      expect(box.height, `${spanX} x ${spanY} height`).toBeLessThanOrEqual(
        EXPORT_MAX_SIDE,
      );
    }
  });

  it('adds ocean around an island window', () => {
    const land = boundsOf(cells(4, 2));
    const box = exportWindow(land, { hexPx: NATIVE_HEX_PX, rings: 3 });
    expect(box.minX).toBe(land.minX - 3 * 64);
    expect(box.maxX).toBe(land.maxX + 3 * 64);
    expect(box.minY).toBe(land.minY - 3 * 64);
    expect(box.maxY).toBe(land.maxY + 3 * 64);
    expect(box.hexPx).toBe(NATIVE_HEX_PX);
  });

  it('handles a single hex without a zero-sized canvas', () => {
    const box = exportWindow(boundsOf([{ x: 0, y: 0 }]));
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
  });
});

describe('rowsInWindow', () => {
  /**
   * The rows as `buildRows` yields them: the top row of the screen first.
   * Row `y` sits at `py = -y * ROW_STEP_Y`, so higher `y` is further down.
   */
  const rowsOf = (ys: number[]): { py: number; label: number }[] =>
    ys
      .slice()
      .sort((a, b) => a - b)
      .reverse()
      .map((y) => ({ py: -y * ROW_STEP_Y, label: y }));

  const windowFor = (minY: number, maxY: number) => ({
    minX: 0,
    minY,
    maxX: 64,
    maxY,
    k: 1,
    width: 64,
    height: maxY - minY,
    hexPx: NATIVE_HEX_PX,
  });

  it('keeps the rows the window shows and drops the ones above and below it', () => {
    const rows = rowsOf([-1, -2, -3, 0, 1, 2]);
    // A window two rows tall, around py = 0. Rows 1 and -1 touch it, rows 2 and
    // -2 still reach into it (a row is 64 px tall, the row step is 48), and
    // -3 and 2 are beyond it on both sides.
    const box = windowFor(-ROW_STEP_Y, ROW_STEP_Y);
    expect(rowsInWindow(rows, box, 64).map((r) => r.label)).toEqual([
      2, 1, 0, -1, -2,
    ]);
  });

  it('stops below the window instead of before it', () => {
    // The island export of a small island on a world-sized report: the rows that
    // are painted are followed by hundreds that are not, and rows above the
    // window come first. A walk that stops at the first row it cannot paint
    // stops before the first row it can, and the file is an empty map with only
    // its outline and its names on it.
    const ys = [
      ...Array.from({ length: 5 }, (_, i) => i - 3),
      ...Array.from({ length: 200 }, (_, i) => i + 400),
    ];
    const rows = rowsOf(ys);
    expect(rows.length).toBe(205);

    const box = windowFor(-3 * ROW_STEP_Y - 64, 2 * ROW_STEP_Y + 64);
    expect(box.height).toBe(5 * ROW_STEP_Y + 128);
    expect(rowsInWindow(rows, box, 64).map((r) => r.label)).toEqual([
      1, 0, -1, -2, -3,
    ]);
  });

  it('returns nothing for a window the plane does not reach', () => {
    const rows = rowsOf([0, 1, 2]);
    expect(rowsInWindow(rows, windowFor(10_000, 10_064), 64)).toEqual([]);
    expect(rowsInWindow(rows, windowFor(-10_500, -10_000), 64)).toEqual([]);
  });
});

describe('cellId round trip through a patch', () => {
  it('a patch cell is found by the same id the island map stores', () => {
    const islands = resolveIslands(parseCr(tiny, 'utf-8').regions);
    const land = islands.landmasses[0]!;
    for (const cell of land.cells) {
      const id = islands.landmassOf.get(cellId(cell.x, cell.y));
      expect(id).toBe(land.id);
    }
  });
});
