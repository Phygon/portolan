import type { ShipIcon } from './shipping.ts';

/**
 * Harbor, lighthouse and ships of the „Seekarte" (DESIGN.md §15), drawn in ink
 * with the red of the old charts. Every sign lives in a box of about 28 units
 * around the origin, one unit being one screen pixel.
 */

type Ctx = CanvasRenderingContext2D;

const INK = '#3a2410';
const PAPER = '#f3e8cb';
const RED = '#b23a24';
const WOOD = '#b98a55';

/** Ink outline on a fill. */
function shape(ctx: Ctx, d: string, fill: string, width = 1.1): void {
  const path = new Path2D(d);
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.lineWidth = width;
  ctx.strokeStyle = INK;
  ctx.stroke(path);
}

function stroke(ctx: Ctx, d: string, color = INK, width = 1.1): void {
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke(new Path2D(d));
}

/** Paper showing around a sign, so that it stands out from the map. */
function rim(ctx: Ctx, d: string): void {
  stroke(ctx, d, PAPER, 4);
}

const ANCHOR =
  'M0-7.2V10.5M-5.5-4H5.5M-9.5 3.5C-8 9-4 10.5 0 10.5S8 9 9.5 3.5M2.3-9.5A2.3 2.3 0 1 1-2.3-9.5A2.3 2.3 0 1 1 2.3-9.5';

function anchor(ctx: Ctx): void {
  rim(ctx, ANCHOR);
  stroke(ctx, ANCHOR, INK, 1.9);
  shape(ctx, 'M-11.5 5.5L-9.8 1L-6.5 4.6Z', INK, 0.8);
  shape(ctx, 'M11.5 5.5L9.8 1L6.5 4.6Z', INK, 0.8);
}

function lighthouse(ctx: Ctx): void {
  const tower = 'M-4.6 11L-3-3H3L4.6 11Z';
  rim(ctx, `${tower}M-4-3H4M0-3V-11M-7 11H7`);
  shape(ctx, tower, PAPER);
  shape(ctx, 'M-4 6L-3.6 2H3.6L4 6Z', RED, 0.8);
  stroke(ctx, 'M-4.6-3H4.6M-7.5 11H7.5', INK, 1.4);
  // the open fire on top
  shape(ctx, 'M0-3.6C-4-4.6-2.6-8 .6-11.8C.4-8.8 3.8-6.2 0-3.6Z', RED, 0.9);
  stroke(ctx, 'M-5.5-7L-9-8.2M5.5-7L9-8.2M-4.4-10.4L-6.8-13M4.4-10.4L6.8-13');
}

/** Square sail bulging with the wind; (x, y) is the middle of its yard. */
const sail = (x: number, y: number, w: number, h: number) =>
  `M${x - w} ${y}H${x + w}Q${x + w + 2.4} ${y + h / 2} ${x + w} ${y + h}Q${x} ${y + h - 2.2} ${x - w} ${y + h}Q${x - w + 2.4} ${y + h / 2} ${x - w} ${y}Z`;

function boat(ctx: Ctx): void {
  const hull = 'M-9 4.5Q-6.5 9.5-2 9.5H3Q7 9.5 9.5 3.5Q0 6.5-9 4.5Z';
  const lateen = 'M-5.5 2.5L2.5-9.5Q6.5-3 5.5 2.5Q0 1-5.5 2.5Z';
  rim(ctx, hull + lateen);
  shape(ctx, lateen, PAPER);
  shape(ctx, hull, WOOD);
}

function longboat(ctx: Ctx): void {
  const hull =
    'M-12.5 0Q-12 9.5-5 9.5H5Q12 9.5 12.5 0Q10 4.5 5 4.5H-5Q-10 4.5-12.5 0Z';
  const canvas = sail(0, -8.5, 6.5, 10);
  rim(ctx, `${hull}${canvas}M0-12V4`);
  stroke(ctx, 'M0-12.5V5', INK, 1.4);
  shape(ctx, canvas, PAPER);
  stroke(ctx, 'M-2.6-8Q-.6-3.5-2.6-.2M2.8-8Q4.8-3.5 2.8-.2', RED, 1.5);
  shape(ctx, hull, WOOD);
  stroke(ctx, 'M-8.5 7H8.5', INK, 0.7);
}

function carrack(ctx: Ctx): void {
  const hull =
    'M-14.5-1H-8V4H6.5V1H14.5L12 8Q10.5 11.5 6 11.5H-7.5Q-12.5 11.5-13.5 6Z';
  const main = sail(-2.5, -10, 5, 11);
  const fore = sail(8, -7, 3.2, 7);
  rim(ctx, `${hull}${main}${fore}M-2.5-14.5V3`);
  stroke(ctx, 'M-2.5-14.5V4M8-10V1', INK, 1.3);
  shape(ctx, fore, PAPER);
  shape(ctx, main, PAPER);
  stroke(ctx, 'M-2-9V-1M-6.2-5.2H2', RED, 1.6);
  shape(ctx, 'M-2.5-15.5L4-14L-2.5-12.3Z', RED, 0.7);
  shape(ctx, hull, WOOD);
  stroke(ctx, 'M-12.5 7H11.5', INK, 0.7);
}

const SIGNS = {
  anchor,
  lighthouse,
  raft: boat,
  sailboat: longboat,
  trireme: carrack,
} satisfies Record<ShipIcon | 'anchor' | 'lighthouse', (ctx: Ctx) => void>;

/** One sign centred on `(cx, cy)` in world px, at a constant size on screen. */
export function drawSign(
  ctx: Ctx,
  sign: keyof typeof SIGNS,
  cx: number,
  cy: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 / scale, 1 / scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  SIGNS[sign](ctx);
  ctx.restore();
}
