import { describe, expect, it } from 'vitest';
import type { Region, Terrain } from '../src/model.ts';
import { resolveIslands } from '../src/render/islands.ts';
import {
  addGroup,
  emptyTerritories,
  paintSea,
  parseTerritories,
  removeGroup,
  territoryCells,
  toggleIsland,
} from '../src/render/territory.ts';

// one row: land at 0 and 6, sea between
const regions = Array.from({ length: 7 }, (_, x) => {
  const terrain: Terrain = x === 0 || x === 6 ? 'plains' : 'ocean';
  return { x, y: 0, plane: 0, terrain } as Region;
});
const islands = resolveIslands(regions);
const xs = (cells: [number, number][] | undefined) =>
  cells?.map(([x]) => x).sort((a, b) => a - b);

describe('territories', () => {
  const two = addGroup(addGroup(emptyTerritories(), 'a'), 'b');
  const a = toggleIsland(two, islands, 0, 0, 0, 'a');

  it('takes the island and the sea around it', () => {
    expect(xs(territoryCells(a, regions, islands, 0).get('a'))).toEqual([
      0, 1, 2,
    ]);
  });

  it('merges one group and splits two at the middle', () => {
    const same = toggleIsland(a, islands, 0, 6, 0, 'a');
    expect(territoryCells(same, regions, islands, 0).get('a')).toHaveLength(6);
    const wide = { ...toggleIsland(a, islands, 0, 6, 0, 'b'), ring: 3 };
    const cells = territoryCells(wide, regions, islands, 0);
    expect(xs(cells.get('a'))).toEqual([0, 1, 2, 3]);
    expect(xs(cells.get('b'))).toEqual([4, 5, 6]);
  });

  it('lets a second click take the island off', () => {
    expect(toggleIsland(a, islands, 0, 0, 0, 'a').islands).toEqual([]);
  });

  it('paints and erases sea by hand, never land', () => {
    let s = paintSea(a, 0, 4, 0, 'a');
    s = paintSea(s, 0, 1, 0, '');
    s = paintSea(s, 0, 6, 0, 'a');
    expect(xs(territoryCells(s, regions, islands, 0).get('a'))).toEqual([
      0, 2, 4,
    ]);
  });

  it('drops a group with its marks, and junk on reading', () => {
    expect(removeGroup(a, 'a').islands).toEqual([]);
    expect(parseTerritories(JSON.parse(JSON.stringify(a)))).toEqual(a);
    expect(
      parseTerritories({ groups: [{ id: 1 }], islands: 'x', ring: 9 }),
    ).toEqual({ ...emptyTerritories(), ring: 3 });
  });
});
