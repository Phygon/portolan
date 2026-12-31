import type { Region, Terrain } from '../model.ts';
import {
  HEX_WINDS,
  placeRose,
  type Rose,
  windNetNodes,
} from './chart-layout.ts';
import {
  CELL_W,
  cellCenter,
  cellToPixel,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
  ROW_STEP_Y,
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

export { placeRose, type Rose } from './chart-layout.ts';

interface Backdrop {
  /** nodes of the wind net: the middle and 12 on the circle around it */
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
  const nodes = windNetNodes({ minX, minY, maxX, maxY }, centres);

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
  /** the six hex directions on the rose, else N/O/S/W */
  hexRose = true,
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
    drawRose(ctx, ox + rose.x * s, oy + rose.y * s, rose.r * s, hexRose);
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
      const main = i === 0 && step % 2 === 0; // the hex directions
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

function drawRose(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  hexRose: boolean,
): void {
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
  if (hexRose) {
    // six long points along the hex directions, six short ones between them
    star(6, 0.56, 0.08, 0, NIGHT.green);
    star(6, 0.88, 0.12, Math.PI / 2, NIGHT.ink);
  } else {
    star(8, 0.5, 0.07, Math.PI / 8, NIGHT.red);
    star(4, 0.64, 0.1, Math.PI / 4, NIGHT.green);
    star(4, 0.86, 0.12, 0, NIGHT.ink);
  }
  ctx.fillStyle = NIGHT.ink;
  ctx.font = `600 ${r * (hexRose ? 0.19 : 0.2)}px ${CHART_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // anticlockwise from east, evenly spaced
  const winds = hexRose ? HEX_WINDS : ['O', 'N', 'W', 'S'];
  winds.forEach((wind, i) => {
    const a = (i * Math.PI * 2) / winds.length;
    const at = r * (hexRose ? 1.04 : 1);
    ctx.fillText(wind, Math.cos(a) * at, -Math.sin(a) * at);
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
    const color =
      region.terrain === 'firewall'
        ? FIRE_GROUND
        : flatColor('chart', region.terrain);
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
function fir(c: Off, x: number, y: number, r: number): void {
  line(c, [x, y, x, y - r * 0.6], 1);
  c.beginPath();
  c.moveTo(x, y - r * 3);
  c.lineTo(x + r * 0.9, y - r * 0.5);
  c.lineTo(x - r * 0.9, y - r * 0.5);
  c.closePath();
  c.fillStyle = '#7d9060';
  c.fill();
  c.lineWidth = 0.9;
  c.stroke();
  line(c, [x + r * 0.1, y - r * 1.7, x + r * 0.45, y - r * 1.1], 0.7);
}
const hill = (c: Off, x: number, y: number, w: number) => {
  curve(c, x - w, y, x, y - w * 1.3, x + w, y, 1.1);
  line(c, [x + w * 0.35, y - w * 0.4, x + w * 0.5, y - w * 0.1], 0.7);
};
const tuft = (c: Off, x: number, y: number, r: number) => {
  for (const d of [-0.7, 0, 0.7]) line(c, [x, y, x + d * r, y - r], 0.9);
};

// ------------------------------------------------------------ the wall of fire

/** Burnt-out earth under the flames. */
const FIRE_GROUND = '#5b514b';
/** World px the flames may rise past the box of their hex. */
const FIRE_PAD = 20;
/** Glow, ink rim, then the three colours of the flames from outside to core. */
const FIRE_LAYERS = 5;
const FLAMES = [
  { fill: '#b43d20', width: 1, height: 1 },
  { fill: '#e07a32', width: 0.72, height: 0.68 },
  { fill: '#f6cc6a', width: 0.42, height: 0.38 },
];

/**
 * The neighbours the wall of a hex runs to. Where three hexes form a triangle,
 * the north-west link is dropped, so that the wall does not knot into a clump.
 */
export function fireLinks(mask: number): number {
  let links = mask;
  if (mask & 0b001010) links &= ~0b000100;
  if (mask & 0b010001) links &= ~0b100000;
  return links;
}

/** Ash on the burnt ground: charred blotches, pale flakes and a few embers. */
function paintAsh(c: Off, seed: number): void {
  c.save();
  c.beginPath();
  hex(c);
  c.clip();
  const dot = (i: number, color: string, min: number, max: number): void => {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(
      rand(i, seed, 81) * CELL_W,
      rand(i, seed, 82) * CELL_W,
      min + rand(i, seed, 83) * (max - min),
      (min + rand(i, seed, 84) * (max - min)) * 0.6,
      rand(i, seed, 85) * Math.PI,
      0,
      Math.PI * 2,
    );
    c.fill();
  };
  for (let i = 0; i < 14; i++) dot(i, 'rgba(30,22,18,.3)', 3, 9);
  for (let i = 14; i < 60; i++) dot(i, 'rgba(190,178,166,.45)', 0.4, 1.4);
  for (let i = 60; i < 66; i++) dot(i, '#d8702c', 0.5, 1.1);
  c.restore();
}

/** Places in a hex where a stray fire may burn. */
const EMBER_SPOTS: readonly (readonly [number, number])[] = [
  [14, 24],
  [50, 24],
  [13, 46],
  [51, 46],
  [23, 53],
  [41, 53],
  [32, 57],
  [23, 13],
  [41, 13],
  [32, 10],
];

/** Up to two small fires beside the wall, never on it. */
function paintStrays(c: Off, links: number, seed: number): void {
  const ends = wallEnds(links);
  const off = ([x, y]: readonly [number, number]): boolean =>
    ends.every(([ex, ey]) => {
      const [px, py] = [x - 32, y - 32];
      const t = Math.max(
        0,
        Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey)),
      );
      // the flames of the wall rise higher than they reach down
      const room = py < t * ey ? 18 : 12;
      return Math.hypot(px - t * ex, py - t * ey) > room;
    });
  let spots = EMBER_SPOTS.filter(off);
  const count = Math.min(spots.length, Math.floor(rand(seed, links, 91) * 3));
  for (let i = 0; i < count; i++) {
    const at = Math.floor(rand(seed + i, links, 92) * spots.length);
    const [sx, sy] = spots[at]!;
    // the next one somewhere else
    spots = spots.filter(([ox, oy]) => Math.hypot(ox - sx, oy - sy) > 14);
    // every fire its own: place, size, number of tongues and the way they blow
    const r = (k: number): number => rand(seed * 8 + i, links, k);
    const [x, y] = [sx + (r(93) - 0.5) * 5, sy + (r(94) - 0.5) * 4];
    const size = 0.65 + r(95) * 0.65;
    const tongues = 1 + Math.floor(r(96) * 3);
    const wind = (r(97) - 0.5) * 7;
    const flames = Array.from({ length: tongues }, (_, t) => ({
      dx: (t - (tongues - 1) / 2) * 3.6 * size + (r(100 + t) - 0.5) * 1.5,
      w: (2.3 + r(110 + t) * 1.8) * size,
      h: (6 + r(120 + t) * 8) * size,
      lean: wind + (r(130 + t) - 0.5) * 3,
    }));
    FLAMES.forEach((flame, layer) => {
      c.beginPath();
      for (const { dx, w, h, lean } of flames)
        tongue(
          c,
          x + dx,
          y + 3 - (1 - flame.width) * 2,
          w * flame.width,
          h * flame.height,
          lean * flame.height,
        );
      if (layer === 0) {
        c.strokeStyle = '#4a1c0c';
        c.lineWidth = 1.4;
        c.stroke();
      }
      c.fillStyle = flame.fill;
      c.fill();
    });
  }
}

/** A tongue of flame standing on (x, y). */
function tongue(
  c: Off,
  x: number,
  y: number,
  w: number,
  h: number,
  lean: number,
): void {
  c.moveTo(x, y);
  c.bezierCurveTo(
    x - w,
    y,
    x - w * 0.9,
    y - h * 0.35,
    x - w * 0.25,
    y - h * 0.55,
  );
  c.bezierCurveTo(
    x + w * 0.1,
    y - h * 0.7,
    x + lean * 0.3,
    y - h * 0.8,
    x + lean,
    y - h,
  );
  c.bezierCurveTo(
    x + lean * 0.2,
    y - h * 0.65,
    x + w * 0.5,
    y - h * 0.55,
    x + w * 0.6,
    y - h * 0.45,
  );
  c.quadraticCurveTo(x + w * 0.75, y - h * 0.6, x + w * 0.85, y - h * 0.7);
  c.bezierCurveTo(x + w * 1.05, y - h * 0.3, x + w, y, x, y);
  c.closePath();
}

/**
 * Where the wall of a hex runs to, seen from its middle: halfway to each linked
 * neighbour; a lone hex gets a short piece of its own.
 */
function wallEnds(links: number): [number, number][] {
  const ends = NEIGHBOURS.filter((_, k) => links & (1 << k)).map(
    ([dx, dy]): [number, number] => [
      (dx * CELL_W + (dy * CELL_W) / 2) / 2,
      (-dy * ROW_STEP_Y) / 2,
    ],
  );
  if (!ends.length) ends.push([-14, 0], [14, 0]);
  return ends;
}

/** One layer of the piece of wall in one hex: from the middle to its links. */
function paintFire(c: Off, links: number, seed: number, layer: number): void {
  const ends = wallEnds(links);

  if (layer === 0) {
    c.filter = `blur(${5 * c.getTransform().a}px)`;
    c.strokeStyle = 'rgba(226,96,28,.55)';
    c.lineWidth = 34;
    c.lineCap = 'butt';
    c.beginPath();
    for (const [ex, ey] of ends) {
      c.moveTo(32, 32);
      c.lineTo(32 + ex, 32 + ey);
    }
    c.stroke();
    return;
  }

  const points: [number, number, number][] = [[32, 32, 0]];
  ends.forEach(([ex, ey], e) => {
    const n = Math.ceil(Math.hypot(ex, ey) / 9);
    for (let i = 1; i <= n; i++) {
      const s = e * 16 + i;
      // the point on the border stays put, the neighbour has the same one
      const j = i < n ? 5 : 0;
      points.push([
        32 + (ex * i) / n + (rand(s, seed, 61) - 0.5) * j,
        32 + (ey * i) / n + (rand(s, seed, 62) - 0.5) * j,
        s,
      ]);
    }
  });
  points.sort((a, b) => a[1] - b[1]);

  const flame = FLAMES[Math.max(0, layer - 2)]!;
  c.beginPath();
  for (const [x, y, s] of points) {
    const w = 6 + rand(s, seed, 63) * 3;
    const h = 18 + rand(s, seed, 64) * 14;
    const lean = (rand(s, seed, 65) - 0.4) * 7;
    tongue(
      c,
      x,
      y + 9 - (1 - flame.width) * 4,
      w * flame.width,
      h * flame.height,
      lean * flame.height,
    );
  }
  if (layer === 1) {
    c.strokeStyle = '#4a1c0c';
    c.lineWidth = 2.2;
    c.stroke();
  } else {
    c.fillStyle = flame.fill;
    c.fill();
  }
}

/**
 * The walls of fire, on top of all the cells: flames rise into the hex above.
 * Layer by layer over all of them, so that the pieces merge into one wall.
 * `place` is the top-left corner of a cell box, null for a hex out of sight.
 */
export function drawFireWalls(
  ctx: Ctx,
  regions: readonly Region[],
  terrainAt: (x: number, y: number) => Terrain | undefined,
  place: (region: Region) => readonly [x: number, y: number] | null,
  size: number,
  tilePx: number,
): void {
  const walls: [
    x: number,
    y: number,
    mask: number,
    links: number,
    seed: number,
  ][] = [];
  for (const region of regions) {
    if (region.terrain !== 'firewall') continue;
    const at = place(region);
    if (!at) continue;
    const mask = NEIGHBOURS.reduce(
      (bits, [dx, dy], k) =>
        terrainAt(region.x + dx, region.y + dy) === 'firewall'
          ? bits | (1 << k)
          : bits,
      0,
    );
    const seed = pick(region.x, region.y, 5) % 4;
    walls.push([...at, mask, fireLinks(mask), seed]);
  }
  if (!walls.length) return;
  // from the back to the front
  walls.sort((a, b) => a[1] - b[1]);
  const bucket = pickBucket(tilePx);
  const pad = (FIRE_PAD * size) / CELL_W;
  const draw = (
    x: number,
    y: number,
    key: string,
    paint: (c: Off) => void,
  ): void => {
    const t = tile(key, bucket, FIRE_PAD, paint);
    ctx.drawImage(t, x - pad, y - pad, size + 2 * pad, size + 2 * pad);
  };
  // Framed like an island, but towards everything that is not on fire. Only
  // now: a neighbour painted later would cover the line.
  for (const [x, y, mask] of walls)
    draw(x, y, `fire:frame:${mask}`, (c) => {
      c.lineWidth = COAST_WIDTH;
      c.stroke(maskedEdges(ALL_EDGES & ~mask));
    });
  for (let layer = 0; layer < FIRE_LAYERS; layer++)
    for (const [x, y, , links, seed] of walls)
      draw(x, y, `fire:${links}:${seed}:${layer}`, (c) =>
        paintFire(c, links, seed, layer),
      );
}

type Place = readonly [x: number, y: number, size: number];

/** How a terrain is drawn: one sign, scattered over a hex and over the seams. */
interface Growth {
  sign: (c: Off, x: number, y: number, size: number, i: number) => void;
  /** arrangements to choose from; the middle of the hex stays free for the name */
  layouts: readonly (readonly Place[])[];
  /**
   * What stands on the border to a neighbour of the same terrain, so that ranges
   * and woods run on: on the east edge, and on the south-west one (mirrored for
   * the south-east). An east sign stays between the ends of its edge (y 16 to 48):
   * beyond them a third hex would cut it off.
   */
  east: readonly Place[];
  south: readonly Place[];
  /** how far a sign may stray from its place */
  jitter: number;
}

const ice = (c: Off, x: number, y: number, size: number, i: number) =>
  i % 3 === 2
    ? line(c, [x - 8, y, x - 3, y - 3, x + 2, y + 1, x + 8, y - 2], 0.8)
    : peak(c, x, y, size, size * 1.45, '#f4f3ea');

const ICE: Growth = {
  sign: ice,
  layouts: [
    [
      [25, 25, 9],
      [40, 25, 8],
      [32, 55, 8],
    ],
    [
      [33, 25, 11],
      [23, 56, 6],
      [40, 56, 8],
    ],
    [
      [20, 24, 7],
      [44, 25, 10],
      [30, 20, 8],
      [32, 58, 8],
    ],
  ],
  east: [[64, 28.5, 7]],
  south: [[16, 60, 7]],
  jitter: 2,
};

const GROWTH: Partial<Record<Terrain, Growth>> = {
  mountain: {
    sign: (c, x, y, size, i) =>
      peak(c, x, y, size, size * (1.35 + (i % 3) / 8)),
    layouts: [
      [
        [23, 25, 9],
        [39, 26, 11],
        [31, 57, 8],
      ],
      [
        [32, 25, 13],
        [24, 57, 7],
        [38, 58, 8],
      ],
      [
        [18, 24, 7],
        [46, 24, 8],
        [32, 26, 10],
        [33, 57, 9],
      ],
      [
        [25, 26, 12],
        [43, 25, 8],
        [28, 58, 6],
        [38, 57, 7],
      ],
    ],
    east: [[64, 28.5, 7]],
    south: [[16, 60, 8]],
    jitter: 2,
  },
  highland: {
    sign: (c, x, y, size, i) => {
      hill(c, x, y, size);
      if (i % 3 === 1) tuft(c, x - size, y + 1, 2.5);
    },
    layouts: [
      [
        [24, 22, 8],
        [40, 24, 9],
        [32, 56, 8],
      ],
      [
        [32, 23, 12],
        [25, 56, 6],
        [38, 58, 7],
      ],
      [
        [19, 24, 6],
        [31, 21, 8],
        [45, 24, 7],
        [34, 57, 9],
      ],
    ],
    east: [[64, 25, 9]],
    south: [[16, 59, 8]],
    jitter: 2.5,
  },
  forest: {
    sign: (c, x, y, size, i) =>
      i % 4 === 3 ? fir(c, x, y, size) : tree(c, x, y, size),
    layouts: [
      [
        [22, 23, 4],
        [32, 18, 4],
        [42, 23, 4],
        [26, 56, 4],
        [37, 58, 4],
      ],
      [
        [18, 21, 3.5],
        [27, 23, 4.5],
        [38, 19, 4],
        [45, 24, 3.5],
        [32, 57, 4.5],
      ],
      [
        [25, 19, 4],
        [34, 24, 4.5],
        [44, 20, 4],
        [24, 57, 3.5],
        [32, 60, 4],
        [40, 56, 4],
      ],
    ],
    east: [
      [58, 25, 3.5],
      [66, 27, 3.8],
      [64, 46, 3],
    ],
    south: [
      [12, 57, 4],
      [20, 61, 4],
    ],
    jitter: 1.8,
  },
  swamp: {
    sign: (c, x, y, size, i) => {
      if (i % 3 !== 2) tuft(c, x, y, size);
      line(c, [x - size * 1.2, y + 1.5, x + size * 1.2, y + 1.5], 0.7);
    },
    layouts: [
      [
        [22, 20, 5],
        [40, 19, 5],
        [31, 24, 5],
        [24, 52, 5],
        [39, 54, 5],
      ],
      [
        [30, 17, 5],
        [20, 24, 4],
        [43, 23, 6],
        [33, 56, 5],
      ],
      [
        [25, 22, 6],
        [38, 24, 4],
        [36, 16, 4],
        [22, 54, 4],
        [32, 58, 5],
        [42, 53, 4],
      ],
    ],
    east: [
      [64, 24, 5],
      [64, 45, 3.5],
    ],
    south: [[16, 58, 5]],
    jitter: 2.5,
  },
  desert: {
    sign: (c, x, y, size, i) => {
      curve(c, x - size, y, x - size * 0.1, y - size * 0.85, x + size, y - 1);
      c.fillStyle = INK;
      for (let k = 0; k < 5; k++) {
        c.beginPath();
        c.arc(
          x + (rand(k, i, 5) - 0.5) * size * 2.6,
          y + 2 + rand(k, i, 6) * 5,
          0.6,
          0,
          7,
        );
        c.fill();
      }
    },
    layouts: [
      [
        [25, 20, 9],
        [37, 54, 9],
      ],
      [
        [36, 19, 12],
        [25, 55, 7],
      ],
      [
        [21, 22, 7],
        [41, 19, 8],
        [32, 56, 10],
      ],
    ],
    east: [[64, 25, 10]],
    south: [[16, 58, 9]],
    jitter: 2.5,
  },
  plains: {
    sign: (c, x, y, size) => tuft(c, x, y, size),
    layouts: [
      [
        [24, 18, 3],
        [41, 21, 3],
        [33, 55, 3],
      ],
      [
        [32, 17, 3.5],
        [27, 54, 3],
        [41, 56, 2.5],
      ],
      [
        [20, 21, 2.5],
        [24, 19, 3.5],
        [44, 18, 3],
        [36, 57, 3],
      ],
      [
        [37, 20, 3.5],
        [41, 22, 2.5],
        [23, 55, 3],
      ],
    ],
    east: [[64, 22, 3]],
    south: [[16, 57, 3]],
    jitter: 4,
  },
  glacier: ICE,
  iceberg: ICE,
};

function grow(c: Off, g: Growth, places: readonly Place[], seed: number): void {
  // from the back to the front
  places
    .map(([x, y, size], i): [number, number, number, number] => [
      x + (rand(i, seed, 77) - 0.5) * 2 * g.jitter,
      y + (rand(i, seed, 78) - 0.5) * g.jitter,
      size * (0.9 + rand(i, seed, 79) * 0.2),
      i + seed,
    ])
    .sort((a, b) => a[1] - b[1])
    .forEach((place) => {
      g.sign(c, ...place);
    });
}

function spiral(c: Ctx, turn: number): void {
  c.lineWidth = 1.2;
  c.beginPath();
  for (let a = 0; a < 17; a += 0.25) {
    const r = 2 + a * 1.1;
    const at = a + turn * 2 * Math.PI;
    c.lineTo(32 + Math.cos(at) * r, 32 + Math.sin(at) * r * 0.9);
  }
  c.stroke();
}

/**
 * The moving ink of a hex in its 64 px box at `(x, y)`: the whirlpool turns,
 * the volcano's smoke rises. `t` runs 0..1 through one loop.
 */
export function drawChartMotion(
  ctx: Ctx,
  terrain: 'mahlstrom' | 'volcanoActive',
  x: number,
  y: number,
  size: number,
  t: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / CELL_W, size / CELL_W);
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (terrain === 'mahlstrom') spiral(ctx, t);
  else {
    ctx.lineWidth = 1.2;
    for (let i = 0; i < 3; i++) {
      // a curl grows as it rises from the crater and fades out
      const p = (t + i / 3) % 1;
      ctx.globalAlpha = Math.min(1, p * 5) * (1 - p);
      ctx.beginPath();
      ctx.arc(
        32 + Math.sin(p * 5 + i * 2) * 4,
        12 - p * 14,
        2 + p * 4,
        Math.PI * (0.8 + p),
        Math.PI * (2.3 + p),
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Terrain that is drawn as one scene of its own. */
function scene(c: Off, terrain: Terrain, animated = false): void {
  switch (terrain) {
    case 'packice':
    case 'icefloe':
      line(c, [18, 22, 27, 17, 34, 23, 45, 18], 0.8);
      line(c, [27, 17, 29, 11], 0.8);
      line(c, [22, 50, 32, 54, 43, 49], 0.8);
      break;
    case 'volcano':
    case 'volcanoActive':
      peak(c, 32, 27, 14, 15, terrain === 'volcano' ? '#d8c39e' : '#dd9c6c');
      // animated, the smoke is drawChartMotion's
      if (terrain === 'volcanoActive' && !animated) {
        curve(c, 32, 11, 24, 8, 31, 4, 1.2);
        curve(c, 33, 11, 42, 8, 36, 3, 1.2);
      }
      break;
    case 'fog':
    case 'fogDense':
      for (const y of [18, 23, 50]) curve(c, 18, y, 32, y - 5, 46, y, 0.8);
      break;
    case 'mahlstrom':
      spiral(c, 0);
      break;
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

const ALL_EDGES = 63;
/** Strength of the grid between like neighbours: ranges run on, hexes stay countable. */
const SEAM = 0.1;

/**
 * Fill the hex a little past its edge and rule a faint grid over it, fainter
 * still towards the neighbours in `same`.
 */
function ground(c: Off, color: string, grid: number, same = 0): void {
  c.beginPath();
  hex(c);
  c.fillStyle = color;
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = 1.2;
  c.stroke();
  c.strokeStyle = INK;
  c.lineWidth = 0.7;
  c.globalAlpha = grid;
  c.stroke(maskedEdges(ALL_EDGES & ~same));
  if (same) {
    c.globalAlpha = SEAM;
    c.stroke(maskedEdges(same));
  }
  c.globalAlpha = 1;
}

const COAST_WIDTH = 2.2;
const SIGN_ALPHA = 0.72;
/** Every arrangement comes in this many versions; few enough to cache them all. */
const VERSIONS = 12;
const pick = (x: number, y: number, s: number): number =>
  Math.floor(rand(x, y, s) * VERSIONS);
/** The ground of a hex reaches a little past its edge, and so do shared signs. */
const SEAM_CLIP = 1.022;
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
  /** leave out what drawChartMotion draws every frame */
  animated = false,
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
    if (terrain === 'mahlstrom' && !animated)
      put('whirl', (c) => scene(c, terrain));
    return;
  }

  const growth = GROWTH[terrain];
  const same = mask((nx, ny) => terrainAt(nx, ny) === terrain);
  if (terrain === 'firewall') {
    const seed = pick(region.x, region.y, 7);
    put(`${terrain}:${same}:${seed}`, (c) => {
      ground(c, FIRE_GROUND, 0.24, same);
      paintAsh(c, seed);
      paintStrays(c, fireLinks(same), seed);
    });
    return;
  }
  const still = animated && terrain === 'volcanoActive';
  put(`${terrain}:${same}${still ? ':still' : ''}`, (c) => {
    ground(c, color, 0.24, same);
    c.globalAlpha = SIGN_ALPHA;
    if (!growth) scene(c, terrain, still);
  });
  if (growth) {
    NEIGHBOURS.forEach(([dx, dy], k) => {
      if (!(same & (1 << k))) return;
      // East, south-west and south-east edges belong to this hex, the other three
      // to the neighbour: both sides draw the same signs, each up to the border.
      const own = k === 0 || k > 3;
      const edge = own ? k : (k + 3) % 6;
      const [ox, oy] = own ? [0, 0] : [dx, dy];
      const seed = pick(region.x + ox, region.y + oy, 11 + edge);
      put(`${terrain}:seam:${k}:${seed}`, (c) => {
        c.beginPath();
        for (const [vx, vy] of HEX_VERTICES)
          c.lineTo(32 + (vx - 32) * SEAM_CLIP, 32 + (vy - 32) * SEAM_CLIP);
        c.clip();
        c.translate(ox * CELL_W + oy * (CELL_W / 2), -oy * ROW_STEP_Y);
        c.globalAlpha = SIGN_ALPHA;
        const places = edge === 0 ? growth.east : growth.south;
        grow(
          c,
          growth,
          edge === 5
            ? places.map(([x, y, size]) => [CELL_W - x, y, size])
            : places,
          seed,
        );
      });
    });
    const seed = pick(region.x, region.y, 3);
    put(`${terrain}:signs:${seed}`, (c) => {
      c.globalAlpha = SIGN_ALPHA;
      grow(c, growth, growth.layouts[seed % growth.layouts.length]!, seed);
    });
  }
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
