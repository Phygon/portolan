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
import { Anchor, type IconNode, Lighthouse, Sailboat, Ship } from 'lucide';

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

export interface ShippingIcons {
  sailboat: Path2D;
  ship: Path2D;
  lighthouse: Path2D;
  anchor: Path2D;
}

let cache: ShippingIcons | null = null;

/** The four shipping icons, built once (browser only — `Path2D` is needed). */
export function shippingIcons(): ShippingIcons {
  cache ??= {
    sailboat: toPath2D(Sailboat),
    ship: toPath2D(Ship),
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
