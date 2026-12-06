import { describe, expect, it } from 'vitest';
import {
  isRouteInput,
  parseRoute,
  pathToTokens,
  ROUTE_DIRS,
  unknownTokens,
} from '../src/route/route.ts';

const START = { x: 10, y: 20 };

/** every step as "from->to" cell pairs, for readable assertions */
function path(route: NonNullable<ReturnType<typeof parseRoute>>): string[] {
  return route.steps.map((s) => {
    const d = ROUTE_DIRS[s.dir]!;
    return `${s.x},${s.y}->${s.x + d.dx},${s.y + d.dy}${s.paused ? '(grey)' : ''}`;
  });
}

describe('route grammar (csmapfx sendRouteCmds)', () => {
  it('only NACH/ROUTE lines are routes, in any case', () => {
    expect(isRouteInput('NACH O')).toBe(true);
    expect(isRouteInput('nach O')).toBe(true);
    expect(isRouteInput('  Route O ')).toBe(true);
    expect(isRouteInput('ROUTE')).toBe(true);
    expect(isRouteInput('')).toBe(false);
    expect(isRouteInput('NAX O')).toBe(false);
    expect(isRouteInput('3+4')).toBe(false);
    expect(parseRoute('O O', START)).toBeNull();
    expect(parseRoute('1+1', START)).toBeNull();
  });

  it('walks the six directions with csmapfx offsets', () => {
    // NW(-1,+1) NO(0,+1) O(+1,0) SO(+1,-1) SW(0,-1) W(-1,0)
    const route = parseRoute('NACH NW NO O SO SW W', START);
    expect(route).not.toBeNull();
    expect(path(route!)).toEqual([
      '10,20->9,21',
      '9,21->9,22',
      '9,22->10,22',
      '10,22->11,21',
      '11,21->11,20',
      '11,20->10,20',
    ]);
    expect(route!.end).toEqual({ x: 10, y: 20 }); // back at the start
  });

  it('matches direction tokens case-insensitively', () => {
    const route = parseRoute('nach o NO so sW w', START);
    expect(route!.steps.map((s) => s.dir)).toEqual([2, 1, 3, 4, 5]);
  });

  it('accepts the OSTEN/WESTEN prefix forms', () => {
    const route = parseRoute('NACH OSTEN OST WESTEN WES', START);
    expect(route!.steps.map((s) => s.dir)).toEqual([2, 2, 5, 5]);
  });

  it('PAUSE greys the following arrows without moving, any prefix counts', () => {
    expect(parseRoute('NACH O P O SW', START)).toEqual(
      parseRoute('NACH O PAUSE O SW', START),
    );
    expect(parseRoute('NACH O PAU O', START)!.steps[1]!.paused).toBe(true);
    const route = parseRoute('NACH O PAUSE O SW', START);
    expect(path(route!)).toEqual([
      '10,20->11,20',
      '11,20->12,20(grey)',
      '12,20->12,19(grey)',
    ]);
  });

  it('an embedded NACH/ROUTE restarts and un-greys', () => {
    const route = parseRoute('NACH O PAUSE O NACH O', START);
    expect(path(route!)).toEqual([
      '10,20->11,20',
      '11,20->12,20(grey)',
      '10,20->11,20',
    ]);
    expect(route!.end).toEqual({ x: 11, y: 20 });
  });

  it('an unknown token ends the route, the rest is not read', () => {
    const route = parseRoute('NACH O O X NO W', START);
    expect(route!.steps).toHaveLength(2);
    expect(route!.end).toEqual({ x: 12, y: 20 });
  });

  it('reports the unknown token that ended the route', () => {
    expect(parseRoute('NACH O O XQ NO', START)!.stoppedAt).toEqual({
      token: 'XQ',
      index: 3,
    });
    // the token is reported as typed — no uppercasing
    expect(parseRoute('NACH o o xq', START)!.stoppedAt).toEqual({
      token: 'xq',
      index: 3,
    });
  });

  it('unknownTokens lists every typo in the line, in order', () => {
    // parseRoute stops at the first one, the highlighter must see all of them
    expect(unknownTokens('NACH o xy NO ab')).toEqual([
      { token: 'xy', index: 2 },
      { token: 'ab', index: 4 },
    ]);
    expect(unknownTokens('NACH O O')).toEqual([]);
    expect(unknownTokens('NACH PAUSE OSTEN')).toEqual([]); // grammar forms, any case
    expect(unknownTokens('ROUTE /')).toEqual([]); // a lone slash is the search opening
    expect(unknownTokens('1+1')).toEqual([]); // not a route line
    expect(unknownTokens('ROUTE')).toEqual([]);
  });

  it('a route without an unknown token has no stoppedAt', () => {
    expect(parseRoute('NACH O O', START)!.stoppedAt).toBeUndefined();
    expect(parseRoute('NACH', START)!.stoppedAt).toBeUndefined();
    expect(parseRoute('NACH O PAUSE O', START)!.stoppedAt).toBeUndefined();
  });

  it('a bare NACH is a route with no steps', () => {
    const route = parseRoute('NACH', START);
    expect(route).not.toBeNull();
    expect(route!.steps).toEqual([]);
    expect(route!.end).toEqual(START);
    expect(parseRoute('route', START)!.steps).toEqual([]);
  });

  it('keeps the start cell even though steps mutate their own copies', () => {
    const route = parseRoute('NACH O', START);
    expect(route!.start).toEqual(START);
    expect(START).toEqual({ x: 10, y: 20 }); // the caller's object is untouched
  });
});

describe('English direction aliases (portolan addition)', () => {
  it('E/NE/SE map to east/northeast/southeast', () => {
    const route = parseRoute('NACH E NE SE', START);
    expect(route!.steps.map((s) => s.dir)).toEqual([2, 1, 3]);
  });

  it('move exactly like their German tokens NO/O/SO', () => {
    expect(path(parseRoute('NACH NE E SE', START)!)).toEqual(
      path(parseRoute('NACH NO O SO', START)!),
    );
  });

  it('match case-insensitively and mix with German tokens', () => {
    const route = parseRoute('nach e NO se O', START);
    expect(route!.steps.map((s) => s.dir)).toEqual([2, 1, 3, 2]);
  });

  it('E is an east step, not a PAUSE prefix', () => {
    const route = parseRoute('NACH E', START);
    expect(route!.steps).toHaveLength(1);
    expect(route!.steps[0]!.dir).toBe(2);
    expect(route!.steps[0]!.paused).toBe(false);
  });
});

describe('turn ends (portolan numbered badges)', () => {
  it('records the hex each PAUSE fell on', () => {
    const route = parseRoute('NACH O O PAUSE O PAUSE', START);
    // O O walks to (12,20); PAUSE #1 there; O to (13,20); PAUSE #2 there
    expect(route!.turnEnds).toEqual([
      { x: 12, y: 20 },
      { x: 13, y: 20 },
    ]);
  });

  it('records a pause on the start hex when the route pauses before moving', () => {
    const route = parseRoute('NACH PAUSE O', START);
    expect(route!.turnEnds).toEqual([{ x: 10, y: 20 }]);
  });

  it('records consecutive pauses on one hex only once', () => {
    const route = parseRoute('NACH O PAUSE PAUSE P O', START);
    expect(route!.turnEnds).toEqual([{ x: 11, y: 20 }]);
  });

  it('is empty when there is no PAUSE', () => {
    expect(parseRoute('NACH O O', START)!.turnEnds).toEqual([]);
    expect(parseRoute('NACH', START)!.turnEnds).toEqual([]);
  });
});

describe('pathToTokens', () => {
  it('turns a committed path into canonical direction tokens', () => {
    // O, NO, SO and back west — one token per axial step
    expect(
      pathToTokens([
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 0 },
        { x: 1, y: 0 },
      ]),
    ).toBe('O NO SO W');
  });

  it('round-trips: parseRoute replays exactly what pathToTokens wrote', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: -1, y: 1 },
    ];
    const route = parseRoute(`ROUTE ${pathToTokens(path)}`, path[0]!);
    expect(route).not.toBeNull();
    expect(route!.steps).toHaveLength(path.length - 1);
    expect(route!.end).toEqual(path[path.length - 1]);
  });

  it('is empty for a single cell and skips non-neighbour jumps', () => {
    expect(pathToTokens([{ x: 3, y: 3 }])).toBe('');
    expect(
      pathToTokens([
        { x: 0, y: 0 },
        { x: 5, y: 2 }, // not a neighbour — contributes nothing
      ]),
    ).toBe('');
  });
});
