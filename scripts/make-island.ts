import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { TERRAIN_LABELS, type Terrain } from '../src/model.ts';
import {
  CELL_W,
  cellCenter,
  HEX_H,
  HEX_W,
  NEIGHBOURS,
  ROW_OFFSET_X,
  ROW_STEP_Y,
} from '../src/render/hex.ts';
import { cellId } from '../src/render/islands.ts';

/**
 * Random island generator: writes a small .cr a real report would have.
 *
 * Calibrated against a real full-map report (<redacted>, Ebene 0: 1688
 * landmasses, 766 of them >= 10 hex). Coast edges per sqrt(hex) and the share of land
 * cells that touch the sea, median per island size:
 *
 *        10-24     25-49    50-99   100-199   200-399
 * ratio  10,8      12,3     13,9     17,1      34,4      (range over all: 6,9 - 44,4)
 * coast   95 %      86 %     75 %     71 %      93 %
 *
 * A smooth disc sits at 3-5, and the old generator (a wobbled disc with chewed edges)
 * reached only 7-11, which is why its fixtures looked like blobs. The two algorithms
 * below land in the real band: noise 13-19 over 4-10 landmasses per window, grow
 * 20-29 as one long mass.
 *
 * Two shape algorithms, both seeded so a fixture is reproducible:
 *
 *   noise  one field over the whole window, land = the --cells cells with the highest
 *          field value (level set, so the sea is generated as much as the land).
 *          Three octaves: 16 hex places the islands, 6 makes their arms and bays, 2
 *          the inlets and spits. Specks below 6 cells are dropped.
 *   grow   start at one cell, repeatedly add the best-scoring candidate cell (chance
 *          + noise + a drift axis + a small bonus for a land neighbour - a smaller
 *          penalty for every cell of open sea next to it), which grows long thin arms
 *          with water between them instead of a fat blob.
 *
 * Terrain comes from the same noise machinery after the shape is known: an altitude
 * field that is mostly noise - on a real map mountains sit at the shore as often as
 * inland - plus a wetness field. Everything is deterministic given the seed.
 *
 * The output is a rectangle on screen, not in axial coordinates: it is the set of
 * cells whose centre falls inside a padded pixel box around the land, so the cut
 * out looks like a map window and the island sits in open water (--sea rings,
 * default 6).
 *
 *   node scripts/make-island.ts --algo noise --seed 1847 --cells 260
 *   node scripts/make-island.ts --algo grow  --seed 9042 --cells 260
 */

export type IslandAlgo = 'noise' | 'grow';

export interface IslandOptions {
  seed: number;
  algo?: IslandAlgo;
  /** land cells in the window (both algorithms) */
  cells?: number;
  /** rings of ocean around the land, so the map has a shore to look at */
  seaRings?: number;
  /** noise: land share of the sampled window; lower means a more broken coast */
  share?: number;
  turn?: number;
  /** put an active volcano on the highest cell, ringed by Vulkan */
  volcano?: boolean;
}

export interface GeneratedRegion {
  x: number;
  y: number;
  terrain: Terrain;
  id?: string;
  name?: string;
  island?: string;
}

export interface GeneratedIsland {
  name: string;
  turn: number;
  algo: IslandAlgo;
  seed: number;
  land: number;
  regions: GeneratedRegion[];
  cr: string;
}

interface Cell {
  x: number;
  y: number;
}

const FIRST = [
  'Bal',
  'Dor',
  'Elen',
  'Fen',
  'Ghal',
  'Hal',
  'Ith',
  'Kar',
  'Lor',
  'Mor',
  'Nad',
  'Oss',
  'Pel',
  'Quir',
  'Rhos',
  'Sarn',
  'Tal',
  'Ur',
  'Vael',
  'Wyn',
] as const;
const SECOND = [
  'dur',
  'ith',
  'gar',
  'nath',
  'mos',
  'dun',
  'len',
  'var',
  'rim',
  'thas',
  'anor',
  'mir',
  'dul',
  'ach',
  'ban',
  'fard',
] as const;

/* ---------------------------------------------------------------- random ---- */

/** mulberry32: tiny, good enough, and stable across Node and the browser. */
function prng(seed: number): () => number {
  let a = (seed >>> 0) + 0x6d2b79f5;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, y: number, salt: number, seed: number): number {
  let h =
    (Math.imul(x | 0, 0x27c4be57) ^
      Math.imul(y | 0, 0x165667b1) ^
      Math.imul(salt | 0, 0x9e3779b9) ^
      (seed >>> 0)) >>>
    0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x45d9f3b) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Value noise on the hex grid: bilinear over a lattice of hashed corners. */
function valueNoise(
  x: number,
  y: number,
  freq: number,
  salt: number,
  seed: number,
): number {
  const fx = x / freq;
  const fy = y / freq;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const top =
    hash2(x0, y0, salt, seed) * (1 - tx) + hash2(x0 + 1, y0, salt, seed) * tx;
  const bottom =
    hash2(x0, y0 + 1, salt, seed) * (1 - tx) +
    hash2(x0 + 1, y0 + 1, salt, seed) * tx;
  return top * (1 - ty) + bottom * ty;
}

/** Three octaves, weights sum to 1, so the result stays in [0, 1]. */
function fbm(x: number, y: number, salt: number, seed: number): number {
  return (
    0.5 * valueNoise(x, y, 13, salt, seed) +
    0.3 * valueNoise(x, y, 6, salt + 11, seed) +
    0.2 * valueNoise(x, y, 3, salt + 23, seed)
  );
}

/**
 * Octaves of the shape field, in hex: 16 places the islands, 6 their arms and bays,
 * 2 the inlets. Measured on the real map a 6-hex octave alone gives 12,6 coast edges
 * per sqrt(hex) at the 25-49-hex size, whose real median is 12,3.
 */
const SHAPE_OCTAVES: [number, number][] = [
  [0.4, 16],
  [0.35, 6],
  [0.25, 2],
];

function shapeValue(x: number, y: number, seed: number): number {
  let v = 0;
  for (const [weight, freq] of SHAPE_OCTAVES)
    v += weight * valueNoise(x, y, freq, freq * 7 + (seed % 97), seed);
  return v;
}

/* ------------------------------------------------------------- geometry ---- */

/**
 * (x, y) in the map's own coordinates are axial hex coordinates: NEIGHBOURS
 * is exactly the six axial neighbours, so the distance is the axial one.
 */
function hexDist(x: number, y: number, cx: number, cy: number): number {
  const dx = x - cx;
  const dy = y - cy;
  return (Math.abs(dx) + Math.abs(dy) + Math.abs(dx + dy)) / 2;
}

function neighboursOf(x: number, y: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [dx, dy] of NEIGHBOURS) out.push([x + dx, y + dy]);
  return out;
}

/** Connected components of a cell map, largest first. */
function componentsOf(land: Map<number, Cell>): Map<number, Cell>[] {
  const seen = new Set<number>();
  const out: Map<number, Cell>[] = [];
  for (const cell of land.values()) {
    if (seen.has(cellId(cell.x, cell.y))) continue;
    const comp = keepComponent(land, cell);
    for (const id of comp.keys()) seen.add(id);
    out.push(comp);
  }
  return out.sort((a, b) => b.size - a.size);
}

/** Keep only the connected component that contains `from`; drops stray specks. */
function keepComponent(land: Map<number, Cell>, from: Cell): Map<number, Cell> {
  const keep = new Map<number, Cell>();
  const queue: Cell[] = [from];
  keep.set(cellId(from.x, from.y), from);
  while (queue.length > 0) {
    const cell = queue.pop()!;
    for (const [nx, ny] of neighboursOf(cell.x, cell.y)) {
      const id = cellId(nx, ny);
      if (land.has(id) && !keep.has(id)) {
        const next = land.get(id)!;
        keep.set(id, next);
        queue.push(next);
      }
    }
  }
  return keep;
}

/* ---------------------------------------------------------------- shapes ---- */

/**
 * Algorithm 1: a level set of one field, so the sea is generated as much as the land
 * and the coast comes out indented instead of round.
 *
 * A plain "highest N cells" level set is not enough for a fixture: with the field
 * sampled at coast density it breaks into pieces of anywhere between 6 and 300 cells,
 * so half the windows have no island in them. Therefore:
 *
 *   1. the main mass is flooded from the best cell, always taking the highest-valued
 *      cell that touches it - 75 % of the land, and one island guaranteed;
 *   2. islets come from the rest of the field in the same order, but only where the
 *      cell is not glued to the main mass, so they read as separate rocks;
 *   3. whatever is missing to reach `cells` is topped up next to existing land.
 */
export function shapeNoise(
  seed: number,
  cells: number,
  share: number,
  fatPenalty = 0.01,
): Map<number, Cell> {
  const side = Math.ceil(Math.sqrt(cells / share)); // window that holds `share` land
  const half = Math.ceil(side / 2);
  const scored: [number, number, number][] = [];
  for (let y = -half; y <= half; y++) {
    for (let x = -half; x <= half; x++)
      scored.push([shapeValue(x, y, seed), x, y]);
  }
  scored.sort((a, b) => b[0] - a[0]);

  const land = new Map<number, Cell>();
  const add = (x: number, y: number) => land.set(cellId(x, y), { x, y });
  const touchesLand = (x: number, y: number) =>
    neighboursOf(x, y).some(([nx, ny]) => land.has(cellId(nx, ny)));

  // 1. main mass: best-first flood from the best cell. Every step takes the highest
  //    field cell that touches the mass, minus a penalty for how surrounded it is -
  //    without that penalty the mass fills its own interior and a 200-hex island ends
  //    up with only 40 % of its cells on the coast, while a real one has 71-93 %.
  const [, bestX, bestY] = scored[0]!;
  add(bestX, bestY);
  const fieldValue = new Map<number, number>();
  for (const [v, x, y] of scored) fieldValue.set(cellId(x, y), v);
  const mainCells = Math.max(8, Math.round(cells * 0.75));
  const frontier = new Map<number, Cell>();
  for (const [nx, ny] of neighboursOf(bestX, bestY))
    frontier.set(cellId(nx, ny), { x: nx, y: ny });
  while (land.size < mainCells && frontier.size > 0) {
    let bestId = -1;
    let bestScore = -Infinity;
    for (const [id, cell] of frontier) {
      let landNeighbours = 0;
      for (const [nx, ny] of neighboursOf(cell.x, cell.y))
        if (land.has(cellId(nx, ny))) landNeighbours++;
      const score = (fieldValue.get(id) ?? 0) - fatPenalty * landNeighbours;
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    const cell = frontier.get(bestId)!;
    frontier.delete(bestId);
    add(cell.x, cell.y);
    for (const [nx, ny] of neighboursOf(cell.x, cell.y)) {
      const id = cellId(nx, ny);
      if (!land.has(id)) frontier.set(id, { x: nx, y: ny });
    }
  }
  const mainIds = new Set(land.keys());

  // 2. islets: the next best field cells, but none glued to the main mass.
  for (const [, x, y] of scored) {
    if (land.size >= cells) break;
    const id = cellId(x, y);
    if (land.has(id)) continue;
    if (neighboursOf(x, y).some(([nx, ny]) => mainIds.has(cellId(nx, ny))))
      continue;
    add(x, y);
  }

  // 3. rocks of 1-3 hex are not islands, and the count has to be exact either way.
  for (const comp of componentsOf(land)) {
    if (comp.size >= 4) continue;
    let isMain = false;
    for (const id of comp.keys()) if (mainIds.has(id)) isMain = true;
    if (isMain) continue;
    for (const id of comp.keys()) land.delete(id);
  }
  for (const [, x, y] of scored) {
    if (land.size >= cells) break;
    if (!land.has(cellId(x, y)) && touchesLand(x, y)) add(x, y);
  }
  return land;
}

/** Algorithm 2: grow one cell at a time, always taking the best candidate. */
export function shapeGrow(
  seed: number,
  target: number,
  chance = 0.3,
  noiseW = 0.8,
  wNeigh = -0.006,
): Map<number, Cell> {
  const rand = prng(seed);
  const driftAngle = rand() * Math.PI * 2;
  const driftX = Math.cos(driftAngle);
  const driftY = Math.sin(driftAngle);

  const land = new Map<number, Cell>();
  land.set(cellId(0, 0), { x: 0, y: 0 });
  const candidates = new Map<number, Cell>();
  for (const [nx, ny] of neighboursOf(0, 0))
    candidates.set(cellId(nx, ny), { x: nx, y: ny });

  while (land.size < target) {
    let bestId = -1;
    let bestScore = -Infinity;
    for (const [id, cell] of candidates) {
      const span = Math.max(1, hexDist(cell.x, cell.y, 0, 0));
      const along = (cell.x * driftX + cell.y * driftY) / span; // elongates the island along one axis
      let landNeighbours = 0;
      for (const [nx, ny] of neighboursOf(cell.x, cell.y))
        if (land.has(cellId(nx, ny))) landNeighbours++;
      const score =
        rand() * chance + // pure chance: the outline is never a disc
        noiseW * shapeValue(cell.x, cell.y, seed) + // arms along the shape field
        0.16 * along +
        wNeigh * landNeighbours; // each land neighbour costs a little: thin arms, no blob
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
      }
    }
    const cell = candidates.get(bestId);
    if (!cell) break; // no candidates left (cannot happen on an open grid)
    candidates.delete(bestId);
    land.set(bestId, cell);
    for (const [nx, ny] of neighboursOf(cell.x, cell.y)) {
      const id = cellId(nx, ny);
      if (!land.has(id)) candidates.set(id, { x: nx, y: ny });
    }
  }
  return land;
}

/* -------------------------------------------------------------- terrain ---- */

/** Distance to the sea for every land cell (multi-source BFS from the coast). */
function inlandDepths(land: Map<number, Cell>): Map<number, number> {
  const depth = new Map<number, number>();
  const queue: Cell[] = [];
  for (const cell of land.values()) {
    if (
      neighboursOf(cell.x, cell.y).some(([nx, ny]) => !land.has(cellId(nx, ny)))
    ) {
      const id = cellId(cell.x, cell.y);
      depth.set(id, 0);
      queue.push(cell);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i]!;
    const d = depth.get(cellId(cell.x, cell.y))!;
    for (const [nx, ny] of neighboursOf(cell.x, cell.y)) {
      const id = cellId(nx, ny);
      if (land.has(id) && !depth.has(id)) {
        depth.set(id, d + 1);
        queue.push(land.get(id)!);
      }
    }
  }
  return depth;
}

function terrainFor(
  alt: number,
  wet: number,
  volcanoPeak: boolean,
  volcanoRing: boolean,
): Terrain {
  if (volcanoPeak) return 'volcanoActive';
  if (volcanoRing) return 'volcano';
  if (alt >= 0.78) return 'mountain';
  if (alt >= 0.64) return 'highland';
  if (alt >= 0.5) return 'forest';
  if (alt >= 0.4) return wet < 0.3 ? 'desert' : 'plains';
  return wet > 0.62 ? 'swamp' : 'plains';
}

/* --------------------------------------------------------------- naming ---- */

function nameFrom(seed: number, taken: Set<string>): string {
  for (let attempt = 0; attempt < 64; attempt++) {
    const i =
      Math.floor(hash2(attempt, 5, 101, seed) * FIRST.length) % FIRST.length;
    const j =
      Math.floor(hash2(attempt, 9, 137, seed) * SECOND.length) % SECOND.length;
    const name = `${FIRST[i]}${SECOND[j]}`;
    if (!taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  const fallback = `Insel ${seed}`;
  taken.add(fallback);
  return fallback;
}

/* ---------------------------------------------------------------- output --- */

/** The flags that produced this file, so a fixture can be regenerated exactly. */
function commandFor(
  p: Required<Omit<IslandOptions, 'algo'>> & { algo: IslandAlgo },
): string {
  const flags = [
    `--algo ${p.algo}`,
    `--seed ${p.seed}`,
    `--cells ${p.cells}`,
    `--sea ${p.seaRings}`,
    `--share ${p.share}`,
    `--turn ${p.turn}`,
  ];
  if (p.volcano) flags.push('--volcano');
  return `scripts/make-island.ts ${flags.join(' ')}`;
}

function toCr(island: Omit<GeneratedIsland, 'cr'>, params: string): string {
  const lines: string[] = [
    'VERSION 69',
    '"UTF-8";charset',
    '"de";locale',
    '"portolan";Konfiguration',
    '"Hex";Koordinaten',
    `${island.turn};Runde`,
    `;generated by ${params}`,
  ];
  for (const r of island.regions) {
    lines.push(`REGION ${r.x} ${r.y}`);
    if (r.id !== undefined) lines.push(`${r.id};id`);
    lines.push(`"${TERRAIN_LABELS[r.terrain]}";Terrain`);
    if (r.name !== undefined) lines.push(`"${r.name}";Name`);
    if (r.island !== undefined) lines.push(`"${r.island}";Insel`);
  }
  return `${lines.join('\n')}\n`;
}

/* ---------------------------------------------------------------- public --- */

export function makeIsland(options: IslandOptions): GeneratedIsland {
  const algo = options.algo ?? 'noise';
  const seed = options.seed >>> 0;
  const cells = Math.max(4, options.cells ?? 260);
  const seaRings = Math.max(1, options.seaRings ?? 6);
  const share = Math.min(0.8, Math.max(0.05, options.share ?? 0.25));
  const turn = options.turn ?? 1500;
  const volcano = options.volcano ?? false;

  const land =
    algo === 'grow' ? shapeGrow(seed, cells) : shapeNoise(seed, cells, share);
  if (land.size === 0)
    throw new Error(`seed ${seed} produced no land, try another one`);

  const depth = inlandDepths(land);
  let maxDepth = 1;
  for (const d of depth.values()) maxDepth = Math.max(maxDepth, d);

  // The name belongs to the biggest landmass, so its peak is looked for there.
  const mainMass = new Map<number, Cell>(componentsOf(land)[0] ?? []);

  const altitude = new Map<number, number>();
  let peakId = -1;
  let peakAlt = -Infinity;
  for (const [id, cell] of land) {
    const inland = (depth.get(id) ?? 0) / maxDepth;
    // Mostly noise: on a real map mountains sit at the shore as often as inland.
    const alt = 0.85 * fbm(cell.x, cell.y, 31, seed) + 0.15 * inland;
    altitude.set(id, alt);
    if (mainMass.has(id) && alt > peakAlt) {
      peakAlt = alt;
      peakId = id;
    }
  }
  const withVolcano = volcano && land.size >= 30;

  const taken = new Set<string>();
  const name = nameFrom(seed, taken);

  const landRegions: GeneratedRegion[] = [];
  for (const [id, cell] of land) {
    const alt = altitude.get(id)!;
    const wet = fbm(cell.x, cell.y, 53, seed);
    const isPeak = withVolcano && id === peakId;
    const isRing =
      withVolcano &&
      !isPeak &&
      alt >= 0.6 &&
      neighboursOf(cell.x, cell.y).some(
        ([nx, ny]) => cellId(nx, ny) === peakId,
      );
    landRegions.push({
      x: cell.x,
      y: cell.y,
      terrain: terrainFor(alt, wet, isPeak, isRing),
      id: String(
        1000000 + Math.floor(hash2(cell.x, cell.y, 3, seed) * 8999999),
      ),
    });
  }

  // A handful of named clearings. Real islands are thin - 76-80 % of their cells touch
  // the sea - so "one ring away from the coast" is already inland enough.
  const named = landRegions
    .filter((r) => r.terrain === 'plains' || r.terrain === 'forest')
    .filter((r) => (depth.get(cellId(r.x, r.y)) ?? 0) >= 1)
    .sort((a, b) => hash2(b.x, b.y, 17, seed) - hash2(a.x, a.y, 17, seed))
    .slice(0, Math.min(8, Math.floor(land.size / 14)));
  for (const region of named) region.name = nameFrom(seed * 7 + 1, taken);

  // One tag names the whole landmass (portolan floods it over every land hex).
  const peak = landRegions.find((r) => cellId(r.x, r.y) === peakId);
  if (peak) peak.island = name;

  const byCell = new Map<number, GeneratedRegion>();
  for (const r of landRegions) byCell.set(cellId(r.x, r.y), r);

  // The window is a rectangle **as the map draws it**. A hex row is shifted by 32 px
  // per row, so a rectangle in axial (x, y) shows up on screen as a slanted
  // parallelogram. Instead take a padded rectangle in world pixels and keep every
  // cell whose centre falls inside it; the outline then reads as a rectangle.
  let cxMin = Infinity;
  let cxMax = -Infinity;
  let cyMin = Infinity;
  let cyMax = -Infinity;
  for (const cell of land.values()) {
    const { px, py } = cellCenter(cell.x, cell.y);
    cxMin = Math.min(cxMin, px);
    cxMax = Math.max(cxMax, px);
    cyMin = Math.min(cyMin, py);
    cyMax = Math.max(cyMax, py);
  }
  const x0 = cxMin - seaRings * CELL_W;
  const x1 = cxMax + seaRings * CELL_W;
  const y0 = cyMin - seaRings * ROW_STEP_Y;
  const y1 = cyMax + seaRings * ROW_STEP_Y;

  const regions: GeneratedRegion[] = [];
  for (
    let y = Math.floor((HEX_H / 2 - y0) / ROW_STEP_Y);
    y >= Math.ceil((HEX_H / 2 - y1) / ROW_STEP_Y);
    y--
  ) {
    const first = Math.ceil((x0 - ROW_OFFSET_X * y - HEX_W / 2) / CELL_W);
    const last = Math.floor((x1 - ROW_OFFSET_X * y - HEX_W / 2) / CELL_W);
    for (let x = first; x <= last; x++)
      regions.push(byCell.get(cellId(x, y)) ?? { x, y, terrain: 'ocean' });
  }

  const meta = { name, turn, algo, seed, land: land.size, regions };
  const params = commandFor({
    algo,
    seed,
    cells,
    seaRings,
    share,
    turn,
    volcano,
  });
  return { ...meta, cr: toCr(meta, params) };
}

/* ------------------------------------------------------------------- cli --- */

interface CliOptions {
  algo: IslandAlgo;
  seed: number;
  cells: number;
  seaRings: number;
  share: number;
  turn: number;
  volcano: boolean;
  out: string | undefined;
  print: boolean;
}

export function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    algo: 'noise',
    seed: 1847,
    cells: 260,
    seaRings: 6,
    share: 0.25,
    turn: 1500,
    volcano: false,
    out: undefined,
    print: false,
  };
  const number = (flag: string, value: string | undefined): number => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) throw new Error(`${flag} needs a number`);
    return parsed;
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    const value = argv[i + 1];
    switch (flag) {
      case '--algo':
        if (value !== 'noise' && value !== 'grow')
          throw new Error('--algo is noise or grow');
        opts.algo = value;
        i++;
        break;
      case '--seed':
        opts.seed = number(flag, value);
        i++;
        break;
      case '--cells':
        opts.cells = number(flag, value);
        i++;
        break;
      case '--sea':
        opts.seaRings = number(flag, value);
        i++;
        break;
      case '--share':
        opts.share = number(flag, value);
        i++;
        break;
      case '--turn':
        opts.turn = number(flag, value);
        i++;
        break;
      case '--volcano':
        opts.volcano = true;
        break;
      case '--out':
        opts.out = value;
        i++;
        break;
      case '--print':
        opts.print = true;
        break;
      default:
        throw new Error(
          `unknown flag ${flag} (try --algo, --seed, --cells, --sea, --share, --turn, --volcano, --out, --print)`,
        );
    }
  }
  return opts;
}

function main(): void {
  const opts = parseArgs(process.argv.slice(2));
  const island = makeIsland(opts);
  const out =
    opts.out ??
    `test/fixtures/synthetic/${island.name.toLowerCase()}-${opts.algo}-${opts.seed}.cr`;
  if (opts.print) process.stdout.write(island.cr);
  else {
    mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true });
    writeFileSync(out, island.cr, 'utf-8');
    const terrains = new Map<Terrain, number>();
    for (const r of island.regions)
      terrains.set(r.terrain, (terrains.get(r.terrain) ?? 0) + 1);
    const legend = [...terrains.entries()]
      .map(([t, n]) => `${TERRAIN_LABELS[t]} ${n}`)
      .join(', ');
    console.log(
      `${out}\n${island.name}: ${island.land} Landhexe, ${island.regions.length} Regionen, Runde ${island.turn}`,
    );
    console.log(legend);
  }
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href)
  main();
