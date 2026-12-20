import { describe, expect, test } from 'vitest';
import type { Region, Terrain } from '../src/model.ts';
import {
  expandIslands,
  extendSelection,
  invertSelection,
  paintCell,
  parseSelectionKey,
  selectAll,
  selectAllIslands,
  selectionBounds,
  selectionCells,
  selectionKey,
  toggleCell,
} from '../src/render/selection.ts';

const region = (x: number, y: number, terrain: Terrain = 'plains'): Region => ({
  x,
  y,
  plane: 0,
  terrain,
});

// A 3x3 patch with a sea hex at (1, 1) and a firewall at (2, 1): land is the
// ring around the sea, the firewall is not land (FLOOD_STOP).
const patch: Region[] = [
  region(0, 0),
  region(1, 0),
  region(2, 0),
  region(0, 1),
  region(1, 1, 'ocean'),
  region(2, 1, 'firewall'),
  region(0, 2),
  region(1, 2),
  region(2, 2),
];

describe('selection keys', () => {
  test('round-trip through parseSelectionKey', () => {
    expect(parseSelectionKey(selectionKey(-3, 7, 2))).toEqual({
      x: -3,
      y: 7,
      plane: 2,
    });
    expect(parseSelectionKey('1,2')).toBeUndefined();
    expect(parseSelectionKey('a,b,c')).toBeUndefined();
  });

  test('toggle adds then removes without mutating the input', () => {
    const empty = new Set<string>();
    const one = toggleCell(empty, 1, 1, 0);
    expect(empty.size).toBe(0);
    expect(one).toEqual(new Set([selectionKey(1, 1, 0)]));
    expect(toggleCell(one, 1, 1, 0).size).toBe(0);
  });

  test('paintCell is idempotent in the drag direction', () => {
    const added = paintCell(new Set(), 1, 1, 0, true);
    expect(paintCell(added, 1, 1, 0, true)).toEqual(added);
    expect(paintCell(added, 1, 1, 0, false).size).toBe(0);
  });
});

describe('selection operations', () => {
  test('selectAll covers every region, selectAllIslands only land', () => {
    expect(selectAll(patch).size).toBe(patch.length);
    const islands = selectAllIslands(patch);
    expect(islands.size).toBe(7);
    expect(islands.has(selectionKey(1, 1, 0))).toBe(false); // Ozean
    expect(islands.has(selectionKey(2, 1, 0))).toBe(false); // Feuerwand
    expect(islands.has(selectionKey(0, 0, 0))).toBe(true);
  });

  test('invertSelection is the complement within the regions', () => {
    const one = new Set([selectionKey(0, 0, 0)]);
    const inverted = invertSelection(one, patch);
    expect(inverted.size).toBe(patch.length - 1);
    expect(inverted.has(selectionKey(0, 0, 0))).toBe(false);
    expect(invertSelection(inverted, patch)).toEqual(one);
  });

  test('extendSelection adds one ring of existing neighbours only', () => {
    const centre = new Set([selectionKey(1, 1, 0)]);
    const grown = extendSelection(centre, patch);
    expect(grown.size).toBe(7); // centre + 6 neighbours, all present
    expect(grown.has(selectionKey(1, 1, 0))).toBe(true);
    // a corner grows to its three existing neighbours, no phantom cells
    const corner = extendSelection(new Set([selectionKey(0, 0, 0)]), patch);
    expect(corner).toEqual(
      new Set([
        selectionKey(0, 0, 0),
        selectionKey(1, 0, 0),
        selectionKey(0, 1, 0),
      ]),
    );
  });

  test('expandIslands grows a land hex to its landmass, sea stays', () => {
    const sea = expandIslands(new Set([selectionKey(1, 1, 0)]), patch);
    expect(sea).toEqual(new Set([selectionKey(1, 1, 0)]));
    const land = expandIslands(new Set([selectionKey(0, 0, 0)]), patch);
    expect(land.size).toBe(7);
    expect(land.has(selectionKey(2, 1, 0))).toBe(false); // Feuerwand
  });
});

describe('selection geometry', () => {
  test('selectionCells filters by plane', () => {
    const mixed = new Set([selectionKey(1, 2, 0), selectionKey(3, 4, 1)]);
    expect(selectionCells(mixed, 0)).toEqual([{ x: 1, y: 2 }]);
    expect(selectionCells(mixed, 1)).toEqual([{ x: 3, y: 4 }]);
  });

  test('selectionBounds is undefined when empty and spans the hexes', () => {
    expect(selectionBounds(new Set(), 0)).toBeUndefined();
    const bounds = selectionBounds(new Set([selectionKey(0, 0, 0)]), 0);
    expect(bounds).toEqual({ minX: 0, minY: 0, maxX: 64, maxY: 64 });
  });
});
