import { describe, expect, it } from 'vitest';
import { NEIGHBOURS } from '../src/render/hex.ts';
import {
  clampFreeCells,
  clampZoneLabel,
  clampZoneRadius,
  diskCells,
  hexDistance,
  isZoneColorId,
  MAX_FREE_CELLS,
  MAX_ZONE_LABEL,
  MAX_ZONE_RADIUS,
  shapeCells,
  ZONE_COLORS,
  type ZoneColorId,
  zoneColor,
  zoneOutline,
} from '../src/render/zones.ts';

describe('diskCells', () => {
  it('radius 0 is the centre alone, radius 1 its six neighbours', () => {
    expect(diskCells({ x: 0, y: 0 }, 0)).toEqual([[0, 0]]);
    const ring = diskCells({ x: 2, y: -1 }, 1);
    expect(ring).toHaveLength(7);
    expect(ring[0]).toEqual([2, -1]); // the centre comes first
    for (const [dx, dy] of NEIGHBOURS)
      expect(ring).toContainEqual([2 + dx, -1 + dy]);
  });

  it('radius r covers exactly the hexes within r steps — no more, no less', () => {
    for (const r of [2, 3, 7]) {
      const cells = diskCells({ x: 0, y: 0 }, r);
      // the ring count of a hexagonal disk: 1 + 3r(r+1)
      expect(cells).toHaveLength(1 + 3 * r * (r + 1));
      expect(new Set(cells.map(([x, y]) => `${x},${y}`)).size).toBe(
        cells.length,
      );
      for (const c of cells)
        expect(hexDistance(c, [0, 0])).toBeLessThanOrEqual(r);
      // every cell within the distance is in the set
      for (let x = -r; x <= r; x++)
        for (let y = -r; y <= r; y++)
          if (hexDistance([x, y], [0, 0]) <= r)
            expect(cells).toContainEqual([x, y]);
    }
  });

  it('a negative radius yields the centre, a fractional one floors', () => {
    expect(diskCells({ x: 5, y: 5 }, -3)).toEqual([[5, 5]]);
    expect(diskCells({ x: 0, y: 0 }, 2.9)).toHaveLength(
      diskCells({ x: 0, y: 0 }, 2).length,
    );
  });
});

describe('clampZoneLabel', () => {
  it('keeps a short caption as it is', () => {
    expect(clampZoneLabel('Leuchtfeuer')).toBe('Leuchtfeuer');
  });

  it('keeps the empty caption empty', () => {
    expect(clampZoneLabel('')).toBe('');
  });

  it('keeps a caption of exactly the cap whole', () => {
    const full = 'a'.repeat(MAX_ZONE_LABEL);
    expect(clampZoneLabel(full)).toBe(full);
  });

  it('cuts a longer caption down to the cap', () => {
    const cut = clampZoneLabel('b'.repeat(MAX_ZONE_LABEL + 7));
    expect(cut).toHaveLength(MAX_ZONE_LABEL);
    expect(cut).toBe('b'.repeat(MAX_ZONE_LABEL));
  });
});

describe('clampZoneRadius', () => {
  it('clamps into [0, MAX_ZONE_RADIUS] and floors', () => {
    expect(clampZoneRadius(-4)).toBe(0);
    expect(clampZoneRadius(3.7)).toBe(3);
    expect(clampZoneRadius(MAX_ZONE_RADIUS)).toBe(MAX_ZONE_RADIUS);
    expect(clampZoneRadius(99)).toBe(MAX_ZONE_RADIUS);
  });

  it('unusable values fall to 0', () => {
    expect(clampZoneRadius(Number.NaN)).toBe(0);
    expect(clampZoneRadius(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('clampFreeCells', () => {
  it('keeps a list within the cap untouched (no copy)', () => {
    const cells: [number, number][] = [
      [0, 0],
      [1, 0],
    ];
    expect(clampFreeCells(cells)).toBe(cells);
  });

  it('trims an overlong list to the first MAX_FREE_CELLS', () => {
    const cells: [number, number][] = Array.from(
      { length: MAX_FREE_CELLS + 50 },
      (_, i) => [i, 0] as [number, number],
    );
    const trimmed = clampFreeCells(cells);
    expect(trimmed).toHaveLength(MAX_FREE_CELLS);
    expect(trimmed[0]).toEqual([0, 0]);
    expect(trimmed[MAX_FREE_CELLS - 1]).toEqual([MAX_FREE_CELLS - 1, 0]);
  });
});

describe('zoneOutline', () => {
  it('a lone cell outlines all six of its sides', () => {
    const outline = zoneOutline([[0, 0]]);
    expect(outline).toHaveLength(6);
    expect(outline.map((e) => e.edge).sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('two adjacent cells drop the shared seam', () => {
    const outline = zoneOutline([
      [0, 0],
      [1, 0],
    ]);
    // 6 + 6 sides, minus the two that face each other (east of the first, west of the second)
    expect(outline).toHaveLength(10);
    expect(outline.some((e) => e.x === 0 && e.y === 0 && e.edge === 0)).toBe(
      false,
    );
    expect(outline.some((e) => e.x === 1 && e.y === 0 && e.edge === 3)).toBe(
      false,
    );
  });

  it('a cell left out of the wash is faced by both sides', () => {
    // the lighthouse case: land between two water cells keeps its shores —
    // each water cell outlines the side facing the gap
    const outline = zoneOutline([
      [0, 0],
      [2, 0],
    ]);
    expect(outline.some((e) => e.x === 0 && e.y === 0 && e.edge === 0)).toBe(
      true,
    );
    expect(outline.some((e) => e.x === 2 && e.y === 0 && e.edge === 3)).toBe(
      true,
    );
    // the gap cell itself contributes nothing
    expect(outline.some((e) => e.x === 1 && e.y === 0)).toBe(false);
  });
});

describe('shapeCells', () => {
  it('a disk reduces to its ring growth, a free shape to its stored cells', () => {
    const cells: [number, number][] = [
      [0, 0],
      [1, 0],
    ];
    expect(shapeCells({ kind: 'free', cells })).toBe(cells);
    expect(
      shapeCells({ kind: 'disk', center: { x: 0, y: 0 }, radius: 2 }),
    ).toEqual(diskCells({ x: 0, y: 0 }, 2));
  });
});

describe('zone palette', () => {
  it('accepts only the six palette ids and falls back for anything else', () => {
    expect(isZoneColorId('red')).toBe(true);
    expect(isZoneColorId('rainbow')).toBe(false);
    expect(isZoneColorId('#12ab9F')).toBe(true);
    expect(isZoneColorId('#123')).toBe(false);
    expect(zoneColor('#12ab9f').hex).toBe('#12ab9f');
    expect(isZoneColorId(undefined)).toBe(false);
    expect(zoneColor('amber')).toEqual({ hex: '#ffd166', label: 'Amber' });
    expect(zoneColor('rainbow' as ZoneColorId)).toEqual(
      zoneColor(ZONE_COLORS[0]!.id),
    );
  });
});
