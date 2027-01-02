/**
 * The notes file (DESIGN.md §17): typed island names and territories, to carry
 * them to another browser or to an ally. Pure.
 *
 * Every faction counts coordinates from its own origin, so the file also lists
 * region ids: one region both reports know gives the shift.
 */
import type { Region } from '../model.ts';
import {
  cellId,
  type IslandMap,
  type IslandRenames,
  islandKey,
  isPin,
  parseIslandKey,
  type Rename,
  renameName,
  resolveIslands,
} from '../render/islands.ts';
import {
  cleanPartners,
  packTerritories,
  parseTerritories,
  type TerritoryMark,
  type TerritoryState,
} from '../render/territory.ts';

/** Enough to share one region with any neighbour, small enough to send. */
const MAX_ANCHORS = 20_000;

export interface NotedName {
  plane: number;
  x: number;
  y: number;
  name: string;
  /** this very hex was given to the island by hand */
  pin?: boolean;
}

export interface Notes {
  format: 'portolan-notizen';
  /** 2: `territories.painted` and `anchors` are written as runs */
  version: 1 | 2;
  game: string;
  /** `[region id, x, y, plane]` of the writer's report */
  anchors: [string, number, number, number][];
  names?: NotedName[];
  territories?: TerritoryState;
}

/** The island maps of the planes, resolved when first asked for. */
function planes(
  regions: readonly Region[],
  renames: IslandRenames,
): (plane: number) => IslandMap {
  const cache = new Map<number, IslandMap>();
  return (plane) => {
    let made = cache.get(plane);
    if (!made) {
      const own = regions.filter((r) => r.plane === plane);
      made = resolveIslands(own, renames);
      cache.set(plane, made);
    }
    return made;
  };
}

export function buildNotes(
  game: string,
  regions: readonly Region[],
  renames: IslandRenames,
  territories: TerritoryState,
  want: { names: boolean; territories: boolean },
): Notes {
  const notes: Notes = {
    format: 'portolan-notizen',
    version: 1,
    game,
    anchors: [],
  };
  const islandsOf = planes(regions, renames);
  // only the land of the islands the file speaks of: it must not give away
  // what else the writer has explored
  const land = new Set<Region>();
  const tell = (cells: readonly Region[]): void => {
    for (const r of cells) if (r.id !== undefined) land.add(r);
  };
  const names: NotedName[] = [];
  if (want.names)
    for (const plane of new Set(regions.map((r) => r.plane))) {
      const { labels, landmasses } = islandsOf(plane);
      for (const label of labels) {
        const { cells } = landmasses[label.landmass]!;
        tell(cells);
        const { x, y } = cells[0]!;
        names.push({ plane, x, y, name: label.name });
      }
    }
  if (want.territories) {
    notes.territories = territories;
    for (const { plane, x, y } of [
      ...territories.islands,
      ...territories.painted,
    ]) {
      const { landmassOf, landmasses } = islandsOf(plane);
      const id = landmassOf.get(cellId(x, y));
      if (id !== undefined) tell(landmasses[id]!.cells);
    }
  }
  const stride = Math.ceil(land.size / MAX_ANCHORS) || 1;
  notes.anchors = [...land]
    .filter((_, i) => i % stride === 0)
    .map((r) => [String(r.id), r.x, r.y, r.plane]);
  if (!want.names) return notes;

  // hexes set by hand, and names typed for land this report does not show
  for (const [key, name] of renames) {
    const at = parseIslandKey(key);
    if (!at) continue;
    if (isPin(name)) names.push({ ...at, name: renameName(name), pin: true });
    else if (!islandsOf(at.plane).landmassOf.has(cellId(at.x, at.y)))
      names.push({ ...at, name: renameName(name) });
  }
  notes.names = names;
  return notes;
}

/** Anchors as written: per row `[start x, id, id, …]` going east. */
interface AnchorRows {
  plane: number;
  rows: Record<string, (number | string)[][]>;
}

function packAnchors(anchors: Notes['anchors']): AnchorRows[] {
  const planes = new Map<number, AnchorRows>();
  const sorted = [...anchors].sort(
    (a, b) => a[3] - b[3] || a[2] - b[2] || a[1] - b[1],
  );
  for (const [id, x, y, plane] of sorted) {
    let entry = planes.get(plane);
    if (!entry) {
      entry = { plane, rows: {} };
      planes.set(plane, entry);
    }
    let runs = entry.rows[y];
    if (!runs) entry.rows[y] = runs = [];
    // bare numbers save the quotes
    const value = String(Number(id)) === id ? Number(id) : id;
    const run = runs.at(-1);
    if (run && (run[0] as number) + run.length - 1 === x) run.push(value);
    else runs.push([x, value]);
  }
  return [...planes.values()];
}

/** Runs back to one tuple per region; tuples (the old form) pass. */
function unpackAnchors(entries: readonly unknown[]): unknown[] {
  return entries.flatMap((entry) => {
    const { plane, rows } = (entry ?? {}) as Partial<AnchorRows>;
    if (!rows || typeof rows !== 'object') return [entry];
    return Object.entries(rows).flatMap(([row, runs]) =>
      (Array.isArray(runs) ? runs : []).flatMap((run) => {
        if (!Array.isArray(run) || typeof run[0] !== 'number') return [];
        const start = run[0];
        return run
          .slice(1)
          .map((id, i) => [String(id), start + i, Number(row), plane]);
      }),
    );
  });
}

/** The file's text. Only painted hexes need the newer version. */
export function serializeNotes(notes: Notes): string {
  const { territories } = notes;
  return JSON.stringify(
    territories?.painted.length
      ? {
          ...notes,
          version: 2,
          anchors: packAnchors(notes.anchors),
          territories: packTerritories(territories),
        }
      : notes,
  );
}

/** Read a file; `undefined` if it is not a notes file. */
export function parseNotes(text: string): Notes | undefined {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  const version = raw?.['version'];
  if (
    raw?.['format'] !== 'portolan-notizen' ||
    (version !== 1 && version !== 2)
  )
    return undefined;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const notes: Notes = {
    format: 'portolan-notizen',
    version,
    game: typeof raw['game'] === 'string' ? raw['game'] : '',
    anchors: unpackAnchors(list(raw['anchors'])).filter(
      (a): a is Notes['anchors'][number] =>
        Array.isArray(a) &&
        typeof a[0] === 'string' &&
        a.slice(1, 4).every(Number.isInteger),
    ),
  };
  if (raw['names'] !== undefined)
    notes.names = list(raw['names']).filter((n): n is NotedName => {
      const e = n as Partial<NotedName> | null;
      return (
        !!e &&
        Number.isInteger(e.plane) &&
        Number.isInteger(e.x) &&
        Number.isInteger(e.y) &&
        typeof e.name === 'string' &&
        e.name.trim() !== ''
      );
    });
  if (raw['territories'] !== undefined)
    notes.territories = parseTerritories(raw['territories']);
  return notes;
}

/**
 * The notes in the reader's coordinates, `undefined` if no region is known to
 * both. Entries on a plane without a common region are left out. A file
 * without any ids is taken as it is, but only by a report without ids.
 */
export function alignNotes(
  notes: Notes,
  regions: readonly Region[],
): Notes | undefined {
  if (notes.anchors.length === 0)
    return regions.some((r) => r.id !== undefined) ? undefined : notes;
  const byId = new Map<string, Region>();
  for (const r of regions) if (r.id !== undefined) byId.set(String(r.id), r);

  const votes = new Map<number, Map<string, number>>();
  for (const [id, x, y, plane] of notes.anchors) {
    const mine = byId.get(id);
    if (!mine) continue;
    const shift = `${mine.plane},${mine.x - x},${mine.y - y}`;
    const tally = votes.get(plane) ?? new Map<string, number>();
    tally.set(shift, (tally.get(shift) ?? 0) + 1);
    votes.set(plane, tally);
  }
  if (votes.size === 0) return undefined;
  const shifts = new Map(
    [...votes].map(([plane, tally]) => {
      const [best] = [...tally].sort((a, b) => b[1] - a[1])[0]!;
      return [plane, best.split(',').map(Number) as [number, number, number]];
    }),
  );
  const move = <T extends { plane: number; x: number; y: number }>(
    entries: readonly T[],
  ): T[] =>
    entries.flatMap((e) => {
      const shift = shifts.get(e.plane);
      return shift
        ? [{ ...e, plane: shift[0], x: e.x + shift[1], y: e.y + shift[2] }]
        : [];
    });

  const moved: Notes = { ...notes, anchors: [] };
  if (notes.names) moved.names = move(notes.names);
  if (notes.territories)
    moved.territories = {
      ...notes.territories,
      islands: move(notes.territories.islands),
      painted: move(notes.territories.painted),
    };
  return moved;
}

export interface MergedNames {
  names: Map<string, Rename>;
  /** islands that had no name yet */
  added: number;
  /** islands named differently here, whether or not they were overwritten */
  changed: number;
}

export function mergeNames(
  regions: readonly Region[],
  renames: IslandRenames,
  imported: readonly NotedName[],
  onlyUnnamed: boolean,
): MergedNames {
  const names = new Map(renames);
  let added = 0;
  let changed = 0;
  // hexes set by hand first: they shape the islands the names go on
  const newParts = new Set<string>();
  const changedParts = new Set<string>();
  for (const { plane, x, y, name, pin } of imported) {
    if (!pin) continue;
    const key = `${x},${y},${plane}`;
    const old = names.get(key);
    const mine = old !== undefined && isPin(old);
    if (mine && renameName(old) === name) continue;
    (mine ? changedParts : newParts).add(`${plane}|${name}`);
    if (mine && onlyUnnamed) continue;
    names.set(key, { name, was: [], pin: true });
  }
  added += newParts.size;
  changed += changedParts.size;
  const islandsOf = planes(regions, names);
  for (const { plane, x, y, name, pin } of imported) {
    if (pin) continue;
    const islands = islandsOf(plane);
    const id = islands.landmassOf.get(cellId(x, y));
    if (id === undefined) {
      // land not seen yet: the name waits for it
      const key = `${x},${y},${plane}`;
      const old = names.get(key);
      if (old !== undefined && renameName(old) === name) continue;
      if (old !== undefined) {
        changed++;
        if (onlyUnnamed) continue;
      } else added++;
      names.set(key, name);
      continue;
    }
    const landmass = islands.landmasses[id]!;
    if (landmass.name === name) continue;
    if (landmass.name) {
      changed++;
      if (onlyUnnamed) continue;
    } else added++;
    // one name per island: older anchors on it would win over the new one
    for (const [key, rename] of names) {
      const at = parseIslandKey(key);
      if (
        !isPin(rename) &&
        at?.plane === plane &&
        islands.landmassOf.get(cellId(at.x, at.y)) === id
      )
        names.delete(key);
    }
    names.set(islandKey(landmass.cells), {
      name,
      was: [landmass.reported ?? ''],
    });
  }
  return { names, added, changed };
}

/** Groups of the same name become one; where both assign, the import wins. */
export function mergeTerritories(
  mine: TerritoryState,
  theirs: TerritoryState,
  regions: readonly Region[],
): TerritoryState {
  const groups = [...mine.groups];
  const ids = new Map<string, string>([['', '']]);
  for (const group of theirs.groups) {
    let own = groups.find((g) => g.name.trim() === group.name.trim());
    if (!own) {
      let id = group.id;
      while (groups.some((g) => g.id === id)) id += 'x';
      own = { ...group, id };
      groups.push(own);
    }
    ids.set(group.id, own.id);
  }
  // the partners of the groups taken over still carry the file's ids
  for (const [i, group] of groups.entries())
    if (i >= mine.groups.length && group.partners)
      groups[i] = {
        ...group,
        partners: group.partners.map((p) => ids.get(p) ?? ''),
      };
  const islandsOf = planes(regions, new Map());
  const place = (m: TerritoryMark): string => {
    const id = islandsOf(m.plane).landmassOf.get(cellId(m.x, m.y));
    return id === undefined ? `${m.plane},${m.x},${m.y}` : `${m.plane}#${id}`;
  };
  const merge = (
    own: TerritoryMark[],
    other: TerritoryMark[],
    key: (m: TerritoryMark) => string,
  ): TerritoryMark[] => {
    const taken = new Set(other.map(key));
    return [
      ...own.filter((m) => !taken.has(key(m))),
      ...other.map((m) => ({ ...m, group: ids.get(m.group) ?? '' })),
    ];
  };
  return {
    groups: cleanPartners(groups),
    islands: merge(mine.islands, theirs.islands, place),
    painted: merge(
      mine.painted,
      theirs.painted,
      (m) => `${m.plane},${m.x},${m.y}`,
    ),
    ring: mine.groups.length ? mine.ring : theirs.ring,
    mode: mine.mode,
  };
}
