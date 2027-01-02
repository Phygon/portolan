/**
 * Territories (DESIGN.md §16): the user assigns whole islands to named groups,
 * and each group colours its islands and the sea around them. Pure.
 */
import type { Region, Terrain } from '../model.ts';
import { cellCenter, NEIGHBOURS, type Point } from './hex.ts';
import { cellId, type IslandMap } from './islands.ts';
import { isZoneColorId, ZONE_COLORS, type ZoneColorId } from './zones.ts';

/** Dahinein reicht kein Gebiet. */
export const IMPASSABLE: ReadonlySet<Terrain> = new Set<Terrain>([
  'firewall',
  'fogDense',
  'wall',
]);

export const MAX_RING = 5;
export const DEFAULT_RING = 2;
export type TerritoryMode = 'rim' | 'fill';

export interface TerritoryGroup {
  id: string;
  name: string;
  color: ZoneColorId;
  /**
   * Gemeinsam verwaltet: die 2–3 beteiligten Gebiete. Gezeigt werden ihre
   * Farben gestreift; `color` gilt erst wieder, wenn weniger als zwei bleiben.
   */
  partners?: string[];
}

export const MAX_PARTNERS = 3;

/** Partners must be other, plain groups; fewer than two make a plain group. */
export function cleanPartners(
  groups: readonly TerritoryGroup[],
): TerritoryGroup[] {
  const plain = new Set(groups.filter((g) => !g.partners).map((g) => g.id));
  return groups.map(({ partners, ...group }) => {
    const valid = [...new Set(partners)]
      .filter((id) => plain.has(id))
      .slice(0, MAX_PARTNERS);
    return valid.length < 2 ? group : { ...group, partners: valid };
  });
}

/** The colours a group shows: its own, or its partners'. */
export function groupColors(
  group: TerritoryGroup,
  groups: readonly TerritoryGroup[],
): ZoneColorId[] {
  const colors = (group.partners ?? []).flatMap(
    (id) => groups.find((g) => g.id === id)?.color ?? [],
  );
  return colors.length ? colors : [group.color];
}

/** A group held by several others, named after them. */
export function addJointGroup(
  state: TerritoryState,
  id: string,
  partners: string[],
): TerritoryState {
  const next = addGroup(state, id);
  const name = partners
    .map((p) => state.groups.find((g) => g.id === p)?.name ?? '')
    .join(' + ')
    .slice(0, 60);
  return {
    ...next,
    groups: cleanPartners(
      next.groups.map((g) => (g.id === id ? { ...g, name, partners } : g)),
    ),
  };
}

/** A hex of one plane and the group it belongs to. */
export interface TerritoryMark {
  plane: number;
  x: number;
  y: number;
  group: string;
}

export interface TerritoryState {
  groups: TerritoryGroup[];
  /** one anchor hex per assigned island, so newly explored land stays in */
  islands: TerritoryMark[];
  /** hexes set by hand, sea or land; an empty group takes the hex out */
  painted: TerritoryMark[];
  /** how many hexes of sea around an island belong to it */
  ring: number;
  mode: TerritoryMode;
}

export const emptyTerritories = (): TerritoryState => ({
  groups: [],
  islands: [],
  painted: [],
  ring: DEFAULT_RING,
  mode: 'rim',
});

/** A new group in the first colour no other group has. */
export function addGroup(state: TerritoryState, id: string): TerritoryState {
  const used = new Set(state.groups.map((g) => g.color));
  // blue first: it reads well on land and sea, and red is the second voice
  const order: ZoneColorId[] = [
    'navy',
    'red',
    'green',
    'violet',
    'amber',
    'orange',
    'magenta',
    'darkgreen',
    'brown',
    'olive',
    'blue',
    'anthracite',
  ];
  const color =
    order.find((c) => !used.has(c)) ??
    ZONE_COLORS[state.groups.length % ZONE_COLORS.length]!.id;
  const name = `Gebiet ${state.groups.length + 1}`;
  return { ...state, groups: [...state.groups, { id, name, color }] };
}

/** Put a group at another place in the list and legend. */
export function moveGroup(
  state: TerritoryState,
  id: string,
  to: number,
): TerritoryState {
  const from = state.groups.findIndex((g) => g.id === id);
  const at = Math.max(0, Math.min(state.groups.length - 1, to));
  if (from < 0 || from === at) return state;
  const groups = [...state.groups];
  groups.splice(at, 0, ...groups.splice(from, 1));
  return { ...state, groups };
}

export function removeGroup(state: TerritoryState, id: string): TerritoryState {
  return {
    ...state,
    groups: cleanPartners(state.groups.filter((g) => g.id !== id)),
    islands: state.islands.filter((m) => m.group !== id),
    painted: state.painted.filter((m) => m.group !== id),
  };
}

/** Which group each landmass of the plane is assigned to. */
function landmassGroups(
  state: TerritoryState,
  islands: IslandMap,
  plane: number,
): Map<number, string> {
  const assigned = new Map<number, string>();
  for (const mark of state.islands) {
    if (mark.plane !== plane) continue;
    const id = islands.landmassOf.get(cellId(mark.x, mark.y));
    if (id !== undefined) assigned.set(id, mark.group);
  }
  return assigned;
}

/** Assign the island under a hex to `group`; its own group takes it off again. */
export function toggleIsland(
  state: TerritoryState,
  islands: IslandMap,
  plane: number,
  x: number,
  y: number,
  group: string,
): TerritoryState {
  const landmass = islands.landmassOf.get(cellId(x, y));
  if (landmass === undefined) return state;
  const had = landmassGroups(state, islands, plane).get(landmass);
  const others = state.islands.filter(
    (m) =>
      m.plane !== plane ||
      islands.landmassOf.get(cellId(m.x, m.y)) !== landmass,
  );
  // assigning also closes the holes cut into the sea around the island
  const reach = new Set<number>();
  if (had !== group) {
    let front = islands.landmasses[landmass]!.cells.map(
      (r) => [r.x, r.y] as [number, number],
    );
    for (let step = 0; step < state.ring; step++) {
      const next: [number, number][] = [];
      for (const [cx, cy] of front)
        for (const [dx, dy] of NEIGHBOURS) {
          const id = cellId(cx + dx, cy + dy);
          if (reach.has(id) || islands.landmassOf.has(id)) continue;
          reach.add(id);
          next.push([cx + dx, cy + dy]);
        }
      front = next;
    }
  }
  return {
    ...state,
    islands: had === group ? others : [...others, { plane, x, y, group }],
    // a click on the island speaks of all of it: parts set by hand go
    painted: state.painted.filter(
      (m) =>
        m.plane !== plane ||
        (islands.landmassOf.get(cellId(m.x, m.y)) !== landmass &&
          !(m.group === '' && reach.has(cellId(m.x, m.y)))),
    ),
  };
}

/** Give hexes back to their island (land) or the nearest one (sea). */
export function unpaint(
  state: TerritoryState,
  plane: number,
  cells: readonly { x: number; y: number }[],
): TerritoryState {
  const gone = new Set(cells.map((c) => cellId(c.x, c.y)));
  return {
    ...state,
    painted: state.painted.filter(
      (m) => m.plane !== plane || !gone.has(cellId(m.x, m.y)),
    ),
  };
}

/** Set one hex by hand (`''` takes it out of every group). */
export function paintHex(
  state: TerritoryState,
  plane: number,
  x: number,
  y: number,
  group: string,
): TerritoryState {
  const others = state.painted.filter(
    (m) => m.plane !== plane || m.x !== x || m.y !== y,
  );
  return { ...state, painted: [...others, { plane, x, y, group }] };
}

/** The regions whose hex centre lies inside the outline (world px, closed). */
export function regionsInside(
  regions: readonly Region[],
  outline: readonly Point[],
): Region[] {
  const [minX, maxX, minY, maxY] = outline.reduce(
    ([a, b, c, d], p) => [
      Math.min(a, p.px),
      Math.max(b, p.px),
      Math.min(c, p.py),
      Math.max(d, p.py),
    ],
    [Infinity, -Infinity, Infinity, -Infinity] as const,
  );
  return regions.filter((r) => {
    const { px, py } = cellCenter(r.x, r.y);
    if (px < minX || px > maxX || py < minY || py > maxY) return false;
    let inside = false;
    let a = outline[outline.length - 1];
    for (const b of outline) {
      if (
        a &&
        a.py > py !== b.py > py &&
        px < a.px + ((py - a.py) / (b.py - a.py)) * (b.px - a.px)
      )
        inside = !inside;
      a = b;
    }
    return inside;
  });
}

/**
 * Give everything inside a lasso to `group`, or take it out of it. Islands
 * wholly inside are (un)assigned as islands, so newly explored land follows;
 * sea and cut islands are set hex by hex.
 */
export function lassoTerritory(
  state: TerritoryState,
  regions: readonly Region[],
  islands: IslandMap,
  plane: number,
  inside: readonly Region[],
  group: string,
  remove: boolean,
): TerritoryState {
  const caught = new Set(inside.map((r) => cellId(r.x, r.y)));
  const assigned = landmassGroups(state, islands, plane);
  const whole = new Map(
    islands.landmasses
      .filter(
        (l) =>
          l.cells.every((r) => caught.has(cellId(r.x, r.y))) &&
          (!remove || assigned.get(l.id) === group),
      )
      .map((l) => [l.id, l]),
  );
  const inWhole = (x: number, y: number): boolean => {
    const id = islands.landmassOf.get(cellId(x, y));
    return id !== undefined && whole.has(id);
  };
  const anchors = state.islands.filter(
    (m) => m.plane !== plane || !inWhole(m.x, m.y),
  );
  if (!remove)
    for (const { cells } of whole.values()) {
      const { x, y } = cells[0]!;
      anchors.push({ plane, x, y, group });
    }
  let next: TerritoryState = {
    ...state,
    islands: anchors,
    painted: state.painted.filter(
      (m) => m.plane !== plane || !inWhole(m.x, m.y),
    ),
  };

  // what is left to set by hand
  let cells = inside.filter((r) => !inWhole(r.x, r.y));
  if (remove) {
    const own = new Set(
      territoryCells(next, regions, islands, plane)
        .get(group)
        ?.map(([x, y]) => cellId(x, y)),
    );
    // the whole islands too: their land may have been painted over before
    cells = inside.filter((r) => own.has(cellId(r.x, r.y)));
  }
  const set = new Set(cells.map((r) => cellId(r.x, r.y)));
  next = {
    ...next,
    painted: [
      ...next.painted.filter(
        (m) => m.plane !== plane || !set.has(cellId(m.x, m.y)),
      ),
      ...cells.map(({ x, y }) => ({
        plane,
        x,
        y,
        group: remove ? '' : group,
      })),
    ],
  };
  return next;
}

const indexes = new WeakMap<readonly Region[], Map<number, Region>>();

/** Regions by cell, built once per region list. */
function indexOf(regions: readonly Region[]): Map<number, Region> {
  let index = indexes.get(regions);
  if (!index) {
    index = new Map(regions.map((r) => [cellId(r.x, r.y), r]));
    indexes.set(regions, index);
  }
  return index;
}

/**
 * The hexes of every group on a plane, keyed by group id. Sea goes to the
 * nearest island within `ring` steps, also an unassigned one, which keeps it
 * free; hexes set by hand win.
 */
export function territoryCells(
  state: TerritoryState,
  regions: readonly Region[],
  islands: IslandMap,
  plane: number,
): Map<string, [number, number][]> {
  const byCell = indexOf(regions);
  const assigned = landmassGroups(state, islands, plane);
  const owner = new Map<number, string>();
  // parts of an island set by hand; the sea around follows them
  const byHand = new Map<number, string>();
  for (const mark of state.painted)
    if (mark.plane === plane) byHand.set(cellId(mark.x, mark.y), mark.group);

  const land = (id: number): Region | undefined =>
    islands.landmassOf.has(id) ? byCell.get(id) : undefined;
  const groupOf = (id: number): string =>
    byHand.get(id) ?? assigned.get(islands.landmassOf.get(id)!) ?? '';

  // Only land that can matter floods: the taken one, and whatever lies close
  // enough to compete for its sea. The rest of a big map is left alone.
  const taken = new Set<number>();
  for (const id of assigned.keys())
    for (const r of islands.landmasses[id]!.cells) {
      const cell = cellId(r.x, r.y);
      if (groupOf(cell)) taken.add(cell);
    }
  for (const [id, group] of byHand) if (group && land(id)) taken.add(id);
  const near = new Set(taken);
  let edge = [...taken].map((id) => byCell.get(id)!);
  for (let step = 0; step < 2 * state.ring; step++) {
    const next: Region[] = [];
    for (const r of edge)
      for (const [dx, dy] of NEIGHBOURS) {
        const id = cellId(r.x + dx, r.y + dy);
        const to = byCell.get(id);
        if (!to || near.has(id)) continue;
        near.add(id);
        next.push(to);
      }
    edge = next;
  }

  let front: [Region, string][] = [];
  for (const id of near) {
    const r = land(id);
    if (!r) continue;
    const own = groupOf(id);
    owner.set(id, own);
    front.push([r, own]);
  }
  // in map order, so the outcome does not depend on where the search started
  front.sort(
    ([a], [b]) =>
      islands.landmassOf.get(cellId(a.x, a.y))! -
        islands.landmassOf.get(cellId(b.x, b.y))! ||
      a.y - b.y ||
      a.x - b.x,
  );
  // assigned islands first: they win a hex that is as near to them
  front.sort((a, b) => Number(!a[1]) - Number(!b[1]));
  for (let step = 0; step < state.ring; step++) {
    const next: [Region, string][] = [];
    for (const [r, group] of front)
      for (const [dx, dy] of NEIGHBOURS) {
        const id = cellId(r.x + dx, r.y + dy);
        const to = byCell.get(id);
        if (!to || IMPASSABLE.has(to.terrain) || owner.has(id)) continue;
        owner.set(id, group);
        next.push([to, group]);
      }
    front = next;
  }
  for (const mark of state.painted) {
    const id = cellId(mark.x, mark.y);
    if (mark.plane !== plane || islands.landmassOf.has(id)) continue;
    const r = byCell.get(id);
    if (r && !IMPASSABLE.has(r.terrain)) owner.set(id, mark.group);
  }

  const cells = new Map<string, [number, number][]>(
    state.groups.map((g) => [g.id, []]),
  );
  for (const [id, group] of owner) {
    const r = byCell.get(id)!;
    cells.get(group)?.push([r.x, r.y]);
  }
  for (const [group, list] of cells) if (!list.length) cells.delete(group);
  return cells;
}

/** `painted` as stored: per plane and group, `[start, length, …]` per row. */
export interface PaintedRows {
  plane: number;
  group: string;
  rows: Record<string, number[]>;
}

export type PackedTerritories = Omit<TerritoryState, 'painted'> & {
  painted: PaintedRows[];
};

/** Run-length encode `painted` for storage and the notes file. */
export function packTerritories(state: TerritoryState): PackedTerritories {
  const packed = new Map<string, PaintedRows>();
  const sorted = [...state.painted].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const { plane, x, y, group } of sorted) {
    const key = JSON.stringify([plane, group]);
    let entry = packed.get(key);
    if (!entry) {
      entry = { plane, group, rows: {} };
      packed.set(key, entry);
    }
    let runs = entry.rows[y];
    if (!runs) entry.rows[y] = runs = [];
    const length = runs.at(-1);
    if (length !== undefined && runs.at(-2)! + length === x)
      runs[runs.length - 1] = length + 1;
    else runs.push(x, 1);
  }
  return { ...state, painted: [...packed.values()] };
}

/** More than any map has; a broken file must not fill the memory. */
const MAX_PAINTED = 500_000;

/** Runs back to one mark per hex; single marks (the old form) pass. */
function unpackPainted(
  entries: Record<string, unknown>[],
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const entry of entries) {
    const { plane, group, rows } = entry;
    if (!rows || typeof rows !== 'object') {
      out.push(entry);
      continue;
    }
    for (const [row, runs] of Object.entries(rows)) {
      if (!Array.isArray(runs)) continue;
      for (let i = 0; i + 1 < runs.length; i += 2) {
        const start: unknown = runs[i];
        const length: unknown = runs[i + 1];
        if (typeof start !== 'number' || typeof length !== 'number') continue;
        for (let n = 0; n < length && out.length < MAX_PAINTED; n++)
          out.push({ plane, x: start + n, y: Number(row), group });
      }
    }
  }
  return out;
}

/** Read a stored state, dropping whatever does not fit. */
export function parseTerritories(value: unknown): TerritoryState {
  const state = emptyTerritories();
  if (!value || typeof value !== 'object') return state;
  const raw = value as Record<string, unknown>;
  const list = (v: unknown): Record<string, unknown>[] =>
    Array.isArray(v)
      ? v.filter(
          (e): e is Record<string, unknown> => !!e && typeof e === 'object',
        )
      : [];
  for (const { id, name, color, partners } of list(raw['groups']))
    if (
      typeof id === 'string' &&
      typeof name === 'string' &&
      isZoneColorId(color)
    )
      state.groups.push({
        id,
        name: name.slice(0, 60),
        color,
        ...(Array.isArray(partners)
          ? { partners: partners.filter((p) => typeof p === 'string') }
          : {}),
      });
  state.groups = cleanPartners(state.groups);
  const known = new Set(state.groups.map((g) => g.id));
  const marks = (
    v: Record<string, unknown>[],
    empty: boolean,
  ): TerritoryMark[] =>
    v.flatMap(({ plane, x, y, group }) =>
      Number.isInteger(plane) &&
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      typeof group === 'string' &&
      (known.has(group) || (empty && group === ''))
        ? [{ plane, x, y, group } as TerritoryMark]
        : [],
    );
  state.islands = marks(list(raw['islands']), false);
  state.painted = marks(unpackPainted(list(raw['painted'])), true);
  const ring = raw['ring'];
  if (typeof ring === 'number' && Number.isInteger(ring))
    state.ring = Math.min(MAX_RING, Math.max(0, ring));
  if (raw['mode'] === 'fill') state.mode = 'fill';
  return state;
}
