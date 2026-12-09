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
 * is the **mode choice** — a route runs over land or sea, never both — and
 * the sea-goal exemption (a sea route may end on a coastal cell its own mode
 * would not pass through).
 */
import type { Terrain } from '../model.ts';
import {
  findPathDetailed,
  type HexPos,
  hexDistance,
  type RouteMode,
  routeCost,
} from './astar.ts';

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
 * water → sea first, land → land first), fall back to the other, and keep the
 * partial walk that ended closest to the goal when neither mode gets through.
 * `forceSea` skips the land attempt. `maxExpand` caps the A* per mode (the
 * interactive previews cap it low so the GUI stays responsive); `terrainAt`
 * is the terrain lookup for the cells the search walks.
 */
export function computeRouteCore(
  from: HexPos,
  goal: HexPos,
  forceSea: boolean,
  maxExpand: number | undefined,
  terrainAt: (x: number, y: number) => Terrain | undefined,
): RouteOutcome {
  const start = terrainAt(from.x, from.y);
  const seaStart = start === 'ocean' || start === undefined;
  const modes: RouteMode[] = forceSea
    ? ['sea']
    : seaStart
      ? ['sea', 'land']
      : ['land', 'sea'];
  let best: {
    cells: HexPos[];
    end: HexPos;
    mode: RouteMode;
    d: number;
  } | null = null;
  for (const mode of modes) {
    const enter = (x: number, y: number): number =>
      mode === 'sea' && x === goal.x && y === goal.y
        ? 1
        : routeCost(mode, terrainAt(x, y));
    const outcome = findPathDetailed(
      from,
      goal,
      maxExpand === undefined ? { enter } : { enter, maxExpand },
    );
    if (outcome && 'cells' in outcome)
      return { ok: true, path: outcome.cells, mode };
    if (outcome) {
      // the partial path that ended closest to the goal wins the display
      const d = hexDistance(
        outcome.failure.end.x,
        outcome.failure.end.y,
        goal.x,
        goal.y,
      );
      if (!best || d < best.d) best = { ...outcome.failure, mode, d };
    }
  }
  return { ok: false, partial: best };
}
