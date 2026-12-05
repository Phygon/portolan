/**
 * Eressea hex geometry, ported from csmapfx `map.cpp` (GetScreenFromHexX/Y,
 * GetHexFromScreenX/Y) and confirmed against the shipped 64x64 terrain tiles.
 *
 * World units, scale 1:
 *   column step      64 px
 *   row step         48 px   (hexes interlock: the drawn hexagon is 64 px tall)
 *   per-row x offset 32 px
 *
 * cell (x, y) -> top-left of its 64x64 hex box:  px = 64x + 32y, py = -48y
 * (CR y grows north, screen y grows down -> the sign flip.)
 */
export const CELL_W = 64;
export const ROW_STEP_Y = 48;
export const ROW_OFFSET_X = 32;
export const HEX_W = 64;
export const HEX_H = 64;

/** Hexagon outline relative to the cell box: pointy top/bottom, flat left/right. */
export const HEX_VERTICES: readonly [number, number][] = [
  [32, 0],
  [64, 16],
  [64, 48],
  [32, 64],
  [0, 48],
  [0, 16],
];

/**
 * The Voronoi cell of a cell centre: the hexagon that tiles the 64x48 grid
 * exactly with corners on three-cell junctions, reaching 8/3 px above and 8/3 px
 * below the 64x64 art box. It is the region `pixelToCell` maps to a cell, kept
 * as a named shape and tested here. Drawing (tiles, flat fills, coastlines) uses
 * the 64x64 art hexagon (HEX_VERTICES) everywhere instead: it tiles exactly too
 * — the "overlap" is only between the 64x48 boxes, not the hexagons — and it is
 * what the tile art and the island outline show. Same vertex order as
 * HEX_VERTICES, so NEIGHBOUR_EDGES indexes both.
 */
export const HEX_TILE_VERTICES: readonly [number, number][] = [
  [32, -8 / 3],
  [64, 56 / 3],
  [64, 136 / 3],
  [32, 200 / 3],
  [0, 136 / 3],
  [0, 56 / 3],
];

/** The six neighbour offsets (east, north-east, north-west, west, south, south-east). */
export const NEIGHBOURS: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

/**
 * Hex edge shared with `NEIGHBOURS[k]`, as indices into `HEX_VERTICES`:
 * east uses the right edge (v1-v2), north-east the upper-right one (v0-v1),
 * and so on. `test/hex.test.ts` checks each edge midpoint against the midpoint
 * of the two cell centres, which is what an island outline needs to skip the
 * seams between two cells of the same island.
 */
export const NEIGHBOUR_EDGES: readonly [number, number][] = [
  [1, 2],
  [0, 1],
  [5, 0],
  [4, 5],
  [3, 4],
  [2, 3],
];

export interface Point {
  px: number;
  py: number;
}

export interface Cell {
  x: number;
  y: number;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function cellToPixel(x: number, y: number): Point {
  // `0 - …` instead of `-…` so a y of 0 never becomes -0.
  return { px: x * CELL_W + y * ROW_OFFSET_X, py: 0 - y * ROW_STEP_Y };
}

/** Inverse of `cellToPixel` + hexagon shape; same math as csmapfx. */
export function pixelToCell(px: number, py: number): Cell {
  const fy = py / ROW_STEP_Y;
  let row = Math.floor(fy);
  const fx = px / CELL_W + row / 2 + 0.5;
  if (fy - row < 0.3 - 0.6 * Math.abs(fx - Math.floor(fx) - 0.5)) row--;

  // `-0` would break equality against a plain 0.
  const y = row === 0 ? 0 : -row;
  const x = Math.floor(px / CELL_W - y / 2);
  return { x, y };
}

export function boundsOf(cells: Iterable<{ x: number; y: number }>): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const c of cells) {
    const { px, py } = cellToPixel(c.x, c.y);
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px + HEX_W > maxX) maxX = px + HEX_W;
    if (py + HEX_H > maxY) maxY = py + HEX_H;
  }

  if (!Number.isFinite(minX)) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  return { minX, minY, maxX, maxY };
}

/** Centre point of a hex, handy for labels and hit-test tests. */
export function cellCenter(x: number, y: number): Point {
  const { px, py } = cellToPixel(x, y);
  return { px: px + HEX_W / 2, py: py + HEX_H / 2 };
}
