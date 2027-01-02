/**
 * Route computation: the sea/land mode choice and the A* over the hex grid.
 *
 * Pure and DOM-free like the rest of `route/` — it walks coordinates and a
 * terrain lookup, never the map. The interactive previews run this on the
 * **route worker** (`worker/route-worker.ts`) so a pointermove or keystroke
 * never blocks the GUI; `terrainAt` is the caller's terrain lookup (the
 * viewer's `byCell` on the main thread, a posted terrain map in the worker).
 *
 * Costs are Eressea-faithfully coarse (see `route/astar.ts`): every passable
 * cell costs 1, only `routeCost` blocks. What this adds on top of `findPath`
 * is the **mode choice** and the sea-goal exemption (a sea route may end on a
 * coastal cell its own mode would not pass through).
 */
import type { Terrain } from '../model.ts';
import { NEIGHBOURS } from '../render/hex.ts';
import {
  findPathDetailed,
  type HexPos,
  hexDistance,
  type RouteMode,
  routeCost,
} from './astar.ts';
import { ROUTE_DIRS as NEIGHBOUR_DIRS } from './route.ts';
import { mayDepart } from './ship.ts';

/** What limits the ship: the coast it leaves the start from, and where it
 *  may go ashore. */
export interface ShipLimits {
  coast?: number | null;
  canLandAt?: (x: number, y: number) => boolean;
}

/** A computed route: a whole path with its mode, or the best partial walk. */
export type RouteOutcome =
  | { ok: true; path: HexPos[]; mode: RouteMode }
  | {
      ok: false;
      /** the best partial walk either mode managed — no way through */
      partial: { cells: HexPos[]; end: HexPos; mode: RouteMode } | null;
    };

/**
 * The route from `from` to `goal`: try the mode the start cell suggests (open
 * water → sea first, land → land first), fall back to the other, then try the
 * weighted mixed fallback. Keep the partial walk that ended closest to the goal
 * when no mode gets through. `forceSea` skips both the land and mixed attempts;
 * `forceLand` skips both the sea and mixed attempts. `coast` uses the UI
 * prototype's priority:
 * a preference for coastal water on sea routes: coastal water cost 1, open
 * water 5, land 1 and a 2-point land/water transition for mixed fallback.
 * Forced land ignores the preference; forced sea keeps the route sea-only.
 * Walls remain impassable. `maxExpand` caps each A* attempt (the interactive
 * previews cap it low so the GUI stays responsive); `terrainAt` is the terrain
 * lookup for the cells the search walks.
 */
export function computeRouteCore(
  from: HexPos,
  goal: HexPos,
  forceSea: boolean,
  maxExpand: number | undefined,
  terrainAt: (x: number, y: number) => Terrain | undefined,
  coast = false,
  forceLand = false,
  ship: ShipLimits = {},
): RouteOutcome {
  let best: {
    cells: HexPos[];
    end: HexPos;
    mode: RouteMode;
    d: number;
  } | null = null;

  const run = (
    mode: RouteMode,
    enter: (x: number, y: number, fromX: number, fromY: number) => number,
  ): RouteOutcome | null => {
    // the ship's limits hold in every mode that goes on or off the water
    const limited: typeof enter = (x, y, fromX, fromY) => {
      const wet = isWater(terrainAt(x, y));
      if (wet === isWater(terrainAt(fromX, fromY)))
        return enter(x, y, fromX, fromY);
      if (!wet && ship.canLandAt && !ship.canLandAt(x, y)) return Infinity;
      if (wet && fromX === from.x && fromY === from.y) {
        const dir = NEIGHBOUR_DIRS.findIndex(
          (d) => d.dx === x - fromX && d.dy === y - fromY,
        );
        if (!mayDepart(ship.coast ?? null, dir)) return Infinity;
      }
      return enter(x, y, fromX, fromY);
    };
    const outcome = findPathDetailed(
      from,
      goal,
      maxExpand === undefined
        ? { enter: limited }
        : { enter: limited, maxExpand },
    );
    if (outcome && 'cells' in outcome)
      return { ok: true, path: outcome.cells, mode };
    if (outcome) {
      // The partial path that ended closest to the goal wins the display.
      const d = hexDistance(
        outcome.failure.end.x,
        outcome.failure.end.y,
        goal.x,
        goal.y,
      );
      if (!best || d < best.d) best = { ...outcome.failure, mode, d };
    }
    return null;
  };

  const isWater = (terrain: Terrain | undefined): boolean =>
    terrain === undefined || terrain === 'ocean';
  const isCoastal = (x: number, y: number): boolean =>
    NEIGHBOURS.some(([dx, dy]) => {
      const neighbour = terrainAt(x + dx, y + dy);
      return (
        neighbour === 'firewall' ||
        neighbour === 'fogDense' ||
        (neighbour !== undefined && routeCost('land', neighbour) === 1)
      );
    });
  const mixedEnter = (
    x: number,
    y: number,
    fromX: number,
    fromY: number,
  ): number => {
    const terrain = terrainAt(x, y);
    const base = isWater(terrain)
      ? isCoastal(x, y)
        ? 1
        : 5
      : routeCost('land', terrain);
    if (!Number.isFinite(base)) return Infinity;
    const transition =
      isWater(terrainAt(fromX, fromY)) !== isWater(terrain) ? 2 : 0;
    return base + transition;
  };

  if (coast && !forceLand) {
    const waterEnter = (x: number, y: number): number => {
      const terrain = terrainAt(x, y);
      if (!isWater(terrain)) {
        const canEndHere =
          x === goal.x && y === goal.y && routeCost('land', terrain) === 1;
        return canEndHere ? 1 : Infinity;
      }
      // Empty cells are painted as ocean too. Open water is a costly fallback,
      // but a water-only route is still preferred over the other attempts.
      return isCoastal(x, y) ? 1 : 5;
    };
    const landEnter = (x: number, y: number): number =>
      routeCost('land', terrainAt(x, y));
    const startIsWater = isWater(terrainAt(from.x, from.y));
    let landResult: RouteOutcome | null = null;
    let landTried = false;

    // Automatic routing keeps its normal land-first choice. If that land
    // route exists, the coast preference is intentionally ignored.
    if (!forceSea && !startIsWater) {
      landTried = true;
      landResult = run('land', landEnter);
      if (landResult) return landResult;
    }

    // A sea route, including a forced sea route, may prefer coastal water.
    const coastalResult = run('coast', waterEnter);
    if (coastalResult) return coastalResult;

    if (!forceSea) {
      // If no sea route exists, retain automatic routing's land fallback.
      if (!landTried) {
        landResult = run('land', landEnter);
        if (landResult) return landResult;
      }
      const mixedResult = run('coast', mixedEnter);
      if (mixedResult) return mixedResult;
    }
    // If the preferred search was budget-limited, ordinary mode selection
    // below remains a fallback.
  }

  const start = terrainAt(from.x, from.y);
  const seaStart = isWater(start);
  const modes: RouteMode[] = forceSea
    ? ['sea']
    : forceLand
      ? ['land']
      : seaStart
        ? ['sea', 'land']
        : ['land', 'sea'];
  for (const mode of modes) {
    const enter = (
      x: number,
      y: number,
      fromX: number,
      fromY: number,
    ): number => {
      // Only a sea route may land on a cell its own terrain would block, and
      // only when it arrives from water. A land start cannot walk directly
      // onto a land goal; it must first leave over water.
      const terrain = terrainAt(x, y);
      if (
        mode === 'sea' &&
        x === goal.x &&
        y === goal.y &&
        routeCost('land', terrain) === 1 &&
        isWater(terrainAt(fromX, fromY))
      )
        return 1;
      return routeCost(mode, terrain);
    };
    const result = run(mode, enter);
    if (result) return result;
  }
  // Neither pure mode can cross a land/water/land corridor. The weighted
  // fallback may use both, with a small transition penalty; it is tried only
  // after the pure routes so their simpler paths keep priority.
  if (!forceSea && !forceLand) {
    const result = run('mixed', mixedEnter);
    if (result) return result;
  }
  return { ok: false, partial: best };
}
