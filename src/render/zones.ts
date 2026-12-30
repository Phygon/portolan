/**
 * Pure zone math and types for the user-drawn overlays (DESIGN.md §11) — no
 * canvas, no DOM. The lighthouse protection zone (DESIGN.md §10) is built on
 * the same two pieces: a set of hexes and its border edges. `map-view.ts`
 * draws what this module decides; `test/zones.test.ts` checks the geometry.
 */
import { NEIGHBOURS } from './hex.ts';

/** A user zone stops at this hex radius (decision 2026-12-10). */
export const MAX_ZONE_RADIUS = 10;

/**
 * The longest caption a zone keeps (decision 2026-12-14, mirroring the pin
 * cap of 2026-12-11): short enough to stay readable over the wash and cheap
 * to store.
 */
export const MAX_ZONE_LABEL = 60;

/** Clamp a zone caption into the length the map and storage accept. */
export function clampZoneLabel(label: string): string {
  return label.slice(0, MAX_ZONE_LABEL);
}

/** Clamp a drawn or stored radius into [0, MAX_ZONE_RADIUS]. */
export function clampZoneRadius(radius: number): number {
  if (!Number.isFinite(radius)) return 0;
  return Math.min(MAX_ZONE_RADIUS, Math.max(0, Math.floor(radius)));
}

/**
 * The most hexes a free-form zone holds (decision 2026-12-15): a brush
 * stroke stops adding cells past this and `parseZone` trims an overlong
 * stored shape, bounding storage and the per-frame draw the way
 * MAX_ZONE_RADIUS bounds a disk (radius 10 is 331 hexes). The selection
 * conversion (§14) clamps to the same cap.
 */
export const MAX_FREE_CELLS = 777;

/** Trim a free-form cell list to MAX_FREE_CELLS, keeping the first ones. */
export function clampFreeCells(cells: [number, number][]): [number, number][] {
  return cells.length <= MAX_FREE_CELLS
    ? cells
    : cells.slice(0, MAX_FREE_CELLS);
}

/**
 * Every hex within `radius` steps of the centre hex — hex distance, grown one
 * ring per step, centre first. The same ring growth the lighthouse zone uses,
 * so a user disk and a tower's protection area read alike. Uncapped here: the
 * lighthouse radius follows the rule (`log10(size)+1`), user zones clamp at
 * their boundary with `clampZoneRadius`. A negative radius yields the centre.
 */
export function diskCells(
  center: { x: number; y: number },
  radius: number,
): [number, number][] {
  // hex rings are whole steps: floor, clamp negatives, treat unusable as 0
  const r = Number.isFinite(radius) ? Math.max(0, Math.floor(radius)) : 0;
  const set = new Set<string>();
  let frontier: [number, number][] = [[center.x, center.y]];
  set.add(`${center.x},${center.y}`);
  for (let step = 0; step < r; step++) {
    const next: [number, number][] = [];
    for (const [x, y] of frontier) {
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        const key = `${nx},${ny}`;
        if (set.has(key)) continue;
        set.add(key);
        next.push([nx, ny]);
      }
    }
    frontier = next;
  }
  const cells: [number, number][] = [];
  for (const key of set) {
    const comma = key.indexOf(',');
    cells.push([Number(key.slice(0, comma)), Number(key.slice(comma + 1))]);
  }
  return cells;
}

/** Hex distance of two axial cells — the ring count a disk of radius r covers. */
export function hexDistance(a: [number, number], b: [number, number]): number {
  const dx = a[0] - b[0];
  const dy = a[1] - b[1];
  return (Math.abs(dx) + Math.abs(dy) + Math.abs(dx + dy)) / 2;
}

/** One border edge to stroke: the `edge`-th neighbour side of cell (x, y). */
export interface ZoneOutlineEdge {
  x: number;
  y: number;
  edge: number;
}

/**
 * Border edges of a cell set: for every cell, the neighbour directions whose
 * neighbour lies outside the set. Edges between two cells of the set are left
 * out, so overlapping zones merge into one wash with the border drawn once
 * instead of a double-bright seam. Cells the caller keeps out of the wash
 * (the lighthouse zone leaves out land regions) simply are not in the set, so
 * a kept cell outlines the side that faces them and the border runs along
 * that gap — the coast, for the lighthouse zone.
 */
export function zoneOutline(
  cells: Iterable<[number, number]>,
): ZoneOutlineEdge[] {
  const set = new Set<string>();
  for (const [x, y] of cells) set.add(`${x},${y}`);
  const outline: ZoneOutlineEdge[] = [];
  for (const key of set) {
    const comma = key.indexOf(',');
    const x = Number(key.slice(0, comma));
    const y = Number(key.slice(comma + 1));
    for (let k = 0; k < NEIGHBOURS.length; k++) {
      const [dx, dy] = NEIGHBOURS[k]!;
      if (!set.has(`${x + dx},${y + dy}`)) outline.push({ x, y, edge: k });
    }
  }
  return outline;
}

/**
 * The twelve preset colours of zones, pins and territories (DESIGN.md §11),
 * told apart on sea and land; anthracite stays lighter than the near-black
 * marker casing (`#12161c`), so a centre dot reads against dark terrain.
 */
export const ZONE_COLORS = [
  { id: 'red', hex: '#ff6257', label: 'Rot' },
  { id: 'orange', hex: '#f28c28', label: 'Orange' },
  { id: 'amber', hex: '#ffd166', label: 'Amber' },
  { id: 'olive', hex: '#8a8f2a', label: 'Oliv' },
  { id: 'green', hex: '#5fd38b', label: 'Grün' },
  { id: 'darkgreen', hex: '#1f7a4d', label: 'Dunkelgrün' },
  { id: 'blue', hex: '#4fb8ff', label: 'Blau' },
  { id: 'navy', hex: '#2563eb', label: 'Navy' },
  { id: 'violet', hex: '#b78bfa', label: 'Violett' },
  { id: 'magenta', hex: '#d6409f', label: 'Magenta' },
  { id: 'brown', hex: '#8b5a2b', label: 'Braun' },
  { id: 'anthracite', hex: '#3d444d', label: 'Anthrazit' },
] as const;

/** A preset, or a colour of one's own as `#rrggbb`. */
export type ZoneColorId = (typeof ZONE_COLORS)[number]['id'] | `#${string}`;

const isOwnColor = (id: unknown): id is `#${string}` =>
  typeof id === 'string' && /^#[0-9a-f]{6}$/i.test(id);

export function isZoneColorId(id: unknown): id is ZoneColorId {
  return isOwnColor(id) || ZONE_COLORS.some((c) => c.id === id);
}

/** The hex colour and German label of a colour id. */
export function zoneColor(id: ZoneColorId): { hex: string; label: string } {
  if (isOwnColor(id)) return { hex: id, label: 'Eigene Farbe' };
  const c = ZONE_COLORS.find((entry) => entry.id === id) ?? ZONE_COLORS[0]!;
  return { hex: c.hex, label: c.label };
}

/**
 * The shape union (decision 2026-12-10): a disk keeps centre and radius
 * editable — moving it is a new centre, resizing a new radius. `free` is the
 * planned free-form shape, a frozen list of hexes from a brush or polygon
 * fill. Both reduce to the same cell set the renderer and the outline walk
 * consume, so free-form adds a producer, never a second renderer.
 */
export type ZoneShape =
  | { kind: 'disk'; center: { x: number; y: number }; radius: number }
  | { kind: 'free'; cells: [number, number][] };

/** A user-drawn overlay: one shape, one colour, one caption, one plane. */
export interface UserZone {
  id: string;
  /** the plane it was drawn on; it draws only while that plane is on screen */
  plane: number;
  color: ZoneColorId;
  shape: ZoneShape;
  /** the caption; '' draws the zone without text (like a pin's, §12) */
  label: string;
  /** hidden on the map but kept in the list (the list's eye toggle) */
  hidden?: boolean;
}

/** The cell set a shape covers — the renderer's only input. */
export function shapeCells(shape: ZoneShape): [number, number][] {
  return shape.kind === 'disk'
    ? diskCells(shape.center, shape.radius)
    : shape.cells;
}

/**
 * The hex a zone sits on: a disk's centre, a free shape's cell average. The
 * list's row click centres the map on it.
 */
export function zoneCenter(zone: UserZone): { x: number; y: number } {
  if (zone.shape.kind === 'disk') return zone.shape.center;
  const cells = zone.shape.cells;
  if (cells.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const [x, y] of cells) {
    sx += x;
    sy += y;
  }
  return { x: Math.round(sx / cells.length), y: Math.round(sy / cells.length) };
}

/** `#rrggbb` plus an alpha, for the user-zone wash and outline. */
export function zoneRgba(hex: string, alpha: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * An id for a zone or pin. Not `crypto.randomUUID`: that only exists in secure
 * contexts, and the dev server is also opened over plain http on the LAN.
 */
export function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
