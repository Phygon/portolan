/**
 * Pure pin types and rules for the user-set map pins (DESIGN.md §12) — no
 * canvas, no DOM. `map-view.ts` draws what this module decides and
 * `settings.ts` persists it; `test/pins.test.ts` checks the rules.
 */
import type { ZoneColorId } from './zones.ts';

/**
 * The longest caption a pin keeps (decision 2026-12-11): short enough to stay
 * readable beside the pin and cheap to store.
 */
export const MAX_PIN_LABEL = 60;

/** Clamp a caption into the length the map and storage accept. */
export function clampPinLabel(label: string): string {
  return label.slice(0, MAX_PIN_LABEL);
}

/** A user-set pin: one hex, one colour, one caption, one plane. */
export interface UserPin {
  id: string;
  /** the plane it was set on; it draws only while that plane is on screen */
  plane: number;
  color: ZoneColorId;
  /** the hex the pin sits on (axial); pins snap to hex centres */
  x: number;
  y: number;
  /** the caption; '' draws the pin without text */
  label: string;
  /** hidden on the map but kept in the list (the list's eye toggle) */
  hidden?: boolean;
}
