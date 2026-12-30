export interface ChartBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Rose {
  x: number;
  y: number;
  r: number;
}

/**
 * The compass rose goes where the known map leaves the most room: the best of
 * a coarse grid of spots, or the lower right corner outside a map without a gap.
 */
export function placeRose(
  centres: readonly (readonly [number, number])[],
  bounds: ChartBounds,
): Rose {
  const { minX, minY, maxX, maxY } = bounds;
  const reach = Math.max(500, Math.max(maxX - minX, maxY - minY) * 0.08);
  let best = { x: 0, y: 0, d: 0 };
  for (let i = 1; i < 12; i++)
    for (let j = 1; j < 12; j++) {
      const x = minX + ((maxX - minX) * i) / 12;
      const y = minY + ((maxY - minY) * j) / 12;
      // near the rim is fine, but the middle of a gap is better
      let d = Math.min(x - minX, maxX - x, y - minY, maxY - y) + reach * 0.4;
      for (const [cx, cy] of centres) {
        d = Math.min(d, Math.hypot(cx - x, cy - y));
        if (d <= best.d) break;
      }
      if (d > best.d) best = { x, y, d };
    }
  if (best.d < reach * 0.5)
    return { x: maxX + reach, y: maxY - reach, r: reach * 0.7 };
  return { x: best.x, y: best.y, r: Math.min(reach, best.d * 0.7) };
}

/** The six directions of the hex grid, anticlockwise from east as on screen. */
export const HEX_WINDS = ['O', 'NO', 'NW', 'W', 'SW', 'SO'] as const;

/**
 * The wind net: a centre node and twelve on a circle that holds every known
 * cell. Node 1 is east, every second one lies in a hex direction.
 */
export function windNetNodes(
  bounds: ChartBounds,
  centres: readonly (readonly [number, number])[],
): [number, number][] {
  const { minX, minY, maxX, maxY } = bounds;
  const middle: [number, number] = [(minX + maxX) / 2, (minY + maxY) / 2];
  // the sides of the twelve-gon run a little inside its circle, hence 1.08
  let far = 900 / 1.08;
  for (const [x, y] of centres)
    far = Math.max(far, Math.hypot(x - middle[0], y - middle[1]));
  const ring = far * 1.08;
  const nodes: [number, number][] = [middle];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    nodes.push([
      middle[0] + Math.cos(a) * ring,
      middle[1] - Math.sin(a) * ring,
    ]);
  }
  return nodes;
}
