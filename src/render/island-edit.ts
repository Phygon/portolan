/**
 * Cleaning up island names by hand (DESIGN.md §19): give hexes to an island,
 * take that back, and find the land that carries several names. Pure.
 */
import type { Region } from '../model.ts';
import {
  cellId,
  type IslandMap,
  type IslandRenames,
  islandKey,
  isPin,
  type Landmass,
  parseIslandKey,
  type Rename,
  resolveIslands,
} from './islands.ts';

/**
 * Make `cells` (hexes of one plane) part of the island `name`. `regions` are
 * that plane's. A typed name anchored on one of them stays with the rest of
 * its island.
 */
export function pinCells(
  renames: IslandRenames,
  regions: Region[],
  cells: readonly Region[],
  name: string,
): Map<string, Rename> {
  const next = new Map(renames);
  const taken = new Set(cells.map((r) => cellId(r.x, r.y)));
  const islands = resolveIslands(regions, renames);
  for (const [key, rename] of renames) {
    const at = parseIslandKey(key);
    if (!at || isPin(rename) || at.plane !== regions[0]?.plane) continue;
    if (!taken.has(cellId(at.x, at.y))) continue;
    const left = islands
      .islandAt(at.x, at.y)
      ?.cells.filter((r) => !taken.has(cellId(r.x, r.y)));
    next.delete(key);
    if (left?.length) next.set(islandKey(left), rename);
  }
  for (const r of cells) {
    if (!islands.landmassOf.has(cellId(r.x, r.y))) continue;
    next.set(`${r.x},${r.y},${r.plane}`, { name, was: [], pin: true });
  }
  return next;
}

/** Drop the hand-set hexes among `cells`: the report decides again. */
export function unpinCells(
  renames: IslandRenames,
  cells: readonly Region[],
): Map<string, Rename> {
  const next = new Map(renames);
  for (const r of cells) {
    const key = `${r.x},${r.y},${r.plane}`;
    const rename = next.get(key);
    if (rename !== undefined && isPin(rename)) next.delete(key);
  }
  return next;
}

/** All parts of the land `island` lies on, itself included. */
export function partsOfLand(islands: IslandMap, island: Landmass): Landmass[] {
  return islands.landmasses.filter((l) => l.land === island.land);
}

/** Land with more than one island name on it, biggest first. */
export function splitLands(islands: IslandMap): Landmass[][] {
  const lands = new Map<number, Landmass[]>();
  for (const landmass of islands.landmasses) {
    if (landmass.name === undefined) continue;
    const parts = lands.get(landmass.land);
    if (parts) parts.push(landmass);
    else lands.set(landmass.land, [landmass]);
  }
  const size = (parts: Landmass[]) =>
    parts.reduce((n, p) => n + p.cells.length, 0);
  return [...lands.values()]
    .filter((parts) => parts.length > 1)
    .sort((a, b) => size(b) - size(a));
}
