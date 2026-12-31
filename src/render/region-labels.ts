import { CELL_W } from './hex.ts';
import { type StyleTheme, UI_FONT } from './map-style.ts';

/**
 * Region labels (name plus `x:y` coordinates), shared by the map view and the
 * PNG export so the file shows what the screen shows (DESIGN.md §3).
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Below this zoom the text would be too small to read. */
export const LABEL_SCALE = 0.75;
export const MAX_LABELS = 4000;

/** Share of the hex width a line may fill; the rest keeps neighbours apart. */
const LINE_WIDTH = 0.89;
const LINE_HEIGHT = 1.05;
const COORD_SIZE = 0.78;
const COORD_LINE_HEIGHT = 1.2;
const WRAP_CACHE = 20_000;

export interface RegionLabel {
  /** centre of the hex */
  x: number;
  y: number;
  name?: string | undefined;
  coords?: string | undefined;
}

/** Apparent font size at `scale` pixels per world pixel. */
export function labelSize(scale: number): number {
  return 10.5 * (scale < 1 ? scale : Math.sqrt(scale));
}

/**
 * Break a name into at most two lines no wider than `max`, preferring spaces;
 * whatever still does not fit ends in „…".
 */
export function wrapName(
  name: string,
  max: number,
  width: (text: string) => number,
): string[] {
  if (width(name) <= max) return [name];

  const cut = (text: string): string => {
    if (width(text) <= max) return text;
    const chars = [...text];
    while (chars.length > 1 && width(`${chars.join('')}…`) > max) chars.pop();
    return `${chars.join('').trimEnd()}…`;
  };

  const [head = '', ...rest] = name.split(/\s+/);
  let first = head;
  while (rest.length > 0 && width(`${first} ${rest[0]}`) <= max)
    first += ` ${rest.shift()}`;
  return rest.length > 0 ? [cut(first), cut(rest.join(' '))] : [cut(first)];
}

// measureText is the expensive part, and panning asks for the same names again.
const wrapped = new Map<string, string[]>();

/**
 * Draw labels in the units of the current transform: `size` is the font size
 * and `hexWidth` the width of a hex box in those units. Name and coordinates
 * are centred on the hex as one block.
 */
export function drawRegionLabels(
  ctx: Ctx,
  labels: readonly RegionLabel[],
  size: number,
  theme: StyleTheme['region'],
  hexWidth: number = CELL_W,
): void {
  const small = size * COORD_SIZE;
  const nameFont = `600 ${size}px ${theme.font}`;
  // digits always in the interface face: the book face has old-style figures
  const coordFont = `${small}px ${UI_FONT}`;
  const max = hexWidth * LINE_WIDTH;

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.28;

  for (const { x, y, name, coords } of labels) {
    let lines: string[] = [];
    if (name) {
      ctx.font = nameFont;
      const key = `${theme.font}|${(size / hexWidth).toFixed(4)}|${name}`;
      const cached = wrapped.get(key);
      lines = cached ?? wrapName(name, max, (t) => ctx.measureText(t).width);
      if (!cached) {
        if (wrapped.size >= WRAP_CACHE) wrapped.clear();
        wrapped.set(key, lines);
      }
    }

    const nameStep = size * LINE_HEIGHT;
    const coordStep = coords ? small * COORD_LINE_HEIGHT : 0;
    let top = y - (lines.length * nameStep + coordStep) / 2;

    ctx.strokeStyle = theme.halo;
    ctx.fillStyle = theme.ink;
    for (const line of lines) {
      ctx.strokeText(line, x, top + nameStep / 2);
      ctx.fillText(line, x, top + nameStep / 2);
      top += nameStep;
    }
    if (coords) {
      ctx.font = coordFont;
      ctx.strokeStyle = theme.coordHalo;
      ctx.fillStyle = theme.coordInk;
      ctx.strokeText(coords, x, top + coordStep / 2);
      ctx.fillText(coords, x, top + coordStep / 2);
    }
  }
  ctx.restore();
}
