import { describe, expect, it } from 'vitest';
import { placeBanner } from '../src/render/banner.ts';
import { cellCenter, pixelToCell } from '../src/render/hex.ts';

const view = { x: -2000, y: -2000, width: 4000, height: 4000 };
const lands = (cells: { x: number; y: number }[]) => (x: number, y: number) =>
  cells.some((c) => c.x === x && c.y === y);

describe('placeBanner', () => {
  it('slides into a bay and stays in the water', () => {
    // a U: the middle of the upper row is water
    const cells = [
      { x: -2, y: 1 },
      { x: 1, y: 1 },
      { x: -1, y: 0 },
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ];
    const spot = placeBanner(cells, 60, 20, lands(cells), view)!;
    const hex = pixelToCell(spot.x, spot.y);
    // the two water hexes between the arms
    expect(hex.y).toBe(1);
    expect([-1, 0]).toContain(hex.x);
  });

  it('takes a side that is on screen', () => {
    const cells = [{ x: 0, y: 0 }];
    const { px, py } = cellCenter(0, 0);
    // only the part below the island is visible
    const below = { x: px - 200, y: py, width: 400, height: 200 };
    const spot = placeBanner(cells, 60, 20, lands(cells), below)!;
    expect(spot.y).toBeGreaterThan(py + 32);
  });
});
