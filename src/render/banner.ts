import { cellCenter, pixelToCell } from './hex.ts';
import type { StyleTheme } from './map-style.ts';

/** Island names as a small ribbon beside the island (zoomed in, DESIGN.md §15). */

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** World px of water between a banner and the land. */
const CLEARANCE = 8;

/**
 * A spot in the water next to an island for a banner of `width` x `height`
 * world px: above, below, right or left of it, as close to its middle as the
 * water reaches. A spot inside `view` wins; nothing if land is in the way
 * everywhere.
 */
export function placeBanner(
  cells: readonly { x: number; y: number }[],
  width: number,
  height: number,
  isLand: (x: number, y: number) => boolean,
  view: Box,
): { x: number; y: number } | undefined {
  const centres = cells.map((c) => cellCenter(c.x, c.y));
  const xs = centres.map((c) => c.px);
  const ys = centres.map((c) => c.py);
  const [minX, maxX] = [Math.min(...xs), Math.max(...xs)];
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  const [midX, midY] = [(minX + maxX) / 2, (minY + maxY) / 2];

  /** the ribbon and a little water around it must miss every land hex */
  const free = (x: number, y: number): boolean => {
    const [w, h] = [width + CLEARANCE, height + CLEARANCE];
    const nx = Math.ceil(w / 16);
    const ny = Math.ceil(h / 12);
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= ny; j++) {
        const cell = pixelToCell(
          x - w / 2 + (w * i) / nx,
          y - h / 2 + (h * j) / ny,
        );
        if (isLand(cell.x, cell.y)) return false;
      }
    return true;
  };
  const seen = (x: number, y: number): boolean =>
    x - width / 2 >= view.x &&
    x + width / 2 <= view.x + view.width &&
    y - height / 2 >= view.y &&
    y + height / 2 <= view.y + view.height;

  // Start just outside the island on each side and slide towards its middle
  // for as long as there is water: into a bay, if one faces that way.
  const up = minY - 32 - CLEARANCE - height / 2;
  const down = maxY + 32 + CLEARANCE + height / 2;
  const right = maxX + 32 + CLEARANCE + width / 2;
  const left = minX - 32 - CLEARANCE - width / 2;
  let fallback: { x: number; y: number } | undefined;
  for (const [fromX, fromY] of [
    [midX, up],
    [midX, down],
    [right, midY],
    [left, midY],
  ] as const) {
    if (!free(fromX, fromY)) continue;
    let [x, y]: [number, number] = [fromX, fromY];
    const dx = Math.sign(midX - x) * 8;
    const dy = Math.sign(midY - y) * 8;
    while (
      Math.abs(midX - x) + Math.abs(midY - y) >= 8 &&
      free(x + dx, y + dy)
    ) {
      x += dx;
      y += dy;
    }
    if (seen(x, y)) return { x, y };
    fallback ??= { x, y };
  }
  return fallback;
}

/** Outer size of the ribbon around a text of `textWidth`, lettered in `size` px. */
export function bannerSize(
  textWidth: number,
  size: number,
): { width: number; height: number } {
  return { width: textWidth + 4.6 * size, height: 2.5 * size };
}

/**
 * An arched ribbon centred on `(x, y)`: the band with the name in front, its
 * ends folded back and hanging out below on both sides. The font is set by the
 * caller, `size` is its px size.
 */
export function drawBanner(
  ctx: CanvasRenderingContext2D,
  theme: StyleTheme['banner'],
  text: string,
  x: number,
  y: number,
  size: number,
): void {
  const textWidth = ctx.measureText(text).width;
  const { width } = bannerSize(textWidth, size);
  const half = textWidth / 2 + 0.9 * size;
  const band = 1.55 * size;
  const drop = 0.45 * size;
  const fold = 0.65 * size;
  /** how far the middle of the band rises above its ends */
  const arch = Math.min(0.4 * size, half * 0.12);

  ctx.save();
  ctx.translate(x, y - drop / 2 + arch / 2);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 1.3;

  /** fill, darken by `shade` and outline the current path */
  const paint = (shade: number): void => {
    ctx.fillStyle = theme.paper;
    ctx.fill();
    ctx.fillStyle = `rgba(0,0,0,${shade})`;
    ctx.fill();
    ctx.stroke();
  };

  const top = -band / 2;
  const bottom = band / 2;
  for (const side of [-1, 1]) {
    const inner = side * (half - fold);
    const outer = (side * width) / 2;
    // the hanging end, with a swallow tail
    ctx.beginPath();
    ctx.moveTo(inner, top + drop);
    ctx.quadraticCurveTo(side * half, top + drop + 2, outer, top + drop + 3);
    ctx.lineTo(outer - side * 0.55 * size, drop + 2);
    ctx.lineTo(outer, bottom + drop + 3);
    ctx.quadraticCurveTo(side * half, bottom + drop + 2, inner, bottom + drop);
    ctx.closePath();
    paint(0.14);
    // the fold that joins it to the band
    ctx.beginPath();
    ctx.moveTo(side * half, bottom);
    ctx.lineTo(inner, bottom + drop);
    ctx.lineTo(inner, bottom - 1);
    ctx.closePath();
    paint(0.5);
  }

  /** the upper edge of the band, `inset` px further in, as part of a path */
  const edge = (at: number, inset: number, back = false): void => {
    const end = half - inset;
    const from = back ? end : -end;
    ctx.lineTo(from, at);
    ctx.quadraticCurveTo(0, at - 2 * arch, -from, at);
  };
  ctx.beginPath();
  edge(top, 0);
  edge(bottom, 0, true);
  ctx.closePath();
  paint(0);
  // light in the middle, shade where the band turns away
  const sheen = ctx.createLinearGradient(-half, 0, half, 0);
  sheen.addColorStop(0, 'rgba(0,0,0,0.2)');
  sheen.addColorStop(0.22, 'rgba(0,0,0,0)');
  sheen.addColorStop(0.78, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.2)');
  ctx.fillStyle = sheen;
  ctx.fill();

  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 0.9;
  for (const at of [top + 3, bottom - 3]) {
    ctx.beginPath();
    edge(at, 1);
    ctx.stroke();
  }

  // the letters follow the arch; measuring prefixes keeps the kerning
  ctx.fillStyle = theme.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let prefix = '';
  let start = 0;
  for (const letter of text) {
    prefix += letter;
    const end = ctx.measureText(prefix).width;
    const at = (start + end) / 2 - textWidth / 2;
    const t = at / half;
    ctx.save();
    ctx.translate(at, -arch * (1 - t * t) + 0.5);
    ctx.rotate(Math.atan((2 * arch * t) / half));
    ctx.fillText(letter, 0, 0);
    ctx.restore();
    start = end;
  }
  ctx.restore();
}
