/**
 * Pure region selection (DESIGN.md §14): a set of `x,y,plane` keys over the
 * plane that is on screen, manipulated by the selection tool's operations.
 * No canvas, no DOM — `map-view.ts` paints what this module decides and
 * `src/ui/react/SelectionPanel.tsx` wires the panel;
 * `test/selection.test.ts` checks the rules.
 *
 * A selection is ephemeral by design: it lives only in memory, is never
 * persisted, and is cleared on a plane change. The loaded report is never
 * touched — the selection only ever feeds the PNG scope and the legend.
 */
import type { Region } from '../model.ts';
import { type Bounds, boundsOf, NEIGHBOURS } from './hex.ts';
import { resolveIslands } from './islands.ts';

/** `x,y,plane` of one selected hex — the same key shape zones and pins use. */
export function selectionKey(x: number, y: number, plane: number): string {
  return `${x},${y},${plane}`;
}

export function parseSelectionKey(
  key: string,
): { x: number; y: number; plane: number } | undefined {
  const parts = key.split(',');
  if (parts.length !== 3) return undefined;
  const x = Number(parts[0]);
  const y = Number(parts[1]);
  const plane = Number(parts[2]);
  return Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(plane)
    ? { x, y, plane }
    : undefined;
}

/** Toggle one hex; returns a new set, the input is never mutated. */
export function toggleCell(
  selection: ReadonlySet<string>,
  x: number,
  y: number,
  plane: number,
): Set<string> {
  const next = new Set(selection);
  const key = selectionKey(x, y, plane);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}

/** Paint one hex in the drag's direction (add or remove); new set. */
export function paintCell(
  selection: ReadonlySet<string>,
  x: number,
  y: number,
  plane: number,
  add: boolean,
): Set<string> {
  const next = new Set(selection);
  const key = selectionKey(x, y, plane);
  if (add) next.add(key);
  else next.delete(key);
  return next;
}

/** Every region of the given (current-plane) list. */
export function selectAll(regions: readonly Region[]): Set<string> {
  const next = new Set<string>();
  for (const r of regions) next.add(selectionKey(r.x, r.y, r.plane));
  return next;
}

/**
 * Every land hex — the same land definition the island flood uses
 * (`resolveIslands`: not Ozean, Mahlstrom or Feuerwand), so "Alle Inseln"
 * selects exactly what the map calls land.
 */
export function selectAllIslands(regions: Region[]): Set<string> {
  const next = new Set<string>();
  for (const landmass of resolveIslands(regions).landmasses)
    for (const cell of landmass.cells)
      next.add(selectionKey(cell.x, cell.y, cell.plane));
  return next;
}

/**
 * Grow each selected land hex to its whole landmass. Sea, firewall and
 * missing cells stay as they are — only land expands.
 */
export function expandIslands(
  selection: ReadonlySet<string>,
  regions: Region[],
): Set<string> {
  const next = new Set(selection);
  const islands = resolveIslands(regions);
  for (const key of selection) {
    const cell = parseSelectionKey(key);
    if (!cell) continue;
    const landmass = islands.islandAt(cell.x, cell.y);
    if (!landmass) continue;
    for (const c of landmass.cells) next.add(selectionKey(c.x, c.y, c.plane));
  }
  return next;
}

/** Every region of the list that is not selected (and only those). */
export function invertSelection(
  selection: ReadonlySet<string>,
  regions: readonly Region[],
): Set<string> {
  const next = new Set<string>();
  for (const r of regions)
    if (!selection.has(selectionKey(r.x, r.y, r.plane)))
      next.add(selectionKey(r.x, r.y, r.plane));
  return next;
}

/** One ring out: every existing neighbour of a selected hex joins. */
export function extendSelection(
  selection: ReadonlySet<string>,
  regions: readonly Region[],
): Set<string> {
  const present = new Set<string>();
  for (const r of regions) present.add(selectionKey(r.x, r.y, r.plane));
  const next = new Set(selection);
  for (const key of selection) {
    const cell = parseSelectionKey(key);
    if (!cell) continue;
    for (const [dx, dy] of NEIGHBOURS) {
      const neighbour = selectionKey(cell.x + dx, cell.y + dy, cell.plane);
      if (present.has(neighbour)) next.add(neighbour);
    }
  }
  return next;
}

/** The selected hexes of one plane, in key order, for drawing and bounds. */
export function selectionCells(
  selection: ReadonlySet<string>,
  plane: number,
): { x: number; y: number }[] {
  const cells: { x: number; y: number }[] = [];
  for (const key of selection) {
    const cell = parseSelectionKey(key);
    if (cell && cell.plane === plane) cells.push({ x: cell.x, y: cell.y });
  }
  return cells;
}

/** The pixel bounds of the selection on one plane, or undefined when empty. */
export function selectionBounds(
  selection: ReadonlySet<string>,
  plane: number,
): Bounds | undefined {
  const cells = selectionCells(selection, plane);
  return cells.length > 0 ? boundsOf(cells) : undefined;
}
