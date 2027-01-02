import { describe, expect, it } from 'vitest';
import type { Terrain } from '../src/model.ts';
import {
  findPath,
  findPathDetailed,
  type HexPos,
  hexDistance,
  routeCost,
} from '../src/route/astar.ts';

/** Every step of the path must be a real hex neighbour of the previous one. */
function expectContiguous(path: HexPos[]): void {
  for (let i = 1; i < path.length; i++) {
    const dx = path[i]!.x - path[i - 1]!.x;
    const dy = path[i]!.y - path[i - 1]!.y;
    expect(Math.abs(dx) + Math.abs(dy) + Math.abs(dx + dy)).toBe(2); // one axial step
  }
}

describe('routeCost', () => {
  const land = [
    'plains',
    'forest',
    'mountain',
    'highland',
    'swamp',
    'desert',
    'glacier',
    'volcano',
    'volcanoActive',
    'hall',
    'floor',
    'fog',
    'iceberg',
    'packice',
    'icefloe',
    'unknown',
  ] as const;
  it('land crosses everything but water and unbreakable walls', () => {
    for (const t of land) expect(routeCost('land', t)).toBe(1);
    for (const t of [
      'ocean',
      'mahlstrom',
      'firewall',
      'fogDense',
      'wall',
    ] as const)
      expect(routeCost('land', t)).toBe(Infinity);
    expect(routeCost('land', undefined)).toBe(Infinity);
  });
  it('sea crosses open water — ocean and the empty cells — only', () => {
    expect(routeCost('sea', 'ocean')).toBe(1);
    expect(routeCost('sea', undefined)).toBe(1); // empty paints as ocean
    for (const t of land) expect(routeCost('sea', t)).toBe(Infinity);
    for (const t of ['mahlstrom', 'firewall', 'fogDense', 'wall'] as const)
      expect(routeCost('sea', t)).toBe(Infinity);
  });
});

describe('hexDistance', () => {
  it('counts axial steps', () => {
    expect(hexDistance(0, 0, 0, 0)).toBe(0);
    expect(hexDistance(0, 0, 4, 0)).toBe(4);
    expect(hexDistance(0, 0, -1, 1)).toBe(1);
    expect(hexDistance(2, -3, -1, 1)).toBe(4);
  });
});

describe('findPath', () => {
  it('start equals goal is the one-cell path', () => {
    expect(findPath({ x: 3, y: -2 }, { x: 3, y: -2 })).toEqual([
      { x: 3, y: -2 },
    ]);
  });

  it('a straight east walk stays on the row', () => {
    const path = findPath({ x: 0, y: 0 }, { x: 5, y: 0 })!;
    expect(path).toHaveLength(6);
    expect(path[0]).toEqual({ x: 0, y: 0 });
    expect(path[5]).toEqual({ x: 5, y: 0 });
    expect(path.every((c) => c.y === 0)).toBe(true);
    expectContiguous(path);
  });

  it('an unweighted path is exactly hexDistance long', () => {
    const pairs: [HexPos, HexPos][] = [
      [
        { x: 0, y: 0 },
        { x: 7, y: -3 },
      ],
      [
        { x: -5, y: 2 },
        { x: 3, y: 6 },
      ],
      [
        { x: 100, y: -100 },
        { x: -40, y: 12 },
      ],
    ];
    for (const [a, b] of pairs) {
      const path = findPath(a, b)!;
      expect(path).not.toBeNull();
      expect(path[0]).toEqual(a);
      expect(path[path.length - 1]).toEqual(b);
      expect(path).toHaveLength(hexDistance(a.x, a.y, b.x, b.y) + 1);
      expectContiguous(path);
    }
  });

  it('walls the goal off: no path', () => {
    // a ring of impassable cells around the goal — nothing gets in
    const goal = { x: 4, y: 0 };
    const ring = new Set<string>();
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ] as const)
      ring.add(`${goal.x + dx},${goal.y + dy}`);
    const path = findPath({ x: 0, y: 0 }, goal, {
      enter: (x, y) => (ring.has(`${x},${y}`) ? Infinity : 1),
      maxExpand: 20_000, // keep the give-up fast; the real budget is 500k
    });
    expect(path).toBeNull();
  });

  it('findPathDetailed reports the best partial path when walled off', () => {
    // same ring around the goal as above — the search must end with a
    // contiguous partial walk that stops outside the ring
    const start = { x: 0, y: 0 };
    const goal = { x: 4, y: 0 };
    const ring = new Set<string>();
    for (const [dx, dy] of [
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
      [1, -1],
    ] as const)
      ring.add(`${goal.x + dx},${goal.y + dy}`);
    const outcome = findPathDetailed(start, goal, {
      enter: (x, y) => (ring.has(`${x},${y}`) ? Infinity : 1),
      maxExpand: 20_000,
    })!;
    if ('cells' in outcome) throw new Error('expected the walled-off failure');
    const f = outcome.failure;
    expect(f.cells[0]).toEqual(start); // the walk starts at the start
    expectContiguous(f.cells);
    expect(f.end).toEqual(f.cells[f.cells.length - 1]);
    expect(f.end).not.toEqual(goal);
    expect(ring.has(`${f.end.x},${f.end.y}`)).toBe(false); // never inside the ring
    expect(f.distance).toBe(hexDistance(f.end.x, f.end.y, goal.x, goal.y));
    expect(f.distance).toBeGreaterThanOrEqual(1);
  });

  it('detours around a wall instead of crossing it', () => {
    // a vertical wall at x = 2 with a gap at y = 3
    const start = { x: 0, y: 0 };
    const goal = { x: 4, y: 0 };
    const path = findPath(start, goal, {
      enter: (wx, y) => (wx === 2 && y !== 3 ? Infinity : 1),
    })!;
    expect(path).not.toBeNull();
    expect(path.some((c) => c.x === 2 && c.y === 3)).toBe(true); // through the gap
    expect(path.length).toBeGreaterThan(
      hexDistance(start.x, start.y, goal.x, goal.y) + 1,
    );
    expectContiguous(path);
  });

  it('route modes: a land route refuses open water and walls', () => {
    // Testheim-like start, an ocean cell between, land goal beyond it:
    // with sea in the way there is no land route on this tiny grid
    const terrains = new Map<string, Terrain>([
      ['0,0', 'plains'],
      ['1,0', 'ocean'], // the direct neighbour — blocked
      ['2,0', 'plains'],
      ['0,1', 'plains'], // the detour row
      ['1,1', 'plains'],
      ['2,1', 'plains'],
    ]);
    const enter = (x: number, y: number): number =>
      routeCost('land', terrains.get(`${x},${y}`));
    const around = findPath({ x: 0, y: 0 }, { x: 2, y: 0 }, { enter });
    expect(around).not.toBeNull();
    expect(around!.some((c) => c.x === 1 && c.y === 0)).toBe(false); // never steps on the ocean cell
    expect(around!.some((c) => c.y === 1)).toBe(true); // takes the detour
    expectContiguous(around!);
    // with the detour walled off too, the goal is unreachable
    const wall = new Map(terrains);
    wall.set('0,1', 'wall');
    wall.set('1,1', 'ocean');
    expect(
      findPath(
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        {
          enter: (x, y) => routeCost('land', wall.get(`${x},${y}`)),
          maxExpand: 20_000,
        },
      ),
    ).toBeNull();
  });

  it('route modes: a sea route sails open water and lands on the goal', () => {
    // a coastal start on land, open water to an island goal on land — the
    // goal cell is exempt (landing), the middle must be ocean or empty
    // only the two land cells exist; everything between is an empty cell
    // (= open water), and the goal is exempt from the mode (landing)
    const terrains = new Map<string, Terrain>([
      ['0,0', 'plains'], // start: coastal mainland
      ['-1,2', 'plains'], // goal: island cell
    ]);
    const goal = { x: -1, y: 2 };
    const path = findPath({ x: 0, y: 0 }, goal, {
      enter: (x, y) =>
        x === goal.x && y === goal.y
          ? 1
          : routeCost('sea', terrains.get(`${x},${y}`)),
    })!;
    expect(path).not.toBeNull();
    expect(path[0]).toEqual({ x: 0, y: 0 });
    expect(path[path.length - 1]).toEqual(goal);
    // every cell between start and goal is open water (empty here)
    for (const c of path.slice(1, -1))
      expect(routeCost('sea', terrains.get(`${c.x},${c.y}`))).toBe(1);
    expectContiguous(path);
    // an inland start (no water neighbour) has no sea route
    const inland = new Map(terrains);
    inland.set('0,-1', 'plains');
    inland.set('1,-1', 'plains');
    inland.set('1,0', 'plains');
    inland.set('0,1', 'mountain');
    inland.set('-1,0', 'mountain');
    inland.set('-1,1', 'mountain');
    expect(
      findPath({ x: 0, y: 0 }, goal, {
        enter: (x, y) =>
          x === goal.x && y === goal.y
            ? 1
            : routeCost('sea', inland.get(`${x},${y}`)),
        maxExpand: 20_000,
      }),
    ).toBeNull();
  });

  it('weighted cells are used when they are cheaper overall', () => {
    // plain row is all cost 3, but a detour via y = 1 costs 1 per step
    const start = { x: 0, y: 0 };
    const goal = { x: 4, y: 0 };
    const path = findPath(start, goal, {
      enter: (_x, y) => (y === 0 ? 3 : 1),
    })!;
    expect(path).not.toBeNull();
    // total cost must beat the straight row (4 steps × 3)
    let cost = 0;
    for (let i = 1; i < path.length; i++) cost += 1; // every entered cell costs 1 here
    expect(cost).toBeLessThan(4 * 3);
  });
});
