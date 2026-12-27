/**
 * Pure rules for the shipping overlays (DESIGN.md §10): thresholds, the
 * landing-ring predicate, which ship a region's icon represents, and the
 * hover text. No canvas in here — `map-view.ts` draws what this module
 * decides, and the unit tests check the decisions against real fixtures.
 */
import type { Region, Ship, Terrain } from '../model.ts';
import {
  CELL_W,
  cellCenter,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
} from './hex.ts';
import { diskCells, type ZoneOutlineEdge, zoneOutline } from './zones.ts';

/**
 * Terrains that are water: drift happens on them, so the protection wash
 * covers them. Ocean and Mahlstrom hexes are real regions in a CR report —
 * they must not be filtered out as "land".
 */
const WATER_TERRAINS: ReadonlySet<Terrain> = new Set<Terrain>([
  'ocean',
  'mahlstrom',
]);

/** A harbor works only when fully built (wiki „Andere Gebäude": max size 25). */
export const COMPLETE_HARBOR_SIZE = 25;
/** A lighthouse prevents storm drift from size 10 (wiki „Schiffsreise"). */
export const EFFECTIVE_LIGHTHOUSE_SIZE = 10;

export function isCompleteHarbor(size: number): boolean {
  return size >= COMPLETE_HARBOR_SIZE;
}

export function isEffectiveLighthouse(size: number): boolean {
  return size >= EFFECTIVE_LIGHTHOUSE_SIZE;
}

/**
 * Drift-protection radius in hexes: `log10(size) + 1` — meaningful only from
 * size 10 up (size 10 → 2 hexes, 100 → 3, 1000 → 4).
 */
export function driftRadius(size: number): number {
  return Math.log10(size) + 1;
}

/**
 * The lighthouse-protection zone: the union of every hex covered by at least
 * one effective lighthouse, minus the land regions — drift only happens on
 * open water, so the tower's own hex and every other land region stay out of
 * the wash. Water regions (Ozean, Mahlstrom) stay in: they are regions too,
 * but they are the water the wash is for. A tower of size ≥ 10 protects the
 * hexes within `driftRadius(size)`
 * steps; hex distance is a whole number, so the fractional radius rounds down
 * (size 50 → 2.7 → 2 hexes). Zones merge into one set — a hex is in it once,
 * so overlapping towers never stack the overlay. The ring growth still passes
 * through land hexes (the radius is hex distance), but they are not drawn.
 *
 * `cells` are the zone hexes. `outline` lists the border edges to stroke: for
 * every zone hex, the neighbour directions whose neighbour lies outside the
 * zone. Inner edges — where two zones overlap — are left out, so the border is
 * drawn once and overlaps read as a single wash, not a double-bright seam.
 */
export interface LighthouseZone {
  cells: [number, number][];
  outline: ZoneOutlineEdge[];
}

export function lighthouseZone(regions: Region[]): LighthouseZone {
  const set = new Set<string>();
  // land = every region hex that is not water; drift protection is water-only
  const land = new Set(
    regions
      .filter((r) => !WATER_TERRAINS.has(r.terrain))
      .map((r) => `${r.x},${r.y}`),
  );
  for (const region of regions) {
    const lighthouses = region.lighthouses;
    if (lighthouses === undefined || lighthouses.length === 0) continue;
    const maxSize = Math.max(...lighthouses.map((l) => l.size));
    if (!isEffectiveLighthouse(maxSize)) continue;
    // grow one hex ring per step from the tower's hex; `set` dedupes towers
    const maxStep = Math.floor(driftRadius(maxSize));
    for (const [x, y] of diskCells({ x: region.x, y: region.y }, maxStep))
      set.add(`${x},${y}`);
  }

  const cells: [number, number][] = [];
  for (const key of set) {
    if (land.has(key)) continue;
    const comma = key.indexOf(',');
    const x = Number(key.slice(0, comma));
    const y = Number(key.slice(comma + 1));
    cells.push([x, y]);
  }
  // a land neighbour is outside the wash: the border runs along the coast
  // where the protected water meets the shore
  return { cells, outline: zoneOutline(cells) };
}

/**
 * Ship type → map icon (game-icons hull silhouettes, DESIGN.md §10): the
 * region's icon is the hull of its largest convoy — a Boot leaves a raft on
 * the water, a Langboot a sailboat, and every larger ship (Karavelle,
 * Trireme, Galeone, …) the trireme. Unknown types default to the trireme so
 * an unexpected hull still reads as a warship.
 */
export type ShipIcon = 'raft' | 'sailboat' | 'trireme';
export function shipIcon(typ: string): ShipIcon {
  if (typ === 'Boot') return 'raft';
  if (typ === 'Langboot') return 'sailboat';
  return 'trireme';
}

/** Icon class order for tie-breaks: the bigger hull represents the region. */
function iconRank(icon: ShipIcon): number {
  return icon === 'trireme' ? 2 : icon === 'sailboat' ? 1 : 0;
}

/**
 * Does the region touch a known ocean hex? Missing or fogged neighbours do
 * not count — only a real `ocean` makes a hex shore-reachable.
 */
export function touchesOcean(
  region: Region,
  terrainAt: (x: number, y: number) => Terrain | undefined,
): boolean {
  for (const [dx, dy] of NEIGHBOURS) {
    if (terrainAt(region.x + dx, region.y + dy) === 'ocean') return true;
  }
  return false;
}

/**
 * Landing spot for ships larger than a Boot: the hex must touch the ocean
 * (a ship only sails into neighbours of where it lies) and be plains, forest,
 * or carry a finished harbor — the harbor works in any terrain (DESIGN §10).
 */
export function isLandingSpot(region: Region, oceanNeighbor: boolean): boolean {
  if (!oceanNeighbor) return false;
  if (region.terrain === 'plains' || region.terrain === 'forest') return true;
  return region.harbor !== undefined && isCompleteHarbor(region.harbor.size);
}

/**
 * The ship a region's icon represents: the largest convoy. Equal sizes prefer
 * the bigger hull class — a region hosting a trireme-class ship gets the
 * trireme icon even when a lone Boot sits in the same hex. Real reports pack
 * many lone convoys of different classes into the same coastal hex, so the
 * parse order must not pick the icon there (a lone Boot ahead of a lone
 * Trireme read as „small boats only”).
 */
export function representativeShip(region: Region): Ship | null {
  let best: Ship | null = null;
  for (const ship of region.ships ?? []) {
    if (best === null) {
      best = ship;
      continue;
    }
    if (ship.anzahl > best.anzahl) {
      best = ship;
    } else if (
      ship.anzahl === best.anzahl &&
      iconRank(shipIcon(ship.typ)) > iconRank(shipIcon(best.typ))
    ) {
      best = ship;
    }
  }
  return best;
}

/** Radius formatting for the hover text: 3 stays „3", 6.481 becomes „6.5". */
function fmtRadius(r: number): string {
  const s = r.toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
}

/**
 * The status-line suffix describing what the overlays say about a region
 * (DESIGN §10 decision 3 — hover text instead of a legend panel), e.g.
 * „Hafen (Größe 25) · Leuchtturm (Größe 100, Radius 3) · Karavelle ×77".
 */
export function shippingHover(region: Region): string | null {
  const parts: string[] = [];

  if (region.harbor !== undefined) {
    const size = region.harbor.size;
    parts.push(
      isCompleteHarbor(size)
        ? `Hafen (Größe ${size})`
        : `Hafen im Bau (Größe ${size})`,
    );
  }

  const lighthouses = region.lighthouses;
  if (lighthouses !== undefined && lighthouses.length > 0) {
    if (lighthouses.length === 1) {
      const size = lighthouses[0]!.size;
      parts.push(
        isEffectiveLighthouse(size)
          ? `Leuchtturm (Größe ${size}, Radius ${fmtRadius(driftRadius(size))})`
          : `Leuchtturm (Größe ${size})`,
      );
    } else {
      const max = Math.max(...lighthouses.map((l) => l.size));
      parts.push(`${lighthouses.length} Leuchttürme (größter ${max})`);
    }
  }

  const ships = region.ships;
  if (ships !== undefined && ships.length > 0) {
    const byType = new Map<string, number>();
    for (const ship of ships)
      byType.set(ship.typ, (byType.get(ship.typ) ?? 0) + ship.anzahl);
    const sorted = [...byType.entries()].sort((a, b) => b[1] - a[1]);
    const shown = sorted.slice(0, 3);
    if (sorted.length === 1) {
      const [typ, n] = shown[0]!;
      parts.push(n > 1 ? `${typ} ×${n}` : typ);
    } else {
      const total = ships.reduce((sum, s) => sum + s.anzahl, 0);
      const list = shown
        .map(([typ, n]) => (n > 1 ? `${typ} ×${n}` : typ))
        .join(', ');
      const rest = sorted.length - shown.length;
      parts.push(
        `${total} Schiffe (${list}${rest > 0 ? ` +${rest} weitere` : ''})`,
      );
    }
  }

  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * The sea-facing edges of a land hex, moved out into the water: `[x1, y1, x2, y2]`
 * in world px. `reach` is the distance as a share of the way to the centre of the
 * ocean hex. Neighbouring edges meet: around a headland the corner moves away from
 * the land, in a bay towards the middle of the water.
 */
export function shoreEdges(
  region: { x: number; y: number },
  terrainAt: (x: number, y: number) => Terrain | undefined,
  reach: number,
): [number, number, number, number][] {
  const land = cellCenter(region.x, region.y);
  const sea = NEIGHBOURS.map(
    ([dx, dy]) => terrainAt(region.x + dx, region.y + dy) === 'ocean',
  );
  const edges: [number, number, number, number][] = [];
  NEIGHBOURS.forEach(([dx, dy], k) => {
    if (!sea[k]) return;
    const water = cellCenter(region.x + dx, region.y + dy);
    const move = (vertex: number): [number, number] => {
      const [vx, vy] = HEX_VERTICES[vertex]!;
      const x = land.px - CELL_W / 2 + vx;
      const y = land.py - CELL_W / 2 + vy;
      // the third hex at this corner is the other neighbour that touches it
      const third = NEIGHBOUR_EDGES.findIndex(
        (edge, other) => other !== k && edge.includes(vertex),
      );
      return sea[third]
        ? [x + (x - land.px) * reach, y + (y - land.py) * reach]
        : [x + (water.px - x) * reach, y + (water.py - y) * reach];
    };
    const [a, b] = NEIGHBOUR_EDGES[k]!;
    edges.push([...move(a), ...move(b)]);
  });
  return edges;
}
