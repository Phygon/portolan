import { describe, expect, it } from 'vitest';
import { windNetNodes } from '../src/render/chart-layout.ts';

describe('chart wind-net layout', () => {
  const bounds = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 };

  it('uses one centre and twelve ring nodes, starting east', () => {
    const nodes = windNetNodes(bounds, [[500, 500]]);

    expect(nodes).toHaveLength(13);
    expect(nodes[0]).toEqual([500, 500]);
    expect(nodes[1]).toEqual([1400, 500]);
    expect(nodes[4]![0]).toBeCloseTo(500);
    expect(nodes[4]![1]).toBeCloseTo(-400);
  });

  it('holds the farthest cell inside the ring', () => {
    const wide = { minX: 0, minY: 0, maxX: 8000, maxY: 6000 };
    const nodes = windNetNodes(wide, [[0, 0]]);

    // the corner is 5000 from the middle, the sides run inside the circle
    const ring = nodes[1]![0] - nodes[0]![0];
    expect(ring * Math.cos(Math.PI / 12)).toBeGreaterThan(5000);
  });
});
