/**
 * How the wheel zooms (DESIGN.md §15a): plain as before, Shift finely, Ctrl
 * from one fixed step to the next.
 */

export const ZOOM_STEPS: readonly number[] = [
  0.01, 0.02, 0.05, 0.1, 0.15, 0.25, 0.33, 0.5, 0.67, 1, 1.5, 2, 3, 4, 6, 8,
];

/**
 * A touchpad pinch arrives as Ctrl+wheel too, but in small deltas; only a
 * notch of a real wheel is this big.
 */
const NOTCH_DELTA = 40;

export interface Wheel {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
  ctrlKey: boolean;
}

/** The scale after one wheel event, not yet clamped to the limits of the map. */
export function wheelScale(scale: number, e: Wheel): number {
  // some systems turn Shift+wheel into sideways scrolling
  const delta = e.deltaY || (e.shiftKey ? e.deltaX : 0);
  if (!delta) return scale;
  if (e.ctrlKey && (e.deltaMode !== 0 || Math.abs(delta) >= NOTCH_DELTA)) {
    const next =
      delta < 0
        ? ZOOM_STEPS.find((step) => step > scale * 1.001)
        : ZOOM_STEPS.findLast((step) => step < scale / 1.001);
    return next ?? scale;
  }
  return scale * Math.exp(-delta * (e.shiftKey ? 0.0005 : 0.0015));
}
