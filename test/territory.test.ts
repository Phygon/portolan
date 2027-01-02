import { describe, expect, it } from 'vitest';
import type { Region, Terrain } from '../src/model.ts';
import { resolveIslands } from '../src/render/islands.ts';
import {
  addGroup,
  addJointGroup,
  emptyTerritories,
  groupColors,
  lassoTerritory,
  packTerritories,
  paintHex,
  parseTerritories,
  regionsInside,
  removeGroup,
  territoryCells,
  toggleIsland,
  unpaint,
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

  it('paints and erases by hand, land too', () => {
    let s = paintHex(a, 0, 4, 0, 'a');
    s = paintHex(s, 0, 1, 0, '');
    expect(xs(territoryCells(s, regions, islands, 0).get('a'))).toEqual([
      0, 2, 4,
    ]);
    s = paintHex(s, 0, 6, 0, 'b');
    expect(xs(territoryCells(s, regions, islands, 0).get('b'))).toContain(6);
    expect(unpaint(s, 0, [{ x: 6, y: 0 }]).painted).toHaveLength(2);
  });

  it('gives the sea around a painted part to its group', () => {
    const s = paintHex(a, 0, 0, 0, 'b');
    const cells = territoryCells(s, regions, islands, 0);
    expect(xs(cells.get('b'))).toEqual([0, 1, 2]);
    expect(cells.has('a')).toBe(false);
  });

  it('drops the painted parts when the island is clicked again', () => {
    const s = paintHex(a, 0, 0, 0, 'b');
    expect(toggleIsland(s, islands, 0, 0, 0, 'b').painted).toEqual([]);
  });

  it('closes the holes in the sea when the island is assigned again', () => {
    let s = paintHex(a, 0, 1, 0, '');
    s = paintHex(s, 0, 4, 0, '');
    s = toggleIsland(s, islands, 0, 0, 0, 'b');
    // the far one lies beyond this island's ring
    expect(s.painted.map((m) => m.x)).toEqual([4]);
  });

  it('drops a group with its marks, and junk on reading', () => {
    expect(removeGroup(a, 'a').islands).toEqual([]);
    expect(parseTerritories(JSON.parse(JSON.stringify(a)))).toEqual(a);
    expect(
      parseTerritories({ groups: [{ id: 1 }], islands: 'x', ring: 9 }),
    ).toEqual({ ...emptyTerritories(), ring: 5 });
  });
});

describe('lasso', () => {
  const one = addGroup(emptyTerritories(), 'a');
  const lasso = (state: typeof one, xsIn: number[], remove = false) =>
    lassoTerritory(
      state,
      regions,
      islands,
      0,
      regions.filter((r) => xsIn.includes(r.x)),
      'a',
      remove,
    );

  it('finds the hexes whose centre is inside the outline', () => {
    // centres sit at x * 64 + 32, 32
    const box = [
      { px: 60, py: 0 },
      { px: 200, py: 0 },
      { px: 200, py: 64 },
      { px: 60, py: 64 },
    ];
    expect(regionsInside(regions, box).map((r) => r.x)).toEqual([1, 2]);
  });

  it('assigns a whole island as island and sets sea hex by hex', () => {
    const s = lasso(one, [0, 1, 2, 3, 4]);
    expect(s.islands).toEqual([{ plane: 0, x: 0, y: 0, group: 'a' }]);
    expect(s.painted.map((m) => m.x)).toEqual([1, 2, 3, 4]);
    expect(xs(territoryCells(s, regions, islands, 0).get('a'))).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it('takes the area out again', () => {
    const s = lasso(lasso(one, [0, 1, 2, 3, 4]), [0, 1, 2, 3, 4, 5], true);
    expect(s.islands).toEqual([]);
    expect(territoryCells(s, regions, islands, 0).get('a')).toBeUndefined();
  });
});

describe.each(['firewall', 'fogDense', 'wall'] as const)('%s', (terrain) => {
  const walled = regions.map((r) =>
    r.x === 3 ? ({ ...r, terrain } as Region) : r,
  );

  it('stays out of every territory, painted or not', () => {
    const map = resolveIslands(walled);
    let s = addGroup(emptyTerritories(), 'a');
    s = lassoTerritory(s, walled, map, 0, walled.slice(2, 5), 'a', false);
    expect(xs(territoryCells(s, walled, map, 0).get('a'))).toEqual([2, 4]);
    s = paintHex(addGroup(emptyTerritories(), 'a'), 0, 3, 0, 'a');
    expect(territoryCells(s, walled, map, 0).has('a')).toBe(false);
  });
});

describe('joint territories', () => {
  const two = addGroup(addGroup(emptyTerritories(), 'a'), 'b');
  const joint = addJointGroup(two, 'j', ['a', 'b']);
  const group = joint.groups.at(-1)!;

  it('shows the colours of its partners and survives a reload', () => {
    expect(group.name).toBe('Gebiet 1 + Gebiet 2');
    expect(groupColors(group, joint.groups)).toEqual(['navy', 'red']);
    expect(parseTerritories(joint).groups).toEqual(joint.groups);
  });

  it('turns plain when a partner goes', () => {
    const left = removeGroup(joint, 'b').groups.at(-1)!;
    expect(left.partners).toBeUndefined();
    expect(groupColors(left, joint.groups)).toEqual([left.color]);
  });

  it('keeps at most three plain partners', () => {
    const four = ['c', 'd'].reduce(addGroup, joint);
    const next = addJointGroup(four, 'k', ['j', 'a', 'b', 'c', 'd']);
    expect(next.groups.at(-1)!.partners).toEqual(['a', 'b', 'c']);
  });
});

describe('packed painted hexes', () => {
  it('survive the round trip as runs', () => {
    let s = addGroup(emptyTerritories(), 'a');
    for (const x of [3, -1, 0, 7, 1]) s = paintHex(s, 0, x, -2, 'a');
    s = paintHex(s, 1, 2, 4, '');
    const packed = packTerritories(s);
    expect(packed.painted.map((p) => p.rows)).toEqual([
      { '-2': [-1, 3, 3, 1, 7, 1] },
      { '4': [2, 1] },
    ]);
    const read = parseTerritories(JSON.parse(JSON.stringify(packed)));
    expect(read.painted).toHaveLength(6);
    expect(read.painted).toEqual(expect.arrayContaining(s.painted));
    // the old form, one entry per hex, still reads
    expect(parseTerritories(s).painted).toEqual(s.painted);
  });
});
