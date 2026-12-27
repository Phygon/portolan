import { describe, expect, it } from 'vitest';
import { windNetNodes } from '../src/render/chart-layout.ts';

describe('chart wind-net layout', () => {
  it('uses one centre and sixteen evenly spaced ring nodes', () => {
    const nodes = windNetNodes({ minX: 0, minY: 0, maxX: 1000, maxY: 1000 });

    expect(nodes).toHaveLength(17);
    expect(nodes[0]).toEqual([500, 500]);
    expect(nodes[1]).toEqual([500, -400]);
    expect(nodes[5]![0]).toBeCloseTo(1400);
    expect(nodes[5]![1]).toBeCloseTo(500);
  });
});
