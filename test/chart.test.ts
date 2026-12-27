import { describe, expect, it } from 'vitest';
import { placeRose } from '../src/render/chart.ts';
import { flatColor } from '../src/render/map-style.ts';

describe('placeRose', () => {
  const bounds = { minX: 0, minY: 0, maxX: 12_000, maxY: 12_000 };

  it('finds the gap and keeps clear of every known cell', () => {
    // everything is known except the upper right quarter
    const centres: [number, number][] = [];
    for (let x = 0; x <= 12_000; x += 200)
      for (let y = 0; y <= 12_000; y += 200)
        if (x < 6000 || y > 6000) centres.push([x, y]);

    const rose = placeRose(centres, bounds);
    expect(rose.x).toBeGreaterThan(6000);
    expect(rose.y).toBeLessThan(6000);
    for (const [x, y] of centres)
      expect(Math.hypot(x - rose.x, y - rose.y)).toBeGreaterThan(rose.r);
  });

  it('steps outside a map without a gap', () => {
    const centres: [number, number][] = [];
    for (let x = 0; x <= 12_000; x += 200)
      for (let y = 0; y <= 12_000; y += 200) centres.push([x, y]);

    const rose = placeRose(centres, bounds);
    expect(rose.x - rose.r).toBeGreaterThan(12_000);
  });
});

describe('flatColor', () => {
  it('shades the sea in every style', () => {
    expect(flatColor('classic', 'ocean')).toBe('#687cd9');
    expect(flatColor('plain', 'ocean', 'deep')).toBe('#343e6c');
    expect(flatColor('chart', 'ocean')).toBe('#99b0ab');
    expect(flatColor('chart', 'ocean', 'deep')).toBe('#74908f');
  });
});
