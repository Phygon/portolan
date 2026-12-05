import { describe, expect, it } from 'vitest';
import {
  boundsOf,
  CELL_W,
  cellCenter,
  cellToPixel,
  HEX_TILE_VERTICES,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
  pixelToCell,
  ROW_STEP_Y,
} from '../src/render/hex.ts';

describe('hex geometry', () => {
  it('maps a cell to its 64x64 box, offset 32 per row', () => {
    expect(cellToPixel(0, 0)).toEqual({ px: 0, py: 0 });
    expect(cellToPixel(1, 0)).toEqual({ px: 64, py: 0 });
    expect(cellToPixel(0, 1)).toEqual({ px: 32, py: -48 });
    expect(cellToPixel(3, 7)).toEqual({ px: 416, py: -336 });
  });

  it('round-trips the centre of every hex back to its cell', () => {
    for (let x = -40; x <= 40; x++) {
      for (let y = -40; y <= 40; y++) {
        const { px, py } = cellCenter(x, y);
        expect(pixelToCell(px, py), `(${x},${y}) at ${px},${py}`).toEqual({
          x,
          y,
        });
      }
    }
  });

  it('round-trips points near the hex edges', () => {
    const offsets: [number, number][] = [
      [32, 20], // upper point, inside
      [32, 44], // lower point, inside
      [6, 32], // left flat side
      [58, 32], // right flat side
      [32, 32], // centre
    ];
    for (let x = -12; x <= 12; x++) {
      for (let y = -12; y <= 12; y++) {
        for (const [dx, dy] of offsets) {
          const { px, py } = cellToPixel(x, y);
          expect(
            pixelToCell(px + dx, py + dy),
            `cell (${x},${y}) offset ${dx},${dy}`,
          ).toEqual({ x, y });
        }
      }
    }
  });

  it('assigns the interlocking band to exactly one neighbour', () => {
    // (40,-8) sits in the band between (0,0), (0,1) and (-1,1). Only (0,1) owns it:
    // (0,0) starts at y=0, and (-1,1) spans x -32..32 at that height.
    expect(pixelToCell(40, -8)).toEqual({ x: 0, y: 1 });

    // And that neighbour is one of the six hex neighbours of (0,0).
    const neighbours = NEIGHBOURS.map(([nx, ny]) => `${nx},${ny}`);
    expect(neighbours).toContain('0,1');
  });

  it('bounds cover the whole 64x64 boxes', () => {
    const bounds = boundsOf([
      { x: 0, y: 0 },
      { x: 2, y: 1 },
    ]);
    expect(bounds).toEqual({ minX: 0, minY: -48, maxX: 224, maxY: 64 });
  });

  it('knows which hex edge faces each neighbour', () => {
    const here = cellCenter(0, 0);
    for (let k = 0; k < NEIGHBOURS.length; k++) {
      const [nx, ny] = NEIGHBOURS[k]!;
      const [a, b] = NEIGHBOUR_EDGES[k]!;
      const [ax, ay] = HEX_VERTICES[a]!;
      const [bx, by] = HEX_VERTICES[b]!;
      const there = cellCenter(nx, ny);
      // the shared edge crosses exactly halfway between the two hex centres
      expect(
        [(ax + bx) / 2, (ay + by) / 2],
        `neighbour ${k} (${nx},${ny})`,
      ).toEqual([(here.px + there.px) / 2, (here.py + there.py) / 2]);
    }
  });

  it('tiling hexagons share edge endpoints with all six neighbours', () => {
    const box = (x: number, y: number): [number, number] => [
      x * CELL_W + y * (CELL_W / 2),
      -y * ROW_STEP_Y,
    ];
    // Both hexagons tile: the art one (what tiles, flat fills and the
    // coastline draw) and the Voronoi one (the hit-test region).
    for (const [name, verts] of [
      ['art', HEX_VERTICES],
      ['tile', HEX_TILE_VERTICES],
    ] as const) {
      for (let k = 0; k < NEIGHBOURS.length; k++) {
        const [nx, ny] = NEIGHBOURS[k]!;
        const [a, b] = NEIGHBOUR_EDGES[k]!;
        const [oa, ob] = NEIGHBOUR_EDGES[(k + 3) % NEIGHBOURS.length]!;
        const [hx, hy] = box(0, 0);
        const [tx, ty] = box(nx, ny);
        const pa = [hx + verts[a]![0], hy + verts[a]![1]];
        const pb = [hx + verts[b]![0], hy + verts[b]![1]];
        const qa = [tx + verts[oa]![0], ty + verts[oa]![1]];
        const qb = [tx + verts[ob]![0], ty + verts[ob]![1]];
        // same edge from both sides, so flat fills leave neither gap nor overlap
        expect(
          Math.hypot(pa[0]! - qb[0]!, pa[1]! - qb[1]!),
          `${name} neighbour ${k} first endpoint`,
        ).toBeLessThan(1e-9);
        expect(
          Math.hypot(pb[0]! - qa[0]!, pb[1]! - qa[1]!),
          `${name} neighbour ${k} second endpoint`,
        ).toBeLessThan(1e-9);
      }
    }
  });

  it('tiling hexagon is 64 wide and 69 1/3 tall: 8/3 px over the art box each end', () => {
    const xs = HEX_TILE_VERTICES.map(([x]) => x);
    const ys = HEX_TILE_VERTICES.map(([, y]) => y);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(64);
    expect(Math.min(...ys)).toBeCloseTo(-8 / 3, 9);
    expect(Math.max(...ys)).toBeCloseTo(200 / 3, 9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(208 / 3, 9);
  });

  it('hexagon outline is pointy top/bottom, 64 wide', () => {
    expect(HEX_VERTICES).toHaveLength(6);
    const xs = HEX_VERTICES.map(([x]) => x);
    const ys = HEX_VERTICES.map(([, y]) => y);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(64);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(64);
  });
});
