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

/** The wind net has a centre node plus sixteen nodes on a circle. */
export function windNetNodes(bounds: ChartBounds): [number, number][] {
  const { minX, minY, maxX, maxY } = bounds;
  const middle: [number, number] = [(minX + maxX) / 2, (minY + maxY) / 2];
  const ring = Math.max(900, Math.max(maxX - minX, maxY - minY) * 0.5);
  const nodes: [number, number][] = [middle];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    nodes.push([
      middle[0] + Math.sin(a) * ring,
      middle[1] - Math.cos(a) * ring,
    ]);
  }
  return nodes;
}
