/**
 * Auto navigation: a shortest path over the hex grid from one cell to
 * another — A* with a binary heap, the axial neighbours from `hex.ts`.
 *
 * Pure and DOM-free like the rest of `route/`: it walks coordinates, never
 * the map. csmapfx has no goal-directed routing (its `scout.cpp` is a
 * genetic sea-scout that evolves exploration walks, not an A→B path), so
 * this is portolan's own.
 *
 * Costs: Eressea-faithfully coarse — on land the terrain does not change
 * movement (wiki.eressea.de „Reisen": every region costs one turn; streets
 * are the later refinement), so passable land/sea cells cost 1 and what matters
 * is what **blocks**: `routeCost()` turns a terrain into a route mode's
 * passability. The coast/mixed modes add weighted water and transition costs
 * in `compute.ts`. The `enter` hook carries these costs (plus the goal exemption)
 * into `findPath`; costs ≥ 1 keep the heuristic admissible.
 */
import type { Terrain } from '../model.ts';
import { NEIGHBOURS } from '../render/hex.ts';

/** A route runs over land, open water, or a weighted coast/mixed walk. */
export type RouteMode = 'land' | 'sea' | 'coast' | 'mixed';

/**
 * Cost of entering one cell in a route mode: normally 1 when passable,
 * `Infinity` when it blocks; weighted coast/mixed water costs 5. The land definition matches the island flood (everything
 * that is not open water or an unbreakable wall — ice, passages, halls and
 * fog count as land, the viewer does not know better), plus `wall`: a wall
 * is a wall. Dense fog (`fogDense`) blocks like a firewall. A sea route crosses open water only — `ocean` and the empty
 * cells the viewer paints as ocean; land, ice, mahlstrom, firewalls and
 * walls block ships (pack ice stops ships in Eressea too).
 */
export function routeCost(
  mode: RouteMode,
  terrain: Terrain | undefined,
): number {
  if (mode === 'sea')
    return terrain === 'ocean' || terrain === undefined ? 1 : Infinity;
  if (mode === 'coast' || mode === 'mixed') {
    // The coast/mixed searches add neighbour-aware costs and land/water
    // transitions in `compute.ts`. This base cost is also the admissible
    // minimum for A*.
    if (terrain === 'ocean' || terrain === undefined) return 5;
    return routeCost('land', terrain);
  }
  if (terrain === undefined) return Infinity;
  if (
    terrain === 'ocean' ||
    terrain === 'mahlstrom' ||
    terrain === 'firewall' ||
    terrain === 'fogDense' ||
    terrain === 'wall'
  )
    return Infinity;
  return 1;
}

export interface HexPos {
  x: number;
  y: number;
}

export interface PathOptions {
  /**
   * Cost of entering a cell. Must be ≥ 1 for the heuristic to stay
   * admissible; `Infinity` or anything ≤ 0 marks the cell impassable.
   * Default: every cell costs 1.
   */
  enter?: (x: number, y: number, fromX: number, fromY: number) => number;
  /**
   * Expansion budget. The grid is infinite, so a walled-off goal would make
   * A* wander forever — past this many popped nodes the search gives up and
   * returns `null`. A whole-map search (~150k cells) stays far below it.
   * Default: 500 000.
   */
  maxExpand?: number;
}

/** Axial hex distance — the same six-neighbour metric as `NEIGHBOURS`. */
export function hexDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = ax - bx;
  const dy = ay - by;
  return (Math.abs(dx) + Math.abs(dy) + Math.abs(dx + dy)) / 2;
}

/**
 * What the search got closest to when the goal turned out unreachable: the
 * path from `start` to the closed node with the smallest hex distance to
 * `goal` — the best partial walk the mode managed.
 */
export interface PathFailure {
  cells: HexPos[];
  /** the cell it ends on — the closest the search got */
  end: HexPos;
  /** hex distance from `end` to the goal when the search gave up */
  distance: number;
}

export type PathOutcome = { cells: HexPos[] } | { failure: PathFailure };

/**
 * A* over the infinite hex grid. Returns the cells from `start` to `goal`
 * inclusive, or `null` when `goal` is unreachable (only possible with an
 * `enter` that walls it off — an unweighted grid is always connected).
 * `start` is seeded without an `enter` check, so a route may start on a cell
 * its own mode would not pass through — a sea route leaves from a coastal
 * region; an inland start simply finds no way out.
 *
 * Nodes are keyed by a single number: both coordinates are bounded well
 * inside ±2²⁰ by any real map, and `(x + 2²⁰) · 2²¹ + (y + 2²⁰)` stays far
 * under 2⁵³, so the encoding is exact and collision-free.
 */
export function findPath(
  start: HexPos,
  goal: HexPos,
  opts: PathOptions = {},
): HexPos[] | null {
  const outcome = findPathDetailed(start, goal, opts);
  return outcome && 'cells' in outcome ? outcome.cells : null;
}

/**
 * Like {@link findPath}, but a failure carries the best partial path
 * instead of just `null` — for drawing "how far this mode got" when there
 * is no way through (an island to an inland goal, a walled-off target).
 */
export function findPathDetailed(
  start: HexPos,
  goal: HexPos,
  opts: PathOptions = {},
): PathOutcome | null {
  const enter = opts.enter ?? (() => 1);
  if (start.x === goal.x && start.y === goal.y)
    return { cells: [{ ...start }] };

  const key = (x: number, y: number): number =>
    (x + 2 ** 20) * 2 ** 21 + (y + 2 ** 20);
  const h = (x: number, y: number): number => hexDistance(x, y, goal.x, goal.y);

  // binary min-heap on f, ties broken towards the goal (smaller h)
  const heapK: number[] = []; // key
  const heapX: number[] = [];
  const heapY: number[] = [];
  const heapF: number[] = [];
  const heapH: number[] = [];
  const less = (i: number, j: number): boolean =>
    heapF[i]! < heapF[j]! || (heapF[i] === heapF[j] && heapH[i]! < heapH[j]!);
  const push = (
    k: number,
    x: number,
    y: number,
    f: number,
    hv: number,
  ): void => {
    heapK.push(k);
    heapX.push(x);
    heapY.push(y);
    heapF.push(f);
    heapH.push(hv);
    let i = heapK.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!less(i, p)) break;
      for (const arr of [heapK, heapX, heapY, heapF, heapH]) {
        const t = arr[i]!;
        arr[i] = arr[p]!;
        arr[p] = t;
      }
      i = p;
    }
  };
  const pop = (): { k: number; x: number; y: number } => {
    const top = { k: heapK[0]!, x: heapX[0]!, y: heapY[0]! };
    const lastK = heapK.pop()!;
    const lastX = heapX.pop()!;
    const lastY = heapY.pop()!;
    const lastF = heapF.pop()!;
    const lastH = heapH.pop()!;
    if (heapK.length > 0) {
      heapK[0] = lastK;
      heapX[0] = lastX;
      heapY[0] = lastY;
      heapF[0] = lastF;
      heapH[0] = lastH;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heapK.length && less(l, m)) m = l;
        if (r < heapK.length && less(r, m)) m = r;
        if (m === i) break;
        for (const arr of [heapK, heapX, heapY, heapF, heapH]) {
          const t = arr[i]!;
          arr[i] = arr[m]!;
          arr[m] = t;
        }
        i = m;
      }
    }
    return top;
  };

  const startKey = key(start.x, start.y);
  const gScore = new Map<number, number>([[startKey, 0]]);
  const cameFrom = new Map<number, number>();
  const h0 = h(start.x, start.y);
  push(startKey, start.x, start.y, h0, h0);

  // walk a cameFrom chain back to the start
  const walk = (k: number, x: number, y: number): HexPos[] => {
    const path: HexPos[] = [{ x, y }];
    let cur = k;
    for (;;) {
      const prev = cameFrom.get(cur);
      if (prev === undefined) break;
      cur = prev;
      path.push({
        x: Math.floor(cur / 2 ** 21) - 2 ** 20,
        y: (cur % 2 ** 21) - 2 ** 20,
      });
    }
    return path.reverse();
  };

  const maxExpand = opts.maxExpand ?? 500_000;
  let expanded = 0;
  // the closed node closest to the goal — the partial path's end when the
  // search gives up (budget spent or the frontier empty)
  let bestK = -1;
  let bestX = start.x;
  let bestY = start.y;
  let bestH = h0;
  const giveUp = (): PathOutcome => {
    if (bestK < 0)
      return {
        failure: { cells: [{ ...start }], end: { ...start }, distance: h0 },
      };
    return {
      failure: {
        cells: walk(bestK, bestX, bestY),
        end: { x: bestX, y: bestY },
        distance: bestH,
      },
    };
  };
  while (heapK.length > 0) {
    // the goal is walled off (or the map is bigger than any path here)
    if (++expanded > maxExpand) return giveUp();
    const { k, x, y } = pop();
    if (x === goal.x && y === goal.y) return { cells: walk(k, x, y) };
    const hx = h(x, y);
    if (hx < bestH || (hx === bestH && bestK < 0)) {
      bestK = k;
      bestX = x;
      bestY = y;
      bestH = hx;
    }
    const g = gScore.get(k)!;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = x + dx;
      const ny = y + dy;
      const cost = enter(nx, ny, x, y);
      if (!(cost > 0) || !Number.isFinite(cost)) continue; // impassable
      const nk = key(nx, ny);
      const ng = g + cost;
      if (ng >= (gScore.get(nk) ?? Infinity)) continue;
      gScore.set(nk, ng);
      cameFrom.set(nk, k);
      const hv = h(nx, ny);
      push(nk, nx, ny, ng + hv, hv);
    }
  }
  return giveUp();
}
