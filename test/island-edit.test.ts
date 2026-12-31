import { describe, expect, it } from 'vitest';
import { patchInselNames } from '../src/cr/export-cr.ts';
import { parseCr } from '../src/cr/parse.ts';
import { patchesForRenames } from '../src/export/export.ts';
import { buildNotes, mergeNames } from '../src/export/notes.ts';
import { pinCells, splitLands, unpinCells } from '../src/render/island-edit.ts';
import { islandKey, resolveIslands } from '../src/render/islands.ts';
import { emptyTerritories } from '../src/render/territory.ts';

// one row of six land hexes, tagged "A" at the west end and "B" at the east end
const text = Array.from({ length: 6 }, (_, x) =>
  [
    `REGION ${x} 0`,
    `${x + 1};id`,
    '"Ebene";Terrain',
    ...(x === 0 ? ['"A";Insel'] : x === 5 ? ['"B";Insel'] : []),
  ].join('\n'),
).join('\n');
const regions = parseCr(text, 'utf-8').regions;
const at = (...xs: number[]) => regions.filter((r) => xs.includes(r.x));
const names = (renames = new Map(), from = regions) => {
  const islands = resolveIslands(from, renames);
  return from.map((r) => islands.nameAt(r.x, r.y) ?? '-').join('');
};

describe('island cleanup', () => {
  it('moves the border between two names', () => {
    expect(names()).toBe('AAABBB');
    expect(names(pinCells(new Map(), regions, at(3, 4), 'A'))).toBe('AAAAAB');
  });

  it('joins a whole landmass under one name, and takes it back', () => {
    const one = pinCells(new Map(), regions, regions, 'C');
    expect(names(one)).toBe('CCCCCC');
    expect(resolveIslands(regions, one).labels).toHaveLength(1);
    expect(unpinCells(one, regions).size).toBe(0);
  });

  it('treats one name typed on both parts as one island', () => {
    const renames = new Map([
      [islandKey(at(3, 4, 5)), { name: 'A', was: ['B'] }],
    ]);
    expect(resolveIslands(regions, renames).landmasses).toHaveLength(1);
  });

  it('splits an island off and keeps the typed name of the rest', () => {
    const typed = new Map([
      [islandKey(at(0, 1, 2)), { name: 'West', was: ['A'] }],
    ]);
    const next = pinCells(typed, regions, at(0), 'Neu');
    expect(names(next).startsWith('Neu')).toBe(true);
    expect(
      [...next.values()].map((r) => typeof r !== 'string' && r.name),
    ).toContain('West');
  });

  it('finds the land with several names', () => {
    expect(splitLands(resolveIslands(regions))).toHaveLength(1);
    const one = pinCells(new Map(), regions, regions, 'C');
    expect(splitLands(resolveIslands(regions, one))).toHaveLength(0);
  });

  it('writes a CR that reads back the same way', () => {
    const next = pinCells(new Map(), regions, at(2, 3), 'C');
    const out = patchInselNames(text, patchesForRenames(regions, next)).text;
    expect(names(next)).toBe('AACCBB');
    expect(names(new Map(), parseCr(out, 'utf-8').regions)).toBe('AACCBB');
  });

  it('carries the hexes set by hand in the notes file', () => {
    const next = pinCells(new Map(), regions, at(3, 4), 'A');
    const notes = buildNotes('', regions, next, emptyTerritories(), {
      names: true,
      territories: false,
    });
    const merged = mergeNames(regions, new Map(), notes.names!, false);
    expect(names(merged.names)).toBe('AAAAAB');
  });
});
