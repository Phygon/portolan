/**
 * What a ship may do on a route (DESIGN.md §20). Pure like the rest of
 * `route/`. Directions index `ROUTE_DIRS`, which matches the CR's `Kueste`
 * (0=NW 1=NO 2=O 3=SO 4=SW 5=W).
 */
import type { Terrain } from '../model.ts';
import { ROUTE_DIRS, type Route } from './route.ts';

/** A ship at a coast leaves towards it or one of its two neighbours. */
export function mayDepart(coast: number | null, dir: number): boolean {
  return coast === null || [0, 1, 5].includes((dir - coast + 6) % 6);
}

/** Ships larger than a boat need plains, forest or a finished harbor. */
export function canLand(
  terrain: Terrain | undefined,
  harbor: boolean,
  boat: boolean,
): boolean {
  return boat || harbor || terrain === 'plains' || terrain === 'forest';
}

const isWater = (terrain: Terrain | undefined): boolean =>
  terrain === undefined || terrain === 'ocean';

type TerrainAt = (x: number, y: number) => Terrain | undefined;

/** The coast a ship lies at after the route's step `i`, if that step landed. */
export function landedCoast(
  route: Route,
  i: number,
  terrainAt: TerrainAt,
): number | null {
  const step = route.steps[i];
  if (!step) return null;
  const { dx, dy } = ROUTE_DIRS[step.dir]!;
  return isWater(terrainAt(step.x, step.y)) &&
    !isWater(terrainAt(step.x + dx, step.y + dy))
    ? (step.dir + 3) % 6
    : null;
}

/** The first direction of a route a ship could not leave a coast in. */
export function departureViolation(
  route: Route,
  terrainAt: TerrainAt,
  hasHarbor: (x: number, y: number) => boolean,
  startCoast: number | null,
): string | null {
  for (let i = 0; i < route.steps.length; i++) {
    const { x, y, dir } = route.steps[i]!;
    const { token, dx, dy } = ROUTE_DIRS[dir]!;
    if (isWater(terrainAt(x, y)) || !isWater(terrainAt(x + dx, y + dy)))
      continue;
    const before = route.steps[i - 1];
    const landed =
      before &&
      before.x + ROUTE_DIRS[before.dir]!.dx === x &&
      before.y + ROUTE_DIRS[before.dir]!.dy === y
        ? landedCoast(route, i - 1, terrainAt)
        : null;
    const coast =
      landed !== null
        ? hasHarbor(x, y)
          ? null
          : landed
        : x === route.start.x && y === route.start.y
          ? startCoast
          : null;
    if (!mayDepart(coast, dir)) return token;
  }
  return null;
}
