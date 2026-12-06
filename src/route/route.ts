/**
 * The "Taschenrechner" route grammar, ported from csmapfx
 * `FXCSMap::sendRouteCmds` (map.cpp): a line that starts with `NACH` or
 * `ROUTE` walks hexes from a start region in the six directions and yields
 * one arrow per step.
 *
 * Pure and DOM-free like `render/hex.ts`: `parseRoute()` turns text plus a
 * start cell into steps the renderer draws; it never touches the map.
 *
 * Rules — csmapfx's grammar, plus English direction aliases:
 *   - the first token decides: `NACH`/`ROUTE`, case-insensitive, or the
 *     input is no route at all (`null`);
 *   - direction tokens `NW NO O SO SW W` are matched case-insensitively, and
 *     `O`/`W` also accept any prefix of `OSTEN`/`WESTEN` (csmapfx's
 *     `strncmp(cmd, "OSTEN", cmd.length())`). Portolan also accepts the
 *     English aliases `E`/`NE`/`SE` for `O`/`NO`/`SO` (NW/SW/W are unchanged);
 *   - `PAUSE` (or any prefix of it) marks a turn end without moving — the
 *     arrows that follow keep their normal colour (portolan deviation from
 *     csmapfx, which greys them); an embedded `NACH`/`ROUTE` restarts from
 *     the start cell;
 *   - any other token ends the route — the rest of the line is not read.
 */

/** The six directions, in csmapfx's order (its `x_offset`/`y_offset` arrays).
 *  `alias` is the English equivalent — csmapfx is German-only, portolan accepts
 *  both. NW/SW/W are already identical in English, so they carry no alias. */
export const ROUTE_DIRS: readonly {
  token: string;
  dx: number;
  dy: number;
  alias?: string;
}[] = [
  { token: 'NW', dx: -1, dy: +1 },
  { token: 'NO', dx: 0, dy: +1, alias: 'NE' },
  { token: 'O', dx: +1, dy: 0, alias: 'E' },
  { token: 'SO', dx: +1, dy: -1, alias: 'SE' },
  { token: 'SW', dx: 0, dy: -1 },
  { token: 'W', dx: -1, dy: 0 },
];

/** csmapfx's prefix cases: only O and W have a long German form. */
const LONG_FORMS: readonly (string | undefined)[] = [
  undefined,
  undefined,
  'OSTEN',
  undefined,
  undefined,
  'WESTEN',
];

export interface RouteStep {
  /** the hex the arrow leaves from */
  x: number;
  y: number;
  /** index into `ROUTE_DIRS` */
  dir: number;
  /**
   * true between a `PAUSE` and the next `NACH`/`ROUTE` — a grammar marker
   * only; the viewer draws those arrows in their normal colour
   */
  paused: boolean;
}

export interface Route {
  /** where the walk started, the selected region */
  start: { x: number; y: number };
  steps: RouteStep[];
  /** hex each `PAUSE` fell on — the end of a turn, numbered in order when
   *  drawn (portolan addition; csmapfx has no such markers). Two pauses in a
   *  row on one hex record a single entry. */
  turnEnds: { x: number; y: number }[];
  /** Set when an unknown token ended the route (portolan addition: csmapfx
   *  stops silently, portolan reports it). `token` is as typed, `index` its
   *  position in the whitespace-split line. */
  stoppedAt?: { token: string; index: number } | undefined;
  /** the hex the last step lands on; equals `start` when there are no steps */
  end: { x: number; y: number };
}

/**
 * A committed path as calculator tokens: one direction token per step
 * (`O NO O SO` …) in `ROUTE_DIRS`' canonical German forms. Cells that are
 * not neighbours contribute nothing — A* paths never contain such a step.
 */
export function pathToTokens(
  path: readonly { x: number; y: number }[],
): string {
  const out: string[] = [];
  for (let i = 1; i < path.length; i++) {
    const dx = path[i]!.x - path[i - 1]!.x;
    const dy = path[i]!.y - path[i - 1]!.y;
    const dir = ROUTE_DIRS.find((d) => d.dx === dx && d.dy === dy);
    if (dir) out.push(dir.token);
  }
  return out.join(' ');
}

/** True when the line starts with `NACH` or `ROUTE`, any case. */
export function isRouteInput(input: string): boolean {
  const first = input.trimStart().split(/\s+/)[0];
  if (!first) return false;
  const word = first.toUpperCase();
  return word === 'NACH' || word === 'ROUTE';
}

/** csmapfx's direction match for one token, already uppercased — plus the
 *  English aliases (E/NE/SE) portolan adds on top of the German tokens.
 *  Exported for the box's `/name` expansion, which walks the line itself. */
export function directionOf(token: string): number {
  for (let k = 0; k < ROUTE_DIRS.length; k++) {
    const dir = ROUTE_DIRS[k]!;
    if (token === dir.token) return k;
    if (dir.alias !== undefined && token === dir.alias) return k;
    const long = LONG_FORMS[k];
    // strncmp(cmd, long, cmd.length()) == 0: the token is a prefix of the long form
    if (long?.startsWith(token) && token.length >= 2) return k;
  }
  return -1;
}

/**
 * Every token of a route line that is not part of the grammar, in order —
 * portolan addition: `parseRoute` stops at the first unknown token (csmapfx),
 * but the UI highlights every typo in the line, so this classifies all of
 * them. Empty when the line is not a route.
 */
export function unknownTokens(
  input: string,
): { token: string; index: number }[] {
  if (!isRouteInput(input)) return [];
  const tokens = input.trim().split(/\s+/);
  const bad: { token: string; index: number }[] = [];
  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i]!.toUpperCase();
    if ('PAUSE'.startsWith(token)) continue;
    if (token === 'NACH' || token === 'ROUTE') continue;
    // a `/`-token is the name search (`ROUTE /ritus`), not a typo to pill —
    // the popover explains it while the line waits for the pick
    if (token.startsWith('/')) continue;
    if (directionOf(token) >= 0) continue;
    bad.push({ token: tokens[i]!, index: i });
  }
  return bad;
}

/**
 * Parse a route line from `start`. Returns `null` when the line is not a
 * route (not starting with `NACH`/`ROUTE`); a bare `NACH` is a valid route
 * with no steps, as in csmapfx ("Regionen: 0").
 */
export function parseRoute(
  input: string,
  start: { x: number; y: number },
): Route | null {
  if (!isRouteInput(input)) return null;

  const tokens = input.trim().split(/\s+/);
  const steps: RouteStep[] = [];
  const turnEnds: { x: number; y: number }[] = [];
  let x = start.x;
  let y = start.y;
  let paused = false;
  let stoppedAt: { token: string; index: number } | undefined;

  for (let i = 1; i < tokens.length; i++) {
    const token = tokens[i]!.toUpperCase();

    // csmapfx: strncmp(cmd, "PAUSE", cmd.length()) — the token is a prefix of
    // PAUSE, so even a lone P counts
    if ('PAUSE'.startsWith(token)) {
      paused = true; // grammar marker; the walk does not move
      // portolan: the hex we stand on is the end of a turn — record it for a
      // numbered badge. Two pauses in a row (no move between) record once.
      const last = turnEnds[turnEnds.length - 1];
      if (!last || last.x !== x || last.y !== y) turnEnds.push({ x, y });
      continue;
    }
    if (token === 'NACH' || token === 'ROUTE') {
      x = start.x;
      y = start.y;
      paused = false;
      continue;
    }

    const dir = directionOf(token);
    if (dir < 0) {
      // csmapfx: an unknown token ends the route — portolan also reports it
      stoppedAt = { token: tokens[i]!, index: i };
      break;
    }

    steps.push({ x, y, dir, paused });
    x += ROUTE_DIRS[dir]!.dx;
    y += ROUTE_DIRS[dir]!.dy;
  }

  return { start: { ...start }, steps, turnEnds, stoppedAt, end: { x, y } };
}
