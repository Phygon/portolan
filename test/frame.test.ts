import { describe, expect, it } from 'vitest';
import {
  columnMarks,
  placeCartouche,
  rowMarks,
  rulerStep,
} from '../src/render/frame.ts';
import { cellCenter } from '../src/render/hex.ts';

describe('ruler', () => {
  it('labels fewer hexes the smaller they get', () => {
    expect(rulerStep(64, 36)).toBe(1);
    expect(rulerStep(10, 36)).toBe(5);
    expect(rulerStep(1, 36)).toBe(50);
  });

  it('names the column that passes through each hex centre', () => {
    for (const [x, y] of [
      [3, 0],
      [-2, 5],
      [7, -4],
    ] as const) {
      const { px, py } = cellCenter(x, y);
      const mark = columnMarks(py, px - 200, px + 200, 1).find(
        (m) => m.mid === px,
      );
      expect(mark?.value).toBe(x);
      expect([mark?.from, mark?.to]).toEqual([px - 32, px + 32]);
    }
  });

  it('counts rows upwards and keeps their fields together', () => {
    const rows = rowMarks(cellCenter(0, 4).py, cellCenter(0, -4).py, 2);
    for (const mark of rows) {
      expect(mark.mid).toBe(cellCenter(0, mark.value).py);
      expect(mark.to).toBe(mark.mid + 24);
      expect(mark.to - mark.from).toBe(96);
    }
  });
});

describe('placeCartouche', () => {
  const map = { width: 1000, height: 800 };

  it('takes the corner without land', () => {
    const cells = [
      { x: 100, y: 100, land: true },
      { x: 900, y: 100, land: true },
      { x: 100, y: 700, land: true },
      { x: 900, y: 700, land: false },
    ];
    const place = placeCartouche(map, 64, cells)!;
    expect(place.x).toBeGreaterThan(500);
    expect(place.y).toBeGreaterThan(400);
  });

  it('does not clip a hex whose centre lies just outside', () => {
    // the plate of the bottom right corner starts at about x 687, y 598
    const cells = [
      { x: 100, y: 100, land: false },
      { x: 900, y: 100, land: false },
      { x: 100, y: 700, land: false },
      { x: 670, y: 580, land: true },
    ];
    expect(placeCartouche(map, 64, cells)!.y).toBeLessThan(100);
  });

  it('gives up on a picture that is too small', () => {
    expect(placeCartouche({ width: 200, height: 150 }, 16, [])).toBeUndefined();
  });
});
