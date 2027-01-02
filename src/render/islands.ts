import type { Region, Terrain } from '../model.ts';
import {
  cellToPixel,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
} from './hex.ts';

/**
 * csmapfx (`datafile.cpp`, `floodIslandNames`) treats a text `Insel` tag as the
 * name of the whole landmass: the name floods over neighbouring regions and
 * stops at `NOT_LAND` (wider than csmapfx, decided 2027-01-02).
 * A landmass with tags of several names is split the way that flood splits it:
 * every hex takes the name it reaches first over land, and each name is an
 * island of its own. So a highlighted island and a labelled one are always the
 * same set of hexes.
 *
 * Numeric `Insel` tags are the older "Magellan-style" ids that need `ISLAND`
 * blocks for their names. Those blocks are not read yet, so such tags are
 * ignored.
 */
export const NOT_LAND: ReadonlySet<Terrain> = new Set<Terrain>([
  'ocean',
  'mahlstrom',
  'iceberg',
  'packice',
  'unknown',
  'fogDense',
  'firewall',
  'wall',
]);

/** Was ein Ozean-Hex nicht zum Küstengewässer macht. */
const OPEN_SEA: ReadonlySet<Terrain> = new Set<Terrain>([
  'ocean',
  'mahlstrom',
  'firewall',
]);

// Cell keys are numbers because the whole-map reports have ~150k regions and
// building `x,y` strings for every neighbour check shows up in the timings.
// Unique for |x|, |y| < 2^20, far outside anything Eressea ships.
const OFFSET = 1 << 20;
const SPAN = 1 << 21;

export function cellId(x: number, y: number): number {
  return (x + OFFSET) * SPAN + (y + OFFSET);
}

/** `islandKey()` back into its parts: `{ x, y, plane }`, or `undefined` for anything else. */
export function parseIslandKey(
  key: string,
): { x: number; y: number; plane: number } | undefined {
  const m = /^(-?\d+),(-?\d+),(-?\d+)$/.exec(key);
  if (!m) return undefined;
  const x = Number(m[1]);
  const y = Number(m[2]);
  const plane = Number(m[3]);
  return Number.isSafeInteger(x) &&
    Number.isSafeInteger(y) &&
    Number.isSafeInteger(plane)
    ? { x, y, plane }
    : undefined;
}

/**
 * Key a landmass can be found again by: its anchor cell — the leftmost cell of the
 * leftmost column, then the lowest such cell — and its plane, as `<x>,<y>,<plane>`.
 * Both follow only from the hexes of the landmass, so the key is the same however the
 * report lists its regions, and the same anchor cell on another plane is another key.
 * Empty input has no anchor and gives the empty string, which no landmass can match.
 */
export function islandKey(cells: Region[]): string {
  let x = Infinity;
  let y = Infinity;
  let plane = 0;
  for (const r of cells) {
    if (r.x < x || (r.x === x && r.y < y)) {
      x = r.x;
      y = r.y;
      plane = r.plane;
    }
  }
  return Number.isFinite(x) ? `${x},${y},${plane}` : '';
}

/**
 * Coastline of a landmass: the hex edges with no cell of the same island behind
 * them, so the outline is one line around it instead of every hex seam.
 * Returns world-coordinate segments `[x1, y1, x2, y2]`.
 */
export function landmassEdges(
  cells: Region[],
  sameIsland: (x: number, y: number) => boolean,
): [number, number, number, number][] {
  const edges: [number, number, number, number][] = [];
  for (const r of cells) {
    const { px, py } = cellToPixel(r.x, r.y);
    for (let k = 0; k < NEIGHBOURS.length; k++) {
      if (sameIsland(r.x + NEIGHBOURS[k]![0], r.y + NEIGHBOURS[k]![1]))
        continue;
      const [a, b] = NEIGHBOUR_EDGES[k]!;
      // The art hexagon (HEX_VERTICES), the shape the terrain tiles actually
      // show: the coastline is one overlay over all tiles, so it must sit on
      // their visible edges — the Voronoi tile hexagon (HEX_TILE_VERTICES)
      // would stand up to 8/3 px off the tile corners. Neighbouring cells
      // still end their coastline at the same corner: the art hexagons share
      // edges exactly with all six neighbours.
      const [ax, ay] = HEX_VERTICES[a]!;
      const [bx, by] = HEX_VERTICES[b]!;
      edges.push([px + ax, py + ay, px + bx, py + by]);
    }
  }
  return edges;
}

/** One island: a connected landmass, or the part of it that shares one name. */
export interface Landmass {
  id: number;
  /** the connected land it lies on; parts of one split landmass share it */
  land: number;
  cells: Region[];
  /** the name on screen: a typed one, else the report's */
  name?: string;
  /** set when a text `Insel` tag (or a tag adjacent to this landmass) names it */
  reported?: string;
}

/** One named landmass, with its label anchor and bounding box in world pixels. */
export interface IslandLabel {
  name: string;
  landmass: number;
  /** label position: centre of the bounding box */
  x: number;
  y: number;
  width: number;
  height: number;
  cells: number;
}

export interface IslandMap {
  /** named landmasses, biggest first */
  labels: IslandLabel[];
  /** every island on the plane, including the unnamed ones */
  landmasses: Landmass[];
  /** `cellId(x, y)` -> landmass id, for every land cell */
  landmassOf: Map<number, number>;
  /**
   * `cellId(x, y)` of every ocean hex that touches land — the Küstengewässer.
   * "Land" is the flood's own definition: everything that is not Ozean,
   * Mahlstrom or Feuerwand, so Eisberg and Gang count as coast-adjacent too.
   * An ocean hex beside a Feuerwand counts as coast as well (Eressea rule:
   * Feuerwände säumen die Küste, ohne selbst Land zu sein).
   */
  coastal: Set<number>;
  /** landmass a cell belongs to (`undefined` for sea and firewall) */
  islandAt(x: number, y: number): Landmass | undefined;
  /** name of that landmass after the `Insel` tag flood */
  nameAt(x: number, y: number): string | undefined;
}

/** `Insel` tags on this plane, resolved to one label per named landmass. */
export function islandLabels(regions: Region[]): IslandLabel[] {
  return resolveIslands(regions).labels;
}

/**
 * A name typed in the viewer. `was` lists the names the report had for the
 * island when it was typed or taken over (`''` for none): a report that calls
 * the island something else has the newer name. A plain string is from before
 * that was recorded and always applies. An empty name removes the report's.
 */
export type Rename =
  | string
  /** `pin`: this very hex belongs to the island of that name, tags or not */
  | { name: string; was: string[]; pin?: true };

export function isPin(rename: Rename): boolean {
  return typeof rename !== 'string' && rename.pin === true;
}

export function renameName(rename: Rename): string {
  return typeof rename === 'string' ? rename : rename.name;
}

/**
 * The typed name, if it holds for an island the report calls `reported`. A
 * report without a name (server output has no `Insel` tags) never hides it.
 */
export function appliedName(
  rename: Rename,
  reported: string | undefined,
): string | undefined {
  if (typeof rename === 'string') return rename;
  return reported === undefined || rename.was.includes(reported)
    ? rename.name
    : undefined;
}

/** Keyed by `islandKey()` of the landmass a name belongs to. */
export type IslandRenames = ReadonlyMap<string, Rename>;

/**
 * The hexes of a connected landmass, one list per `Insel` name on it: a flood
 * from all tagged hexes at once, so each hex goes to the nearest tag over land.
 * A tie goes to the tag with the lower (x, y), whatever the report's order.
 */
function splitByTags(cells: Region[]): Region[][] {
  const seeds = cells.filter((r) => r.island && !/^\d+$/.test(r.island));
  if (new Set(seeds.map((r) => r.island)).size < 2) return [cells];

  seeds.sort((a, b) => a.x - b.x || a.y - b.y);
  const open = new Map(cells.map((r) => [cellId(r.x, r.y), r]));
  const parts = new Map<string, Region[]>();
  const queue: [Region, string][] = [];
  const take = (r: Region, name: string): void => {
    open.delete(cellId(r.x, r.y));
    const part = parts.get(name);
    if (part) part.push(r);
    else parts.set(name, [r]);
    queue.push([r, name]);
  };
  for (const r of seeds) take(r, r.island!);
  for (let i = 0; i < queue.length; i++) {
    const [r, name] = queue[i]!;
    for (const [dx, dy] of NEIGHBOURS) {
      const next = open.get(cellId(r.x + dx, r.y + dy));
      if (next) take(next, name);
    }
  }
  // hexes set by hand can cut land off from every tag: an unnamed rest
  if (open.size > 0) return [...parts.values(), [...open.values()]];
  return [...parts.values()];
}

/**
 * Split a plane into landmasses and resolve `Insel` tags onto them. One flood
 * pass over the land, then one pass over the tags, so the cost is linear in the
 * number of regions (~40 ms for a 148k-region world map).
 */
export function resolveIslands(
  regions: Region[],
  renames?: IslandRenames,
): IslandMap {
  const byCell = new Map<number, Region>();
  for (const r of regions) byCell.set(cellId(r.x, r.y), r);

  const landmassOf = new Map<number, number>();
  let landmasses: Landmass[] = [];

  // hexes given an island by hand: they leave the tag flood
  const pins = new Map<number, string>();
  const plane = regions[0]?.plane;
  for (const [key, rename] of renames ?? []) {
    if (!isPin(rename)) continue;
    const at = parseIslandKey(key);
    if (at && at.plane === plane)
      pins.set(cellId(at.x, at.y), renameName(rename));
  }

  let lands = 0;

  for (const start of regions) {
    const startId = cellId(start.x, start.y);
    if (NOT_LAND.has(start.terrain) || landmassOf.has(startId)) continue;

    const land = lands++;
    const cells: Region[] = [];
    const queue: Region[] = [start];
    landmassOf.set(startId, land);

    for (let i = 0; i < queue.length; i++) {
      const r = queue[i]!;
      cells.push(r);
      for (const [dx, dy] of NEIGHBOURS) {
        const key = cellId(r.x + dx, r.y + dy);
        const next = byCell.get(key);
        if (!next || NOT_LAND.has(next.terrain) || landmassOf.has(key))
          continue;
        landmassOf.set(key, land);
        queue.push(next);
      }
    }

    const byHand = new Map<string, Region[]>();
    let rest = cells;
    if (pins.size > 0) {
      rest = [];
      for (const r of cells) {
        const name = pins.get(cellId(r.x, r.y));
        if (name === undefined) rest.push(r);
        else {
          const part = byHand.get(name);
          if (part) part.push(r);
          else byHand.set(name, [r]);
        }
      }
    }
    const add = (part: Region[], name?: string): void => {
      const id = landmasses.length;
      for (const r of part) landmassOf.set(cellId(r.x, r.y), id);
      landmasses.push({ id, land, cells: part, ...(name ? { name } : {}) });
    };
    if (rest.length > 0) for (const part of splitByTags(rest)) add(part);
    for (const [name, part] of byHand) add(part, name);
  }

  // Küstengewässer: ein Ozean-Hex mit mindestens einem Land-Nachbarn — oder
  // einer Feuerwand (Eressea-Regel: Ozeanfelder neben Feuerwänden gelten als
  // Küste). Für die Küste zählt auch Eis oder Wand als Land, anders als
  // bei den Inseln.
  const coastal = new Set<number>();
  for (const r of regions) {
    if (r.terrain !== 'ocean') continue;
    for (const [dx, dy] of NEIGHBOURS) {
      const key = cellId(r.x + dx, r.y + dy);
      const next = byCell.get(key);
      if (
        next &&
        (!OPEN_SEA.has(next.terrain) || next.terrain === 'firewall')
      ) {
        coastal.add(cellId(r.x, r.y));
        break;
      }
    }
  }

  // A tag names its whole landmass; the first tag to reach it wins. A tag on a
  // sea or firewall cell (csmapfx lets you put one there) names the landmasses
  // touching it, which is what its flood would have reached.
  for (const r of regions) {
    const tag = r.island;
    if (!tag || /^\d+$/.test(tag) || pins.has(cellId(r.x, r.y))) continue;
    const id = landmassOf.get(cellId(r.x, r.y));
    if (id !== undefined) {
      landmasses[id]!.reported ??= tag;
      continue;
    }
    for (const [dx, dy] of NEIGHBOURS) {
      const neighbour = landmassOf.get(cellId(r.x + dx, r.y + dy));
      if (neighbour !== undefined) landmasses[neighbour]!.reported ??= tag;
    }
  }

  // Typed-in names go over the report's, unless the report has renamed since.
  if (renames) {
    for (const [key, rename] of renames) {
      if (isPin(rename)) continue;
      const anchor = parseIslandKey(key); // <x>,<y>,<plane>, as islandKey writes it
      if (!anchor) continue;
      if (plane !== undefined && anchor.plane !== plane) continue;
      const id = landmassOf.get(cellId(anchor.x, anchor.y));
      if (id === undefined) continue;
      const landmass = landmasses[id]!;
      const name = appliedName(rename, landmass.reported);
      if (name !== undefined) landmass.name ??= name;
    }
  }

  // one name on one stretch of land is one island
  const byName = new Map<string, Landmass>();
  const merged: Landmass[] = [];
  for (const landmass of landmasses) {
    const name = landmass.name ?? landmass.reported;
    // '' = removed by hand: unnamed, and not one island with other such parts
    const key = name ? `${landmass.land}|${name}` : undefined;
    const into = key === undefined ? undefined : byName.get(key);
    if (into) {
      for (const r of landmass.cells) into.cells.push(r);
      if (landmass.reported !== undefined) into.reported ??= landmass.reported;
    } else {
      if (key !== undefined) byName.set(key, landmass);
      merged.push(landmass);
    }
  }
  if (merged.length < landmasses.length) {
    landmasses = merged;
    for (const [id, landmass] of landmasses.entries()) {
      landmass.id = id;
      for (const r of landmass.cells) landmassOf.set(cellId(r.x, r.y), id);
    }
  }

  const labels: IslandLabel[] = [];
  for (const landmass of landmasses) {
    const name = landmass.name ?? landmass.reported;
    if (!name) {
      delete landmass.name;
      continue;
    }
    landmass.name = name;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const r of landmass.cells) {
      const { px, py } = cellToPixel(r.x, r.y);
      if (px < minX) minX = px;
      if (px + 64 > maxX) maxX = px + 64;
      if (py < minY) minY = py;
      if (py + 64 > maxY) maxY = py + 64;
    }
    labels.push({
      name,
      landmass: landmass.id,
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2,
      width: maxX - minX,
      height: maxY - minY,
      cells: landmass.cells.length,
    });
  }

  // Big landmasses claim their space first when labels crowd together.
  labels.sort((a, b) => b.cells - a.cells);

  const islandAt = (x: number, y: number): Landmass | undefined => {
    const id = landmassOf.get(cellId(x, y));
    return id === undefined ? undefined : landmasses[id];
  };

  return {
    labels,
    landmasses,
    landmassOf,
    coastal,
    islandAt,
    nameAt: (x, y) => islandAt(x, y)?.name,
  };
}
