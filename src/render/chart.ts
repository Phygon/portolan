import type { Region, Terrain } from '../model.ts';
import {
  CELL_W,
  cellCenter,
  cellToPixel,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
} from './hex.ts';
import { cellId } from './islands.ts';
import { CHART_FONT, flatColor, type OceanShade } from './map-style.ts';
import { shoreEdges } from './shipping.ts';
import { pickBucket } from './sprites.ts';

/**
 * The „Seekarte" look (DESIGN.md §15): night-dark paper with the wind net of a
 * portolan chart, and on it the known hexes in watercolour with ink symbols.
 * Every cell is opaque, so the paper only has to be painted where nothing is
 * known and no mask is needed to separate the two.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Off = OffscreenCanvasRenderingContext2D;

const INK = '#4a3018';
const NIGHT = {
  paper: '#3a2e25',
  ink: '#d8b67a',
  green: '#8fae86',
  red: '#d07a5c',
};
/** World px a cell may paint past its box, so that neighbours overlap without a seam. */
export const CHART_PAD = 2;

const SEA: ReadonlySet<Terrain | undefined> = new Set<Terrain>([
  'ocean',
  'mahlstrom',
]);

/** Repeatable noise in 0..1: the same hex always gets the same drawing. */
const rand = (x: number, y: number, s: number): number => {
  let h =
    Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 69069);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// ------------------------------------------------------------------- the paper

/** Value noise that repeats after `f` cells, so the paper tiles without a seam. */
function noise(u: number, v: number, f: number, s: number): number {
  const [x, y] = [u * f, v * f];
  const [xi, yi] = [Math.floor(x), Math.floor(y)];
  const ease = (t: number) => t * t * (3 - 2 * t);
  const [tx, ty] = [ease(x - xi), ease(y - yi)];
  const at = (i: number, j: number) => rand((xi + i) % f, (yi + j) % f, s);
  const a = at(0, 0) + (at(1, 0) - at(0, 0)) * tx;
  const b = at(0, 1) + (at(1, 1) - at(0, 1)) * tx;
  return a + (b - a) * ty;
}

const PAPER = 768;
let paper: OffscreenCanvas | null = null;

function nightPaper(): OffscreenCanvas {
  if (paper) return paper;
  paper = new OffscreenCanvas(PAPER, PAPER);
  const pc = paper.getContext('2d')!;
  const img = pc.createImageData(PAPER, PAPER);
  for (let j = 0; j < PAPER; j++)
    for (let i = 0; i < PAPER; i++) {
      const [u, v] = [i / PAPER, j / PAPER];
      const n =
        (noise(u, v, 3, 1) - 0.5) * 5 +
        (noise(u, v, 9, 2) - 0.5) * 3.5 +
        (noise(u, v, 40, 3) - 0.5) * 2 +
        (rand(i, j, 4) - 0.5) * 2;
      const o = (j * PAPER + i) * 4;
      img.data[o] = 64 + n;
      img.data[o + 1] = 49 + n;
      img.data[o + 2] = 33 + n;
      img.data[o + 3] = 255;
    }
  pc.putImageData(img, 0, 0);
  return paper;
}

export interface Rose {
  x: number;
  y: number;
  r: number;
}

/**
 * The compass rose goes where the known map leaves the most room: the best of
 * a coarse grid of spots, or the lower right corner outside a map without a gap.
 */
export function placeRose(
  centres: readonly (readonly [number, number])[],
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
): Rose {
  const { minX, minY, maxX, maxY } = bounds;
  const reach = Math.max(500, Math.max(maxX - minX, maxY - minY) * 0.08);
  let best = { x: 0, y: 0, d: 0 };
  for (let i = 1; i < 12; i++)
    for (let j = 1; j < 12; j++) {
      const x = minX + ((maxX - minX) * i) / 12;
      const y = minY + ((maxY - minY) * j) / 12;
      // near the rim is fine, but the middle of a gap is better
      let d = Math.min(x - minX, maxX - x, y - minY, maxY - y) + reach * 0.4;
      for (const [cx, cy] of centres) {
        d = Math.min(d, Math.hypot(cx - x, cy - y));
        if (d <= best.d) break;
      }
      if (d > best.d) best = { x, y, d };
    }
  if (best.d < reach * 0.5)
    return { x: maxX + reach, y: maxY - reach, r: reach * 0.7 };
  return { x: best.x, y: best.y, r: Math.min(reach, best.d * 0.7) };
}

interface Backdrop {
  /** nodes of the wind net: the middle and 16 on the circle around it */
  nodes: [number, number][];
  rose: Rose;
  /** cells with an unknown neighbour */
  rim: Region[];
}
// The region list of a plane is built once per load, so it can carry the cache.
const backdrops = new WeakMap<readonly Region[], Backdrop>();

function backdrop(regions: readonly Region[]): Backdrop {
  const cached = backdrops.get(regions);
  if (cached) return cached;

  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const cells = new Set<number>();
  const centres = regions.map((r): [number, number] => {
    cells.add(cellId(r.x, r.y));
    const { px, py } = cellCenter(r.x, r.y);
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
    return [px, py];
  });
  const middle: [number, number] = [(minX + maxX) / 2, (minY + maxY) / 2];
  const ring = Math.max(900, Math.max(maxX - minX, maxY - minY) * 0.5);
  const nodes: [number, number][] = [middle];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    nodes.push([
      middle[0] + Math.sin(a) * ring,
      middle[1] - Math.cos(a) * ring,
    ]);
  }

  const made: Backdrop = {
    nodes,
    rose: placeRose(centres, { minX, minY, maxX, maxY }),
    rim: regions.filter((r) =>
      NEIGHBOURS.some(([dx, dy]) => !cells.has(cellId(r.x + dx, r.y + dy))),
    ),
  };
  backdrops.set(regions, made);
  return made;
}

/**
 * Paint the paper with everything below the cells over the whole canvas.
 * `s` is canvas px per world px, `(ox, oy)` the world origin on the canvas.
 */
export function drawChartPaper(
  ctx: Ctx,
  regions: readonly Region[],
  s: number,
  ox: number,
  oy: number,
  /** width of the net's lines in canvas px */
  line: number,
): void {
  const { width, height } = ctx.canvas;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // The grain moves with the map but keeps its size across zooms, within ±√2.
  const grain = s / 2 ** Math.round(Math.log2(s));
  const pattern = ctx.createPattern(nightPaper(), 'repeat');
  pattern?.setTransform(new DOMMatrix([grain, 0, 0, grain, ox, oy]));
  ctx.fillStyle = pattern ?? NIGHT.paper;
  ctx.fillRect(0, 0, width, height);

  if (regions.length > 0) {
    const { nodes, rose, rim } = backdrop(regions);
    drawNet(ctx, nodes, s, ox, oy, line);
    drawRose(ctx, ox + rose.x * s, oy + rose.y * s, rose.r * s);
    if (s * CELL_W >= RIM_MIN_PX) drawRim(ctx, rim, s, ox, oy);
  }
  ctx.restore();
}

/** Every node joined with every other: gold main winds, then green, then red. */
function drawNet(
  ctx: Ctx,
  nodes: readonly [number, number][],
  s: number,
  ox: number,
  oy: number,
  line: number,
): void {
  ctx.lineWidth = line;
  nodes.forEach(([ax, ay], i) => {
    for (let j = i + 1; j < nodes.length; j++) {
      const [bx, by] = nodes[j]!;
      const step = i === 0 ? j - 1 : j - i;
      const main = i === 0 && step % 4 === 0;
      ctx.globalAlpha = main ? 0.4 : 0.26;
      ctx.strokeStyle = main
        ? NIGHT.ink
        : step % 2 === 0
          ? NIGHT.green
          : NIGHT.red;
      ctx.beginPath();
      ctx.moveTo(ox + ax * s, oy + ay * s);
      ctx.lineTo(ox + bx * s, oy + by * s);
      ctx.stroke();
    }
  });
  ctx.globalAlpha = 1;
}

function drawRose(ctx: Ctx, x: number, y: number, r: number): void {
  if (r < 14) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = 0.8;
  ctx.strokeStyle = NIGHT.ink;
  ctx.lineWidth = Math.max(1, r / 90);
  for (const q of [0.72, 0.66, 0.28]) {
    ctx.beginPath();
    ctx.arc(0, 0, r * q, 0, Math.PI * 2);
    ctx.stroke();
  }
  const star = (
    count: number,
    len: number,
    wide: number,
    turn: number,
    tone: string,
  ) => {
    for (let i = 0; i < count; i++) {
      ctx.save();
      ctx.rotate(turn + (i * Math.PI * 2) / count);
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -r * len);
        ctx.lineTo(side * r * wide, -r * wide);
        ctx.lineTo(0, 0);
        ctx.closePath();
        ctx.fillStyle = side < 0 ? tone : NIGHT.paper;
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  };
  star(8, 0.5, 0.07, Math.PI / 8, NIGHT.red);
  star(4, 0.64, 0.1, Math.PI / 4, NIGHT.green);
  star(4, 0.86, 0.12, 0, NIGHT.ink);
  ctx.fillStyle = NIGHT.ink;
  ctx.font = `600 ${r * 0.2}px ${CHART_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [
    ['N', 0, -1],
    ['O', 1, 0],
    ['S', 0, 1],
    ['W', -1, 0],
  ].forEach(([t, dx, dy]) => {
    ctx.fillText(t as string, (dx as number) * r, (dy as number) * r);
  });
  ctx.restore();
}

/** Below this hex size the soft rim is less than a pixel wide. */
const RIM_MIN_PX = 12;
const RIM_PAD = 8;

/** A soft edge around the known map: each outer cell once, slightly blurred. */
function drawRim(
  ctx: Ctx,
  rim: readonly Region[],
  s: number,
  ox: number,
  oy: number,
): void {
  const { width, height } = ctx.canvas;
  const bucket = pickBucket(CELL_W * s);
  const size = (CELL_W + 2 * RIM_PAD) * s;
  for (const region of rim) {
    const { px, py } = cellToPixel(region.x, region.y);
    const x = ox + (px - RIM_PAD) * s;
    const y = oy + (py - RIM_PAD) * s;
    if (x > width || y > height || x + size < 0 || y + size < 0) continue;
    const color = flatColor('chart', region.terrain);
    const soft = tile(`rim:${color}`, bucket, RIM_PAD, (c) => {
      c.filter = `blur(${(1.8 * bucket) / CELL_W}px)`;
      c.fillStyle = color;
      c.strokeStyle = color;
      c.lineWidth = 4;
      c.beginPath();
      hex(c);
      c.fill();
      c.stroke();
    });
    ctx.drawImage(soft, x, y, size, size);
  }
}

// ------------------------------------------------------------------- the cells

const TILE_CACHE_PX = 24_000_000; // about 96 MB
const tiles = new Map<string, OffscreenCanvas>();
let tilePixels = 0;

/**
 * A cached drawing of one cell, painted in world px at the bucket's resolution.
 * Neighbour masks and symbol variants repeat, so a whole map needs a few hundred.
 */
function tile(
  key: string,
  bucket: number,
  pad: number,
  paint: (c: Off) => void,
): OffscreenCanvas {
  const full = `${key}:${bucket}`;
  const cached = tiles.get(full);
  if (cached) return cached;
  const k = bucket / CELL_W;
  const side = Math.round((CELL_W + 2 * pad) * k);
  if (tilePixels + side * side > TILE_CACHE_PX) {
    tiles.clear();
    tilePixels = 0;
  }
  const canvas = new OffscreenCanvas(side, side);
  const c = canvas.getContext('2d')!;
  c.setTransform(k, 0, 0, k, pad * k, pad * k);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = INK;
  paint(c);
  tiles.set(full, canvas);
  tilePixels += side * side;
  return canvas;
}

function hex(c: Off, x = 0, y = 0): void {
  HEX_VERTICES.forEach(([vx, vy], i) => {
    if (i) c.lineTo(x + vx, y + vy);
    else c.moveTo(x + vx, y + vy);
  });
  c.closePath();
}

function line(c: Off, pts: number[], width = 0.9): void {
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i]!, pts[i + 1]!);
  c.stroke();
}
function curve(
  c: Off,
  x0: number,
  y0: number,
  cx: number,
  cy: number,
  x1: number,
  y1: number,
  width = 0.9,
): void {
  c.lineWidth = width;
  c.beginPath();
  c.moveTo(x0, y0);
  c.quadraticCurveTo(cx, cy, x1, y1);
  c.stroke();
}

/** A mountain, hatched on its shaded side; (x, y) is the middle of its foot. */
function peak(
  c: Off,
  x: number,
  y: number,
  w: number,
  h: number,
  light = '#e3d3ae',
): void {
  c.beginPath();
  c.moveTo(x - w, y);
  c.lineTo(x - w * 0.3, y - h * 0.72);
  c.lineTo(x, y - h);
  c.lineTo(x + w * 0.42, y - h * 0.5);
  c.lineTo(x + w, y);
  c.fillStyle = light;
  c.fill();
  c.lineWidth = 1.1;
  c.stroke();
  for (let i = 1; i <= 4; i++) {
    const t = i / 5;
    line(
      c,
      [
        x + w * t * 0.75,
        y - h * (1 - t),
        x + w * t * 0.75 - w * 0.14,
        y - h * (1 - t) * 0.35,
      ],
      0.7,
    );
  }
}
function tree(c: Off, x: number, y: number, r: number): void {
  line(c, [x, y, x, y - r * 0.9], 1);
  c.beginPath();
  c.arc(x, y - r * 1.6, r, 0, Math.PI * 2);
  c.fillStyle = '#8b9b61';
  c.fill();
  c.lineWidth = 0.9;
  c.stroke();
  c.beginPath();
  c.arc(x, y - r * 1.6, r * 0.6, -0.4, 1.3);
  c.stroke();
}
const hill = (c: Off, x: number, y: number, w: number) => {
  curve(c, x - w, y, x, y - w * 1.3, x + w, y, 1.1);
  line(c, [x + w * 0.35, y - w * 0.4, x + w * 0.5, y - w * 0.1], 0.7);
};
const tuft = (c: Off, x: number, y: number, r: number) => {
  for (const d of [-0.7, 0, 0.7]) line(c, [x, y, x + d * r, y - r], 0.9);
};

/**
 * The wall of fire: rows of ink-drawn tongues that fill the whole hex, each row
 * standing in front of the one above. The pattern repeats every 32 px across and
 * 48 px down, so it runs on without a seam into the hexes next to it.
 */
function paintFire(c: Off): void {
  c.save();
  c.beginPath();
  hex(c);
  c.clip();
  c.fillStyle = '#8a2f1c';
  c.fill();
  c.strokeStyle = '#5a1c0e';
  c.lineWidth = 0.6;
  for (let row = 0; row <= 5; row++) {
    const foot = row * 16 + 4;
    for (let col = -1; col <= 4; col++) {
      const x = col * 16 + (row % 3) * 5;
      const h = col % 2 ? 19 : 26;
      const lean = col % 2 ? -2 : 3;
      const fire = c.createLinearGradient(0, foot - h, 0, foot);
      fire.addColorStop(0, '#c4502c');
      fire.addColorStop(0.5, '#dd8a48');
      fire.addColorStop(1, '#f0c77c');
      c.fillStyle = fire;
      c.beginPath();
      c.moveTo(x, foot);
      c.bezierCurveTo(x - 11, foot - 3, x - 4, foot - 13, x + lean, foot - h);
      c.bezierCurveTo(x + lean, foot - h + 9, x + 11, foot - 6, x, foot);
      c.fill();
      c.stroke();
    }
  }
  c.restore();
}

/** Ink symbols in three variants; the middle of the hex stays free for the name. */
function symbols(c: Off, terrain: Terrain, v: number): void {
  const j = (i: number, amount: number) => (rand(i, v, 77) - 0.5) * 2 * amount;
  switch (terrain) {
    case 'mountain':
      peak(c, 23 + j(1, 2), 25, 9, 13 + j(2, 2));
      peak(c, 38 + j(3, 3), 26, 11, 17 + j(4, 2));
      peak(c, 30 + j(5, 8), 57, 8, 9);
      break;
    case 'highland':
      hill(c, 24 + j(1, 3), 22, 8);
      hill(c, 40 + j(2, 3), 24, 9);
      hill(c, 32 + j(3, 9), 55, 8);
      break;
    case 'forest':
      for (const [i, x, y] of [
        [1, 22, 23],
        [2, 32, 18],
        [3, 42, 23],
        [4, 25, 56],
        [5, 37, 57],
      ] as const)
        tree(c, x + j(i, 2), y + j(i + 9, 1.5), 4);
      break;
    case 'swamp':
      for (const [i, x, y] of [
        [1, 22, 20],
        [2, 40, 19],
        [3, 31, 24],
        [4, 24, 52],
        [5, 39, 54],
      ] as const) {
        tuft(c, x + j(i, 3), y, 5);
        line(c, [x + j(i, 3) - 6, y + 1.5, x + j(i, 3) + 6, y + 1.5], 0.7);
      }
      break;
    case 'desert':
      c.fillStyle = INK;
      for (let i = 0; i < 16; i++) {
        const top = i % 2 === 0;
        c.beginPath();
        c.arc(
          16 + rand(i, v, 5) * 32,
          (top ? 12 : 48) + rand(i, v, 6) * 9,
          0.6,
          0,
          7,
        );
        c.fill();
      }
      curve(c, 16, 21, 24 + j(1, 2), 13, 34, 20);
      curve(c, 28, 54, 37 + j(2, 2), 47, 46, 53);
      break;
    case 'plains':
      for (const [i, x, y] of [
        [1, 24, 18],
        [2, 41, 21],
        [3, 33, 55],
      ] as const)
        tuft(c, x + j(i, 5), y + j(i + 4, 2), 3);
      break;
    case 'glacier':
    case 'iceberg':
      peak(c, 25 + j(1, 2), 25, 9, 14, '#f4f3ea');
      peak(c, 40 + j(2, 2), 25, 8, 11, '#f4f3ea');
      line(c, [24, 53, 30, 50, 34, 54, 41, 51], 0.8);
      break;
    case 'packice':
    case 'icefloe':
      line(c, [18, 22, 27, 17, 34, 23, 45, 18], 0.8);
      line(c, [27, 17, 29, 11], 0.8);
      line(c, [22, 50, 32, 54, 43, 49], 0.8);
      break;
    case 'volcano':
    case 'volcanoActive':
      peak(c, 32, 27, 14, 15, terrain === 'volcano' ? '#d8c39e' : '#dd9c6c');
      if (terrain === 'volcanoActive') {
        curve(c, 32, 11, 24, 8, 31, 4, 1.2);
        curve(c, 33, 11, 42, 8, 36, 3, 1.2);
      }
      break;
    case 'fog':
    case 'fogDense':
      for (const y of [18, 23, 50]) curve(c, 18, y, 32, y - 5, 46, y, 0.8);
      break;
    case 'mahlstrom': {
      c.lineWidth = 1.2;
      c.beginPath();
      for (let a = 0; a < 17; a += 0.25) {
        const r = 2 + a * 1.1;
        c.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r * 0.9);
      }
      c.stroke();
      break;
    }
  }
}

/** The hex edges whose neighbour bit is set, as one path. */
function maskedEdges(mask: number): Path2D {
  const path = new Path2D();
  NEIGHBOURS.forEach((_, k) => {
    if (!(mask & (1 << k))) return;
    const [a, b] = NEIGHBOUR_EDGES[k]!;
    path.moveTo(...HEX_VERTICES[a]!);
    path.lineTo(...HEX_VERTICES[b]!);
  });
  return path;
}

/** Fill the hex a little past its edge and rule a faint grid over it. */
function ground(c: Off, color: string, grid: number): void {
  c.beginPath();
  hex(c);
  c.fillStyle = color;
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.2;
  c.stroke();
  c.strokeStyle = INK;
  c.globalAlpha = grid;
  c.lineWidth = 0.7;
  c.stroke();
  c.globalAlpha = 1;
}

const COAST_WIDTH = 2.2;
/** Distance from the coast and strength of the shorelines in the water. */
const SHORELINES = [
  [17, 0.3],
  [11, 0.45],
  [5.5, 0.62],
] as const;

function paintSea(c: Off, color: string, land: number): void {
  ground(c, color, 0.13);
  if (!land) return;
  const shore = maskedEdges(land);
  // A line at distance d is the rim of a stroke 2d wide: draw it on its own
  // canvas and rub out the inside, from the farthest line to the nearest.
  const lines = new OffscreenCanvas(c.canvas.width, c.canvas.height);
  const lc = lines.getContext('2d')!;
  lc.setTransform(c.getTransform());
  lc.lineCap = 'round';
  lc.lineJoin = 'round';
  lc.strokeStyle = INK;
  lc.beginPath();
  hex(lc);
  lc.clip();
  for (const [d, alpha] of SHORELINES) {
    lc.globalCompositeOperation = 'source-over';
    lc.globalAlpha = alpha;
    lc.lineWidth = 2 * d + 0.9;
    lc.stroke(shore);
    lc.globalCompositeOperation = 'destination-out';
    lc.globalAlpha = 1;
    lc.lineWidth = 2 * d - 0.9;
    lc.stroke(shore);
  }
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.drawImage(lines, 0, 0);
  c.restore();
  // Land draws the same line from its side: whichever cell comes last, the
  // coast stays whole.
  c.lineWidth = COAST_WIDTH;
  c.stroke(shore);
}

/**
 * Draw one cell into its box at `(x, y)`, `size` wide in the units of the
 * current transform; `tilePx` is the same width in device px.
 */
export function drawChartCell(
  ctx: Ctx,
  region: Region,
  shade: OceanShade,
  isLand: (x: number, y: number) => boolean,
  terrainAt: (x: number, y: number) => Terrain | undefined,
  x: number,
  y: number,
  size: number,
  tilePx: number,
): void {
  const bucket = pickBucket(tilePx);
  const pad = (CHART_PAD * size) / CELL_W;
  const put = (key: string, paint: (c: Off) => void): void => {
    const t = tile(key, bucket, CHART_PAD, paint);
    ctx.drawImage(t, x - pad, y - pad, size + 2 * pad, size + 2 * pad);
  };
  const mask = (match: (nx: number, ny: number) => boolean): number =>
    NEIGHBOURS.reduce(
      (bits, [dx, dy], k) =>
        match(region.x + dx, region.y + dy) ? bits | (1 << k) : bits,
      0,
    );

  const { terrain } = region;
  const color = flatColor('chart', terrain, shade);
  if (SEA.has(terrain)) {
    const land = mask(isLand);
    put(`sea:${color}:${land}`, (c) => paintSea(c, color, land));
    if (terrain === 'mahlstrom') put('whirl', (c) => symbols(c, terrain, 0));
    return;
  }

  const variant = Math.floor(rand(region.x, region.y, 3) * 3);
  put(`${terrain}:${variant}`, (c) => {
    ground(c, color, 0.24);
    if (terrain === 'firewall') {
      paintFire(c);
      return;
    }
    c.globalAlpha = 0.72;
    symbols(c, terrain, variant);
  });
  // Only towards water: where the map ends, nobody knows the coast yet.
  const coast = isLand(region.x, region.y)
    ? mask((nx, ny) => SEA.has(terrainAt(nx, ny)))
    : 0;
  if (coast)
    put(`coast:${coast}`, (c) => {
      c.lineWidth = COAST_WIDTH;
      c.stroke(maskedEdges(coast));
    });
}

/** A dotted strip of sand in the water along the coast of a land hex. */
export function drawBeach(
  ctx: Ctx,
  region: Region,
  terrainAt: (x: number, y: number) => Terrain | undefined,
  sand: string,
): void {
  const inner = shoreEdges(region, terrainAt, 0.035);
  const middle = shoreEdges(region, terrainAt, 0.13);
  const outer = shoreEdges(region, terrainAt, 0.22);
  ctx.lineCap = 'round';
  inner.forEach(([ax, ay, bx, by], i) => {
    const [cx, cy, dx, dy] = outer[i]!;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.lineTo(dx, dy);
    ctx.lineTo(cx, cy);
    ctx.closePath();
    ctx.fillStyle = sand;
    ctx.fill();
    ctx.setLineDash([]);
    ctx.strokeStyle = sand;
    ctx.lineWidth = 0.6;
    ctx.stroke();

    // zero-length dashes with round caps are dots
    const [mx, my, nx, ny] = middle[i]!;
    ctx.setLineDash([0, 3.4]);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(nx, ny);
    ctx.stroke();
  });
}
