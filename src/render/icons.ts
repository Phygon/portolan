/**
 * Lucide icons as canvas `Path2D` — the shipping-overlay icon kit
 * (DESIGN.md §10). Lucide ships the icons as node lists (`IconNode`), not
 * as images, so they convert to paths here and get stroked like the
 * destination pin: dark casing underneath, colour on top, sized in screen
 * pixels so they stay readable at any zoom.
 *
 * `Path2D` is a browser global, so the paths are built lazily on first use —
 * importing this module in Node (tests) must not throw.
 */
import { Anchor, type IconNode, Lighthouse } from 'lucide';

const TAU = Math.PI * 2;

type Attrs = Record<string, string | number | undefined>;

function num(attrs: Attrs, key: string): number {
  const value = attrs[key];
  return typeof value === 'number' ? value : Number(value ?? 0);
}

function appendNode(path: Path2D, node: IconNode[number]): void {
  const [tag, attrs] = node;
  switch (tag) {
    case 'path': {
      const d = attrs['d'];
      if (typeof d === 'string') path.addPath(new Path2D(d));
      break;
    }
    case 'circle': {
      const cx = num(attrs, 'cx');
      const cy = num(attrs, 'cy');
      const r = num(attrs, 'r');
      path.moveTo(cx + r, cy);
      path.arc(cx, cy, r, 0, TAU);
      break;
    }
    case 'ellipse': {
      const cx = num(attrs, 'cx');
      const cy = num(attrs, 'cy');
      path.moveTo(cx + num(attrs, 'rx'), cy);
      path.ellipse(cx, cy, num(attrs, 'rx'), num(attrs, 'ry'), 0, 0, TAU);
      break;
    }
    case 'line': {
      path.moveTo(num(attrs, 'x1'), num(attrs, 'y1'));
      path.lineTo(num(attrs, 'x2'), num(attrs, 'y2'));
      break;
    }
    case 'rect': {
      const x = num(attrs, 'x');
      const y = num(attrs, 'y');
      const w = num(attrs, 'width');
      const h = num(attrs, 'height');
      const rx = num(attrs, 'rx');
      if (rx > 0 && typeof path.roundRect === 'function')
        path.roundRect(x, y, w, h, rx);
      else path.rect(x, y, w, h);
      break;
    }
    case 'polyline':
    case 'polygon': {
      const points = String(attrs['points'] ?? '')
        .trim()
        .split(/[\s,]+/);
      for (let i = 0; i + 1 < points.length; i += 2) {
        const px = Number(points[i]);
        const py = Number(points[i + 1]);
        if (i === 0) path.moveTo(px, py);
        else path.lineTo(px, py);
      }
      if (tag === 'polygon') path.closePath();
      break;
    }
  }
}

function toPath2D(node: IconNode): Path2D {
  const path = new Path2D();
  for (const child of node) appendNode(path, child);
  return path;
}

/**
 * Historical hull silhouettes from game-icons.net, 512×512 icon space —
 * CC BY 3.0: „Trireme", „Sailboat" and „Raft" by Delapouite,
 * https://game-icons.net (the raft is taken without its waterline).
 */
const GAME_ICON_TRIREME =
  'm176.837 19.198-16.84 6.358a409.33 409.33 0 0 1 6.2 17.662 604 604 0 0 1 19.026.412 430.187 430.187 0 0 0-8.386-24.432zm171.73 27.88-17.076 5.689a308.315 308.315 0 0 1 6.451 22.168c6.2-.201 12.885-.21 18.531-.084-2.243-9.35-4.858-18.625-7.906-27.774zM163.608 61.553c-35.687-.08-72.224 2.875-102.092 9.047 31.502 63.023 21.36 127.176 11.951 186.377 6.66-3.484 14.299-6.825 23.17-9.924 20.7-7.23 46.702-13.283 73.541-16.29 26.84-3.006 54.461-3.007 78.53 2.42 2.393.54 4.752 1.147 7.078 1.807 4.659-43.672 3.944-88.62-19.928-129.758l-5.37-9.254c14.989-5.784 31.568-10.739 45.061-13.65a278.187 278.187 0 0 0-8.035-9.91c-26.997-7.045-64.873-10.778-103.906-10.865zm186.03 31.215a306.576 306.576 0 0 0-6.21.03c-30.306.47-61.853 5.293-86.87 13.055 25.163 50.463 21.18 104.252 14.523 152.272 4.878-2.44 10.147-4.748 16.12-6.99 16.449-6.173 36.648-11.122 57.325-13.38 20.677-2.257 41.797-1.88 60.207 3.286 11.532 3.236 22.213 8.601 30.441 16.525 6.069-19.54 12.783-37.8 15.141-57.576 3.016-25.295-.556-53.611-22.184-92.482-18.522-9.572-47.56-14.576-78.494-14.74zM34.74 242.779c-1.579 20.015-7.296 37.936-8.25 56.257-.764 15.604 1.607 33.312 6.898 50.799 9.265 30.615 27.63 61.29 56.248 75.158L41.58 479.661l13.52 11.885 56.663-64.46c6.464 1.064 13.686 1.997 21.569 2.808L89.579 479.66l13.52 11.885 52.556-59.785c7.252.486 14.971.884 22.953 1.228l-41.03 46.672 13.52 11.885 50.778-57.762c10.092.258 20.587.43 31.443.518l-40.98 46.615 13.519 11.885 51.373-58.438c8.072-.004 16.766-.047 24.094-.07l-40.987 46.623 13.52 11.885 51.518-58.602c8.254-.038 16.347-.09 24.191-.181l-41.229 46.898 13.52 11.885 52.078-59.24c51.293-1.339 93.833-5.506 131.713-19.575l-2.457-17.558c-34.2-1.249-51.658-29.807-43.396-54.461 5.637-4.618 10.617-9.951 14.673-15.858 11.127-16.2 14.881-37.733 4.229-57.478l-15.842 8.547c7.38 13.678 5.014 26.75-3.223 38.742-3.941 5.738-9.35 10.968-15.57 15.242-108.045 18.877-295.175 45.39-372.65 15.988-4.219-15.394-7.539-32.63-6.944-47.236l.002-.018 25.604-15.914zm170.699 4a272.962 272.962 0 0 0-17.19.5c-1.076 30.34-3.038 66.685-4.462 97.138l17.98-1.158c1.43-30.563 3.467-65.377 4.565-96.469-.299-.002-.594-.01-.893-.012zm160.512 7.712c-6.009.048-12.151.404-18.295 1.04-1.834 26.561-4.137 54.553-5.192 74.027l17.973-3.028c1.053-19.438 3.573-44.157 5.514-72.039zm21.32 102.58c15.183.519 36.84 18.13 36.559 23.008-.291 5.035-21.101 27.619-35.309 27.943-14.207.325-38.825-16.226-38.951-20.71-.126-4.485 21.04-29.602 36.252-30.237.475-.02.96-.02 1.45-.004zm-.758 11.395c-7.739 0-14.012 6.275-14.011 14.013 0 7.74 6.272 14.013 14.011 14.014 7.74 0 14.014-6.274 14.014-14.014 0-7.74-6.274-14.013-14.014-14.013z';
const GAME_ICON_SAILBOAT =
  'M199.256 74.5v285H27.744l25.998 78h326.513l104-78h-267v-285h-18zm18 18c36.787 88.85 64.94 216 0 250h208c22-34-11.905-164.76-208-250zm-36 0c-33.046 69.333-50 200-144 250h144v-250z';
const GAME_ICON_RAFT =
  'm296.3 51.46-14.8 7.37 3.5 36.79c5.1-.62 10.2-1.39 15.3-2.3zM364 92.68c-32.8 15.02-70.8 22.02-104.7 22.92-19.7.6-38-.9-53.3-4.3-9.4-2.1-17.6-4.8-24.5-8.7-19.7 55.7-24.8 118-26.7 176.4 6.4-.9 12.9-1.6 19.4-2.3L189 212l13.1 45.4 15.4-12.8 6.5 29.2c50.3-1 101.2 3.1 149.3 7.7-6.2-38.1-11-84.1-11.7-127.4L325.5 137s20.6-5.2 36.3-8.9c.3-12.2 1-24.2 2.2-35.42zM304 293.7l5.7 59.1c3.9 2.5 7.4 5.6 10.3 9.2 1.7-2.1 3.5-4 5.6-5.7l-5.9-61.5c-5.2-.4-10.4-.7-15.7-1.1zM96 364.5c-12.81 0-23 10.2-23 23s10.19 23 23 23c12.8 0 23-10.2 23-23s-10.2-23-23-23zm64 0c-12.8 0-23 10.2-23 23s10.2 23 23 23 23-10.2 23-23-10.2-23-23-23zm64 0c-12.8 0-23 10.2-23 23s10.2 23 23 23 23-10.2 23-23-10.2-23-23-23zm64 0c-12.8 0-23 10.2-23 23s10.2 23 23 23 23-10.2 23-23-10.2-23-23-23zm64 0c-12.8 0-23 10.2-23 23s10.2 23 23 23 23-10.2 23-23-10.2-23-23-23zm64 0c-12.8 0-23 10.2-23 23s10.2 23 23 23 23-10.2 23-23-10.2-23-23-23z';

export interface ShippingIcons {
  raft: Path2D;
  sailboat: Path2D;
  trireme: Path2D;
  lighthouse: Path2D;
  anchor: Path2D;
}

let cache: ShippingIcons | null = null;

/** The four shipping icons, built once (browser only — `Path2D` is needed). */
export function shippingIcons(): ShippingIcons {
  cache ??= {
    raft: new Path2D(GAME_ICON_RAFT),
    sailboat: new Path2D(GAME_ICON_SAILBOAT),
    trireme: new Path2D(GAME_ICON_TRIREME),
    lighthouse: toPath2D(Lighthouse),
    anchor: toPath2D(Anchor),
  };
  return cache;
}

/**
 * One icon centred on `(cx, cy)` in world coordinates, at a constant screen
 * size: the 24×24 icon space scaled by `1/scale` and by `sizePx/24`, with a
 * dark casing under the colour stroke — the pin recipe from `drawPin`.
 */
export function drawIcon(
  ctx: CanvasRenderingContext2D,
  icon: Path2D,
  cx: number,
  cy: number,
  scale: number,
  sizePx: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 / scale, 1 / scale); // world px → screen px
  ctx.scale(sizePx / 24, sizePx / 24); // 24×24 icon space
  ctx.translate(-12, -12);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#12161c';
  ctx.lineWidth = 3.4; // casing: the dark ring around the 2-unit lucide stroke
  ctx.stroke(icon);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.stroke(icon);
  ctx.restore();
}

/**
 * One filled silhouette centred on `(cx, cy)` at a constant screen size —
 * the game-icons hulls live in a 512×512 space and are fills, not strokes.
 * Same casing recipe as `drawIcon`: a dark round-joined stroke underneath
 * (`paint-order: stroke`), the colour fill on top, so the silhouette keeps a
 * dark rim on every terrain.
 */
export function drawFilledIcon(
  ctx: CanvasRenderingContext2D,
  icon: Path2D,
  cx: number,
  cy: number,
  scale: number,
  sizePx: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 / scale, 1 / scale); // world px → screen px
  ctx.scale(sizePx / 512, sizePx / 512); // 512×512 icon space
  ctx.translate(-256, -256);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#12161c';
  ctx.lineWidth = 36; // casing in 512 space (~7% of the icon → a dark rim)
  ctx.stroke(icon);
  ctx.fillStyle = color;
  ctx.fill(icon);
  ctx.restore();
}
