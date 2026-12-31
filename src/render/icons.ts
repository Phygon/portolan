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
import type { MonsterKind } from '../model.ts';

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

/**
 * Monster signs (DESIGN.md §18), 512×512, CC BY 3.0, https://game-icons.net:
 * „Dragon head" and „Sea serpent" by Lorc, „Death skull" by sbed.
 */
const GAME_ICON_DRAGON =
  'M200.947 18.686c-6.98.087-14.64.774-22.85 1.9 27.57 20.468 51.098 45.25 67.594 70.527 1.66 0 3.312.012 4.958.047 18.066.39 35.487 2.906 53.217 7.2-15.695-28.457-29.935-50.19-47.45-63.22-13.817-10.278-30.063-16.168-52.52-16.454-.967-.013-1.95-.013-2.948 0zm-91.66 22.96c-.73-.002-1.46.006-2.195.022-14.045.31-29.36 3.92-46.86 11.13 56.18 18.807 106.985 50.468 133.907 83.585 18.377-5.13 29.44-14.72 36.454-28.817C195.84 78.18 168.118 56.19 140.65 46.96c-10.168-3.418-20.433-5.306-31.363-5.315zm-.203 52.786c-39.42 6.758-74.73 31.854-87.822 74.19v322.345h212.73C100.352 442.58 61.19 206.49 187.115 230.104c5.838-14.164 9.92-28.027 11.018-41.465l18.627 1.522c-1.684 20.592-8.828 40.49-18.033 59.943-.732 2.035-1.472 4.12-2.186 6.063 32.842 85.24 113.77 160.69 169.495 168.197.915.033 1.905-.002 2.953-.09 17.016 1.035 35.86-4.222 52.21-22.304l7.984-8.83-10.473-5.658c-6.507-3.515-14.29-7.094-18.167-10.925-1.938-1.916-2.793-3.47-3.074-5.194-.282-1.725-.13-4.227 2.23-8.578l10.673-19.656-21.484 6.222c-6.304 1.825-17.305-3.032-23.224-10.71-2.96-3.84-4.408-7.907-4.387-10.843.02-2.938.72-5.125 4.747-8.05l19.453-14.125-23.884-2.72c-9.974-1.137-16.37-6.658-19.17-12.294-2.802-5.634-2.312-10.084 1.375-13.31l12.204-10.677-15.358-5.205c-6.717-2.276-10.296-7.555-10.357-10.633-.028-1.373.238-2.666 1.843-4.476 10.93-2.39 21.258-.45 28.088 6.374 6.154 6.146 8.35 15.128 6.977 24.832 8.55-2.254 16.985-1.616 24.112 2.494 9.34 5.387 14.647 15.692 15.67 27.965 15.212-10.132 32.152-12.725 45.262-5.164 15.467 8.92 21.36 29.513 16.805 51.75 23.992-33.355 34.588-75.717 5.617-120.43-46.726-4.442-81.693-30.676-93.293-67.64-5.026-16.016-21.284-28.67-42-37.904l-.08.217c-29.74-10.823-55.575-17.35-82.604-18.733l.08.155c-2.294-.093-4.56-.16-6.762-.172-9.537 22.874-28.662 39.9-57.436 46.054l-5.906 1.262-3.576-4.864c-14.216-19.33-41.23-40.452-74.002-58.074zm156.215 65.26c27.927-.073 44.874 11.617 42.09 44.45-35.844 3.39-51.933-16.683-63.074-42.632 7.507-1.155 14.538-1.8 20.983-1.817zm48.407 66.363c3.708.07 7.14.994 10.014 2.812-1.51 1.102-2.898 2.28-4.16 3.543-5.246 5.24-8.087 12.122-7.956 18.742.183 9.322 5.27 17.184 12.68 22.56-3.14 8.103-2.452 17.455 1.407 25.22 3.813 7.668 10.54 14.273 19.302 18.398-1.445 3.366-2.375 6.862-2.4 10.33-.062 8.407 3.38 16.042 8.273 22.39 6.792 8.81 16.862 15.936 28.026 17.91-.183 2.18-.204 4.333.133 6.407 1.05 6.444 4.515 11.66 8.38 15.48 3.41 3.37 7.19 5.892 10.798 7.993-6.345 4.792-12.414 7.056-18.618 7.79-6.515-7.937-9.71-19.084-9.41-31.454-11.767 6.177-24.21 7.156-34.12 1.44-14.668-8.46-19.393-29.036-13.187-50.33-11.336 2.77-22.13.92-29.187-6.132-8.875-8.865-9.535-23.626-3.094-37.95-3.676-.615-6.963-2.166-9.525-4.725-8.808-8.798-5.773-26.09 6.776-38.626 7.843-7.835 17.546-11.957 25.87-11.8z';
const GAME_ICON_SEA_SERPENT =
  'M220 16.125l12.688 39.438-75.75-31.157 22.843 35.5-62.31-8.062 20.25 18.375C85.836 87.854 40.9 132.144 31.47 182.5c-13.072 69.79 13.156 136.212 83.56 174.344 28.93 15.672 67.963 44.2 69.626 74.625 1.576 28.818-16.452 47.193-38.437 62.25h141.5c10.595-26.14 15.644-50.77 12.81-74.5-7.014-58.812-61.562-108.4-122.56-133.126-31.615-12.813-67.4-25.374-59.595-84.125 7.474-56.25 65.42-77.176 104.78-65.126l175.064 174.47 11.217-11.283.125.158 29.75-27.032-46.812 6.094-11.344-11.344 27.188-24.656-45.938 5.97-13-12.97 27.75-25.22-46.906 6.095.25.313-13.844-13.813L341 181.562l-41.156 5.313-32.906-32.813c-9.38-17.193-4.68-25.8 5.468-28.28 3.945 12.708 14.1 23.23 27.813 26.906 14.044 3.763 28.41-.562 38.186-10.063l10.938 29.438 6.72-26.094 21.405 5.718 14.155 38.093 8.28-32.06 20.908 5.593L436.5 205.53l9.188-35.56 16 4.28 15.656 42.156 9.156-35.5.22.063 5.28-19.782-23.97-27.47-119.56-32.03c-4.09-12.39-14.137-22.582-27.595-26.188-2.65-.71-5.294-1.127-7.938-1.28-4.957-.29-9.84.372-14.437 1.843L220 16.124zm89.938 76.688c.612-.015 1.223-.008 1.843.03 1.418.09 2.85.336 4.283.72 11.452 3.068 18.1 14.578 15.03 26.03-3.067 11.45-14.61 18.1-26.062 15.032-11.452-3.07-18.098-14.58-15.03-26.03 2.517-9.394 10.746-15.563 19.938-15.782z';
const GAME_ICON_SKULL =
  'M255.997 16.004c-120 0-239.997 60-239.997 149.998C16 226.002 61 256 61 316c0 45-15 45-15 75 0 14.998 48.01 32.002 89.998 44.998v60h239.997v-60s90.567-27.957 90-45c-.933-27.947-15-30-15-74.998 0-30 45.642-91.42 44.998-149.998 0-90-119.998-149.998-239.996-149.998zm-90 179.997c33.137 0 60 26.864 60 60 0 33.136-26.863 60-60 60C132.863 316 106 289.136 106 256c0-33.136 26.862-60 59.998-60zm179.998 0c33.136 0 60 26.864 60 60 0 33.136-26.864 60-60 60-33.136 0-60-26.864-60-60 0-33.136 26.864-60 60-60zm-89.998 105c15 0 45 60 45 75 0 29.998 0 29.998-15 29.998h-60c-15 0-15 0-15-30 0-15 30-74.998 45-74.998z';

let monsterCache: Record<MonsterKind, Path2D> | null = null;

export function monsterIcons(): Record<MonsterKind, Path2D> {
  monsterCache ??= {
    dragon: new Path2D(GAME_ICON_DRAGON),
    seaserpent: new Path2D(GAME_ICON_SEA_SERPENT),
    undead: new Path2D(GAME_ICON_SKULL),
  };
  return monsterCache;
}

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
  casing = '#12161c',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1 / scale, 1 / scale); // world px → screen px
  ctx.scale(sizePx / 512, sizePx / 512); // 512×512 icon space
  ctx.translate(-256, -256);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = casing;
  ctx.lineWidth = 36; // casing in 512 space (~7% of the icon → a dark rim)
  ctx.stroke(icon);
  ctx.fillStyle = color;
  ctx.fill(icon);
  ctx.restore();
}
