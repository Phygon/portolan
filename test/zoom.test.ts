import { describe, expect, it } from 'vitest';
import { wheelScale } from '../src/render/zoom.ts';

const wheel = (deltaY: number, more = {}) => ({
  deltaX: 0,
  deltaY,
  deltaMode: 0,
  shiftKey: false,
  ctrlKey: false,
  ...more,
});
const ctrl = { ctrlKey: true };

describe('wheelScale', () => {
  it('steps with Ctrl, from any scale onto the next step', () => {
    expect(wheelScale(0.87, wheel(-100, ctrl))).toBe(1);
    expect(wheelScale(0.87, wheel(100, ctrl))).toBe(0.67);
    expect(wheelScale(1, wheel(-100, ctrl))).toBe(1.5);
    expect(wheelScale(1, wheel(100, ctrl))).toBe(0.67);
    expect(wheelScale(8, wheel(-100, ctrl))).toBe(8);
  });

  it('keeps a pinch continuous', () => {
    expect(wheelScale(1, wheel(-4, ctrl))).toBeCloseTo(Math.exp(0.006));
  });

  it('zooms finer with Shift, also when it arrives sideways', () => {
    const fine = Math.exp(0.05);
    expect(wheelScale(1, wheel(-100, { shiftKey: true }))).toBeCloseTo(fine);
    expect(
      wheelScale(1, wheel(0, { shiftKey: true, deltaX: -100 })),
    ).toBeCloseTo(fine);
  });
});
