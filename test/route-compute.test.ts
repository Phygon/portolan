import { describe, expect, it } from 'vitest';
import type { Terrain } from '../src/model.ts';
import { computeRouteCore } from '../src/route/compute.ts';

const terrain = (
  entries: Record<string, Terrain>,
): ((x: number, y: number) => Terrain | undefined) => {
  const byCell = new Map(Object.entries(entries));
  return (x, y) => byCell.get(`${x},${y}`);
};

describe('coast-preferring route search', () => {
  it('prefers a coastal-water detour over crossing open sea', () => {
    const at = terrain({
      '0,0': 'plains',
      '4,0': 'plains',
      '1,0': 'ocean',
      '2,0': 'ocean',
      '3,0': 'ocean',
      '0,1': 'ocean',
      '1,1': 'ocean',
      '2,1': 'ocean',
      '3,1': 'ocean',
      // These land cells make the y=1 water coastal, but are isolated from
      // the start and goal, so the cheaper route really is a coastal detour.
      '0,2': 'plains',
      '1,2': 'plains',
      '2,2': 'plains',
      '3,2': 'plains',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      false,
      20_000,
      at,
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('coast');
    expect(result.path.some((cell) => cell.y === 1)).toBe(true);
    // (1,0) is coastal because it touches the start; (2,0) is open sea.
    expect(result.path.some((cell) => cell.x === 2 && cell.y === 0)).toBe(
      false,
    );
  });

  it('ignores the coast preference when automatic routing chooses land', () => {
    const at = terrain({
      '0,0': 'plains',
      '1,0': 'plains',
      '2,0': 'plains',
      '0,1': 'ocean',
      '1,1': 'ocean',
      '2,1': 'ocean',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      false,
      20_000,
      at,
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('land');
    expect(result.path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
  });

  it('keeps a forced sea route on coastal water', () => {
    const at = terrain({
      '0,0': 'plains',
      '4,0': 'plains',
      '1,0': 'ocean',
      '2,0': 'ocean',
      '3,0': 'ocean',
      '0,1': 'ocean',
      '1,1': 'ocean',
      '2,1': 'ocean',
      '3,1': 'ocean',
      '0,2': 'plains',
      '1,2': 'plains',
      '2,2': 'plains',
      '3,2': 'plains',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      true,
      20_000,
      at,
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('coast');
    expect(result.path.some((cell) => cell.y === 1)).toBe(true);
  });

  it('keeps the land goal restriction and falls back to sea for empty water', () => {
    const at = terrain({ '0,0': 'plains' });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      false,
      20_000,
      at,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('sea');
  });

  it('keeps walls impassable in the coast search', () => {
    const at = terrain({
      '0,0': 'plains',
      '2,0': 'plains',
      '3,0': 'wall',
      '2,1': 'wall',
      '1,1': 'wall',
      '1,0': 'wall',
      '2,-1': 'wall',
      '3,-1': 'wall',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      false,
      1_000,
      at,
      true,
    );
    expect(result.ok).toBe(false);
  });
});

describe('forced land routes', () => {
  it('uses only land cells', () => {
    const at = terrain({
      '0,0': 'plains',
      '1,0': 'plains',
      '2,0': 'plains',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      false,
      1_000,
      at,
      false,
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('land');
    expect(result.path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
  });

  it('does not fall back to sea', () => {
    const at = terrain({
      '0,0': 'plains',
      '1,0': 'ocean',
      '2,0': 'plains',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      false,
      1_000,
      at,
      false,
      true,
    );
    expect(result.ok).toBe(false);
  });

  it('ignores the coast preference', () => {
    const at = terrain({
      '0,0': 'plains',
      '1,0': 'plains',
      '2,0': 'plains',
      '0,1': 'ocean',
      '1,1': 'ocean',
      '2,1': 'ocean',
    });
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      false,
      1_000,
      at,
      true,
      true,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('land');
    expect(result.path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ]);
  });
});

describe('automatic mixed routes', () => {
  it('finds land-water-land when both pure modes are blocked', () => {
    const cells = new Map<string, Terrain>([
      ['0,0', 'plains'],
      ['1,0', 'ocean'],
      ['2,0', 'plains'],
      ['3,0', 'ocean'],
      ['4,0', 'plains'],
    ]);
    const at = (x: number, y: number): Terrain =>
      cells.get(`${x},${y}`) ?? 'wall';
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      false,
      1_000,
      at,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('mixed');
    expect(result.path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
      { x: 4, y: 0 },
    ]);
  });

  it('lets a sea route finish on land', () => {
    const cells = new Map<string, Terrain>([
      ['0,0', 'ocean'],
      ['1,0', 'plains'],
    ]);
    const at = (x: number, y: number): Terrain =>
      cells.get(`${x},${y}`) ?? 'wall';
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      false,
      1_000,
      at,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('sea');
    expect(result.path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
  });

  it('does not cross a land-to-land step in forced sea mode', () => {
    const at = (x: number, y: number): Terrain => {
      if ((x === 0 && y === 0) || (x === 1 && y === 0)) return 'plains';
      return 'wall';
    };
    const result = computeRouteCore(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      true,
      1_000,
      at,
    );
    expect(result.ok).toBe(false);
  });
});
