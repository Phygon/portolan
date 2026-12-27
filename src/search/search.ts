/**
 * Name search for the sidebar: the named regions of a report and the named
 * islands of the plane on screen. Pure data — `src/ui/calculator.ts` builds the
 * index once per map and plane switch, then runs the query on every keystroke.
 */
import type { Region } from '../model.ts';
import type { IslandLabel } from '../render/islands.ts';

/** One searchable target: a region hex, or an island's bounding box in world px. */
export type Place =
  | { kind: 'region'; name: string; region: Region }
  | {
      kind: 'island';
      name: string;
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      cells: number;
    };

interface Entry {
  place: Place;
  /** lower-cased, umlauts expanded (ü→ue, ß→ss): "muehl" finds "Mühl" */
  folded: string;
  /** lower-cased, umlauts reduced to the base letter (ü→u): "muhl" finds "Mühl" */
  plain: string;
}

export interface SearchIndex {
  entries: Entry[];
}

export const emptySearchIndex = (): SearchIndex => ({ entries: [] });

const UMLAUTS: readonly [letter: string, expanded: string, base: string][] = [
  ['ä', 'ae', 'a'],
  ['ö', 'oe', 'o'],
  ['ü', 'ue', 'u'],
];

function fold(text: string, expand: boolean): string {
  let s = text.toLowerCase().replaceAll('ß', 'ss');
  for (const [letter, expanded, base] of UMLAUTS)
    s = s.replaceAll(letter, expand ? expanded : base);
  return s;
}

/**
 * The index over everything that carries a name: every named region of every
 * plane (a hit on another plane switches to it before the jump) and the named
 * landmasses of the current plane. Unnamed regions and islands are not
 * searchable — they have no name to type.
 */
export function buildSearchIndex(
  regions: readonly Region[],
  labels: readonly IslandLabel[],
): SearchIndex {
  const entries: Entry[] = [];
  for (const r of regions) {
    const name = r.name?.trim();
    if (!name) continue;
    entries.push({
      place: { kind: 'region', name, region: r },
      folded: fold(name, true),
      plain: fold(name, false),
    });
  }
  for (const label of labels) {
    const name = label.name.trim();
    if (!name) continue;
    entries.push({
      place: {
        kind: 'island',
        name,
        minX: label.x - label.width / 2,
        minY: label.y - label.height / 2,
        maxX: label.x + label.width / 2,
        maxY: label.y + label.height / 2,
        cells: label.cells,
      },
      folded: fold(name, true),
      plain: fold(name, false),
    });
  }
  return { entries };
}

/** One result: a place, plus the edit distance when it was found by approximation. */
export interface SearchHit {
  place: Place;
  /** Damerau (OSA) distance — only set for fuzzy, typo-tolerant hits */
  distance?: number;
}

export interface SearchOutcome {
  /** the best `limit` hits: exact ones first, then fuzzy ones by distance */
  hits: SearchHit[];
  /** how many hits there are in total, for the "… und N weitere" line */
  total: number;
}

function hitKey(place: Place): string {
  return place.kind === 'region'
    ? `r:${place.name}:${place.region.x},${place.region.y},${place.region.plane}`
    : `i:${place.name}`;
}

function byName(a: Place, b: Place): number {
  return (
    a.name.length - b.name.length ||
    (a.kind === b.kind ? 0 : a.kind === 'island' ? -1 : 1) ||
    a.name.localeCompare(b.name, 'de')
  );
}

/**
 * Damerau (optimal string alignment) distance — a transposition counts as one
 * edit, the most common typing error. Bounded: anything past `max` comes back
 * as `max + 1`, and a row whose smallest cell already exceeds `max` aborts.
 * The transposition term reads d[i-2][j-2], so three rows roll through.
 */
function damerau(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1; // length prefilter
  const lb = b.length;
  let pp = new Int32Array(lb + 1); // d[i-2], first read at i = 2
  let prev = new Int32Array(lb + 1); // d[i-1]
  let cur = new Int32Array(lb + 1); // d[i]
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, pp[j - 2]! + 1); // transposition
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1; // no later cell can come back under the budget
    const swap = pp;
    pp = prev;
    prev = cur;
    cur = swap;
  }
  return prev[lb]!;
}

/** Typo budget by name length: 1 typo up to 5 characters, 2 up to 10, 3 beyond. */
function typoBudget(nameLength: number): number {
  return nameLength <= 5 ? 1 : nameLength <= 10 ? 2 : 3;
}

/**
 * Case- and umlaut-insensitive substring search with a Damerau fallback. Exact
 * hits rank prefix-first, then shorter names, islands before regions, then
 * alphabetical — so "ritus" answers with the region Ritus, not a village that
 * merely contains the string. Fuzzy matching runs only when the substring pass
 * found fewer than 3 hits (typos must never bury real names), measures against
 * both folded forms and takes the better, and reports its distance.
 */
export function searchPlaces(
  index: SearchIndex,
  query: string,
  limit = 30,
): SearchOutcome {
  const q = query.trim();
  if (!q || index.entries.length === 0) return { hits: [], total: 0 };
  const qf = fold(q, true);
  const qp = fold(q, false);

  const exact: { place: Place; prefix: boolean }[] = [];
  const seen = new Set<string>();
  for (const e of index.entries) {
    if (e.folded.includes(qf) || e.plain.includes(qp)) {
      exact.push({
        place: e.place,
        prefix: e.folded.startsWith(qf) || e.plain.startsWith(qp),
      });
      seen.add(hitKey(e.place));
    }
  }
  exact.sort(
    (a, b) => Number(b.prefix) - Number(a.prefix) || byName(a.place, b.place),
  );

  const fuzzy: { place: Place; distance: number }[] = [];
  if (exact.length < 3) {
    for (const e of index.entries) {
      const budget = typoBudget(e.place.name.length);
      const distance = Math.min(
        damerau(qf, e.folded, budget),
        damerau(qp, e.plain, budget),
      );
      if (distance > budget) continue;
      const key = hitKey(e.place);
      if (seen.has(key)) continue;
      seen.add(key);
      fuzzy.push({ place: e.place, distance });
    }
    fuzzy.sort((a, b) => a.distance - b.distance || byName(a.place, b.place));
  }

  const hits: SearchHit[] = [
    ...exact.map((h) => ({ place: h.place })),
    ...fuzzy.map((h) => ({ place: h.place, distance: h.distance })),
  ];
  return { hits: hits.slice(0, limit), total: hits.length };
}
