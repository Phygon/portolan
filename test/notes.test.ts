import { describe, expect, it } from 'vitest';
import {
  alignNotes,
  buildNotes,
  mergeNames,
  mergeTerritories,
  parseNotes,
} from '../src/export/notes.ts';
import type { Region, Terrain } from '../src/model.ts';
import { renameName } from '../src/render/islands.ts';
import {
  emptyTerritories,
  type TerritoryState,
} from '../src/render/territory.ts';

/** One row: islands at 0-1 and 4, seen from an origin `shift` to the west. */
const report = (shift = 0): Region[] =>
  Array.from({ length: 6 }, (_, i) => {
    const terrain: Terrain = i < 2 || i === 4 ? 'plains' : 'ocean';
    return { x: i + shift, y: 0, plane: 0, terrain, id: `r${i}` } as Region;
  });

const areas = (group: string, name: string, x: number): TerritoryState => ({
  ...emptyTerritories(),
  groups: [{ id: group, name, color: 'red' }],
  islands: [{ plane: 0, x, y: 0, group }],
});

describe('notes file', () => {
  const notes = buildNotes(
    'Eressea',
    report(),
    new Map([['0,0,0', 'Aldoran']]),
    areas('g', 'EON', 4),
    { names: true, territories: true },
  );

  it('moves into another faction’s coordinates by region id', () => {
    const read = parseNotes(JSON.stringify(notes))!;
    const there = alignNotes(read, report(10))!;
    expect(there.names).toEqual([{ plane: 0, x: 10, y: 0, name: 'Aldoran' }]);
    expect(there.territories!.islands[0]!.x).toBe(14);
    expect(alignNotes(read, [])).toBeUndefined();
  });

  it('names only the land of the islands it speaks of', () => {
    expect(notes.anchors.map(([id]) => id)).toEqual(['r0', 'r1', 'r4']);
  });

  it('does not guess coordinates for a file without ids', () => {
    const bare = { ...notes, anchors: [] };
    expect(alignNotes(bare, report())).toBeUndefined();
  });

  it('rejects other files', () => {
    expect(parseNotes('{"format":"x"}')).toBeUndefined();
    expect(parseNotes('nonsense')).toBeUndefined();
  });

  it('replaces a name on the same island, or only fills gaps', () => {
    const mine = new Map([['1,0,0', 'Meins']]);
    const theirs = [
      { plane: 0, x: 0, y: 0, name: 'Aldoran' },
      { plane: 0, x: 4, y: 0, name: 'Halmos' },
    ];
    const all = mergeNames(report(), mine, theirs, false);
    expect([...all.names].map(([k, v]) => [k, renameName(v)])).toEqual([
      ['0,0,0', 'Aldoran'],
      ['4,0,0', 'Halmos'],
    ]);
    expect([all.added, all.changed]).toEqual([1, 1]);
    const gaps = mergeNames(report(), mine, theirs, true);
    expect(gaps.names.get('1,0,0')).toBe('Meins');
    expect(gaps.names.has('0,0,0')).toBe(false);
  });

  it('joins groups by name, and the import wins an island', () => {
    const mine = areas('g', 'Feind', 0);
    const same = mergeTerritories(mine, areas('g', 'Feind', 4), report());
    expect(same.groups).toHaveLength(1);
    expect(same.islands).toHaveLength(2);
    const other = mergeTerritories(mine, areas('g', 'EON', 1), report());
    expect(other.groups.map((g) => g.id)).toEqual(['g', 'gx']);
    expect(other.islands).toEqual([{ plane: 0, x: 1, y: 0, group: 'gx' }]);
  });
});
