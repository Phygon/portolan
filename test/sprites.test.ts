import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { TERRAIN_NAMES, type Terrain } from '../src/model.ts';
import { chunkShape, visibleRowBounds } from '../src/render/map-view.ts';
import { BUCKETS, pickBucket } from '../src/render/sprites.ts';

interface Tile {
  terrain: Terrain;
  file: string;
  source: string;
  provenance: string;
  license: string;
  clarification?: string;
}

const dir = new URL('../public/terrain/', import.meta.url);
const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL('manifest.json', dir)), 'utf8'),
) as {
  width: number;
  height: number;
  tiles: Tile[];
};

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

/** Width, height, bit depth and colour type straight out of the IHDR chunk. */
function pngInfo(file: string): {
  width: number;
  height: number;
  depth: number;
  color: number;
} {
  const bytes = readFileSync(fileURLToPath(new URL(file, dir)));
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new Error(`${file}: not a PNG`);
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    depth: bytes[24]!,
    color: bytes[25]!,
  };
}

describe('terrain sprites', () => {
  const terrains = manifest.tiles.map((t) => t.terrain);

  it('provides a tile for every terrain the parser can produce', () => {
    const wanted = [...new Set(Object.values(TERRAIN_NAMES))].sort();
    expect([...terrains].sort()).toEqual(wanted);
    expect(terrains.length).toBe(21);
  });

  it('writes 64x64 RGBA PNGs, the csmapfx tile box', () => {
    expect(manifest.width).toBe(64);
    expect(manifest.height).toBe(64);
    for (const tile of manifest.tiles) {
      const info = pngInfo(tile.file);
      expect(info, tile.file).toMatchObject({
        width: 64,
        height: 64,
        depth: 8,
        color: 6,
      });
    }
  });

  it('names the tile the way csmapfx picks it (parseTerrain + its terrain table)', () => {
    const source = new Map(
      terrains.map((t) => [
        t,
        manifest.tiles.find((x) => x.terrain === t)!.source,
      ]),
    );
    expect(source.get('floor')).toBe('corridor.gif'); // Gang
    expect(source.get('wall')).toBe('wall.gif'); // Wand
    expect(source.get('hall')).toBe('hall.gif'); // Halle
    expect(source.get('fog')).toBe('fog.gif'); // Nebel
    expect(source.get('fogDense')).toBe('thickfog.gif'); // Dichter Nebel
    expect(source.get('icefloe')).toBe('eisscholle.gif');
    expect(source.get('volcanoActive')).toBe('activevolcano.gif');
    expect(source.get('unknown')).toBe('undefined.gif');
  });

  it('records which tiles came from the original CSMap set', () => {
    for (const tile of manifest.tiles) {
      expect(tile.license).toBe('ISC');
      if (
        tile.provenance === 'phygon-2018' ||
        tile.provenance === 'portolan-generated'
      )
        expect(tile.clarification).toBeUndefined();
      else {
        expect(tile.provenance).toBe('csmapfx-post-2018');
        expect(tile.clarification).toBeUndefined();
      }
    }
    const own = manifest.tiles.filter(
      (t) => t.provenance === 'phygon-2018',
    ).length;
    expect(own).toBe(12);
    const generated = manifest.tiles.filter(
      (t) => t.provenance === 'portolan-generated',
    );
    expect(generated.map((t) => t.terrain)).toEqual(['mahlstrom']);
  });
});

describe('pickBucket', () => {
  it('returns the bucket exactly, and clamps outside the range', () => {
    for (const bucket of BUCKETS) expect(pickBucket(bucket)).toBe(bucket);
    expect(pickBucket(1)).toBe(BUCKETS[0]);
    expect(pickBucket(4000)).toBe(BUCKETS[BUCKETS.length - 1]);
  });

  it('picks the nearest bucket, so no draw resamples more than 1.23x', () => {
    for (const tilePx of [13, 25, 100, 300, 450]) {
      const bucket = pickBucket(tilePx);
      expect(Math.max(bucket / tilePx, tilePx / bucket)).toBeLessThanOrEqual(
        1.23,
      );
    }
  });
});

describe('visibleRowBounds', () => {
  it('includes hex rows whose 64px tiles overlap the viewport bottom', () => {
    expect(visibleRowBounds(380, 470)).toEqual({ top: -7, bottom: -9 });
  });
});

describe('chunkShape', () => {
  it('never asks for less than one row and one hex column', () => {
    for (const bucket of [12, 63, 455]) {
      const shape = chunkShape(bucket);
      expect(shape.rows).toBeGreaterThanOrEqual(1);
      expect(shape.cols).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps one baked chunk inside the memory budget over the chunked zoom range', () => {
    for (const bucket of BUCKETS.filter((b) => b >= 12 && b < 64)) {
      const { rows, cols } = chunkShape(bucket);
      const k = bucket / 64; // world px -> canvas px
      const area = (64 * cols + 32 * rows + 64) * k * (48 * rows + 64) * k;
      expect(area, `bucket ${bucket}`).toBeLessThanOrEqual(700_000);
      expect(area, `bucket ${bucket}`).toBeGreaterThan(50_000);
    }
  });

  it('covers a laptop viewport with a handful of chunks at whole-map scale', () => {
    const scale = 12 / (64 * 2); // 12 device px per hex at 2 dpr
    const { rows, cols } = chunkShape(12);
    const chunks =
      Math.ceil(988 / (64 * scale) / cols) *
      Math.ceil(719 / (48 * scale) / rows);
    expect(chunks).toBeLessThanOrEqual(16);
  });
});
