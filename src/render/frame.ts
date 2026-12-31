import { type StyleTheme, UI_FONT } from './map-style.ts';

/**
 * Coordinate ruler and title cartouche (DESIGN.md §15). The ruler is drawn over
 * the edges of the screen or into a margin of the PNG, the cartouche only into
 * the PNG.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type FrameTheme = StyleTheme['frame'];

/** Width of the ruler band: in the file, and on screen. */
export const EXPORT_MARGIN = 44;
export const SCREEN_MARGIN = 26;

/** How world px land on the canvas. */
export interface View {
  k: number;
  ox: number;
  oy: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One field of a ruler: its coordinate and the world span it covers. */
export interface Mark {
  value: number;
  from: number;
  mid: number;
  to: number;
  odd: boolean;
}

/** Coordinates are labelled every `step` hexes, so that numbers keep apart. */
export function rulerStep(spacing: number, room: number): number {
  for (let unit = 1; ; unit *= 10)
    for (const step of [unit, 2 * unit, 5 * unit])
      if (step * spacing >= room) return step;
}

/** Marks of an axis on which hex `v` has its centre at `origin + v * cell`. */
function marks(
  origin: number,
  cell: number,
  min: number,
  max: number,
  step: number,
): Mark[] {
  const size = Math.abs(cell);
  const [a, b] = [(min - origin) / cell, (max - origin) / cell];
  const out: Mark[] = [];
  for (
    let value = Math.floor(Math.min(a, b) / step - 1) * step;
    value <= Math.max(a, b) + step;
    value += step
  ) {
    const mid = origin + value * cell;
    const from = mid - size / 2;
    out.push({
      value,
      from,
      mid,
      to: from + step * size,
      odd: Math.abs(value / step) % 2 === 1,
    });
  }
  // rows count upwards, so their fields reach the other way
  if (cell < 0)
    for (const m of out) {
      m.to = m.mid + size / 2;
      m.from = m.to - step * size;
    }
  return out;
}

/**
 * The x coordinates along a horizontal line at world `py`. Hex columns run
 * slanted, so the numbers differ from one height to the next.
 */
export function columnMarks(
  py: number,
  minX: number,
  maxX: number,
  step: number,
): Mark[] {
  const y = (32 - py) / 48;
  return marks(32 + y * 32, 64, minX, maxX, step);
}

/** The y coordinates between the world heights `minY` and `maxY`. */
export function rowMarks(minY: number, maxY: number, step: number): Mark[] {
  return marks(32, -48, minY, maxY, step);
}

function field(ctx: Ctx, theme: FrameTheme, r: Rect, odd: boolean): void {
  ctx.fillStyle = odd ? theme.ink : theme.paper;
  ctx.fillRect(r.x, r.y, r.width, r.height);
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 1;
  ctx.strokeRect(r.x, r.y, r.width, r.height);
}

/** A band of `margin` px around `inner`, with a chequered bar and the numbers. */
export function drawRuler(
  ctx: Ctx,
  theme: FrameTheme,
  view: View,
  inner: Rect,
  margin: number,
): void {
  const bar = Math.round(margin / 5);
  const right = inner.x + inner.width;
  const bottom = inner.y + inner.height;
  ctx.save();
  ctx.fillStyle = theme.paper;
  ctx.fillRect(
    inner.x - margin,
    inner.y - margin,
    inner.width + 2 * margin,
    margin,
  );
  ctx.fillRect(inner.x - margin, bottom, inner.width + 2 * margin, margin);
  ctx.fillRect(inner.x - margin, inner.y, margin, inner.height);
  ctx.fillRect(right, inner.y, margin, inner.height);
  ctx.font = `600 ${Math.round(margin * 0.3) + 2}px ${UI_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const world = (x: number, y: number) =>
    [(x - view.ox) / view.k, (y - view.oy) / view.k] as const;
  const [minX, minY] = world(inner.x, inner.y);
  const [maxX, maxY] = world(right, bottom);

  const columns = rulerStep(64 * view.k, 36);
  for (const [barY, textY, py] of [
    [inner.y - bar, inner.y - (margin + bar) / 2, minY],
    [bottom, bottom + (margin + bar) / 2, maxY],
  ] as const) {
    for (const m of columnMarks(py, minX, maxX, columns)) {
      const a = Math.max(inner.x, view.ox + m.from * view.k);
      const b = Math.min(right, view.ox + m.to * view.k);
      if (b <= a) continue;
      field(ctx, theme, { x: a, y: barY, width: b - a, height: bar }, m.odd);
      const x = view.ox + m.mid * view.k;
      if (x < inner.x + 12 || x > right - 12) continue;
      ctx.fillStyle = theme.ink;
      ctx.fillText(String(m.value), x, textY);
    }
  }

  const rows = rulerStep(48 * view.k, 18);
  for (const m of rowMarks(minY, maxY, rows)) {
    const a = Math.max(inner.y, view.oy + m.from * view.k);
    const b = Math.min(bottom, view.oy + m.to * view.k);
    if (b <= a) continue;
    const y = view.oy + m.mid * view.k;
    for (const [barX, textX] of [
      [inner.x - bar, inner.x - (margin + bar) / 2],
      [right, right + (margin + bar) / 2],
    ] as const) {
      field(ctx, theme, { x: barX, y: a, width: bar, height: b - a }, m.odd);
      if (y < inner.y + 8 || y > bottom - 8) continue;
      ctx.fillStyle = theme.ink;
      ctx.fillText(String(m.value), textX, y, margin - bar - 2);
    }
  }

  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(
    inner.x - bar,
    inner.y - bar,
    inner.width + 2 * bar,
    inner.height + 2 * bar,
  );
  ctx.restore();
}

export interface Cartouche {
  title: string;
  subtitle: string;
}

export interface CartouchePlace extends Rect {
  /** size factor of lettering and ornaments */
  f: number;
  /** hexes on the scale bar and the width of one on the canvas */
  hexes: number;
  hexPx: number;
}

/**
 * The corner of the map that hides the least: land counts far more than sea.
 * Nothing when the picture is too small to carry a cartouche at all.
 */
export function placeCartouche(
  map: { width: number; height: number },
  hexPx: number,
  cells: readonly { x: number; y: number; land: boolean }[],
): CartouchePlace | undefined {
  const f = Math.min(4, Math.max(0.7, Math.min(map.width, map.height) / 800));
  const hexes =
    [100, 50, 20, 10, 5, 2].find((n) => n * hexPx <= 340 * Math.max(1, f)) ?? 1;
  const width = Math.max(290 * f, hexes * hexPx + 60 * f);
  const height = 180 * f;
  const pad = 22 * f;
  if (map.width < width + 2 * pad || map.height < height + 2 * pad) return;

  // a hex counts as hidden when any part of it lies under the plate
  const half = hexPx / 2;
  let best: CartouchePlace | undefined;
  let least = Number.POSITIVE_INFINITY;
  for (const y of [pad, map.height - pad - height])
    for (const x of [pad, map.width - pad - width]) {
      let hidden = 0;
      for (const c of cells)
        if (
          c.x > x - half &&
          c.x < x + width + half &&
          c.y > y - half &&
          c.y < y + height + half
        )
          hidden += c.land ? 100 : 1;
      if (hidden < least) {
        least = hidden;
        best = { x, y, width, height, f, hexes, hexPx };
      }
    }
  return best;
}

export function drawCartouche(
  ctx: Ctx,
  theme: FrameTheme,
  place: CartouchePlace,
  { title, subtitle }: Cartouche,
): void {
  const { x, y, width, height, f, hexes, hexPx } = place;
  /** a plate with notched corners */
  const plate = (inset: number): void => {
    const [l, t] = [x + inset, y + inset];
    const [r, b] = [x + width - inset, y + height - inset];
    const n = 16 * f;
    ctx.beginPath();
    ctx.moveTo(l + n, t);
    ctx.lineTo(r - n, t);
    ctx.quadraticCurveTo(r - n, t + n, r, t + n);
    ctx.lineTo(r, b - n);
    ctx.quadraticCurveTo(r - n, b - n, r - n, b);
    ctx.lineTo(l + n, b);
    ctx.quadraticCurveTo(l + n, b - n, l, b - n);
    ctx.lineTo(l, t + n);
    ctx.quadraticCurveTo(l + n, t + n, l + n, t);
    ctx.closePath();
  };
  const mid = x + width / 2;
  ctx.save();
  plate(0);
  ctx.fillStyle = theme.paper;
  ctx.fill();
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = 2.5 * f;
  ctx.stroke();
  plate(7 * f);
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = f;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.ink;
  ctx.font = `italic 600 ${34 * f}px ${theme.font}`;
  ctx.fillText(title, mid, y + 48 * f, width - 40 * f);
  ctx.font = `${16 * f}px ${theme.font}`;
  ctx.fillText(subtitle, mid, y + 82 * f, width - 40 * f);

  const rule = y + 104 * f;
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 1.2 * f;
  ctx.beginPath();
  ctx.moveTo(mid - 70 * f, rule);
  ctx.lineTo(mid + 70 * f, rule);
  ctx.stroke();
  ctx.fillStyle = theme.accent;
  ctx.beginPath();
  ctx.moveTo(mid, rule - 6 * f);
  ctx.lineTo(mid + 6 * f, rule);
  ctx.lineTo(mid, rule + 6 * f);
  ctx.lineTo(mid - 6 * f, rule);
  ctx.fill();

  // scale bar: one field per hex, but never more than five fields
  const fields = Math.min(hexes, 5);
  const unit = (hexes * hexPx) / fields;
  const left = mid - (hexes * hexPx) / 2;
  const top = y + 130 * f;
  for (let i = 0; i < fields; i++)
    field(
      ctx,
      theme,
      { x: left + i * unit, y: top, width: unit, height: 9 * f },
      i % 2 === 0,
    );
  ctx.fillStyle = theme.ink;
  ctx.font = `${13 * f}px ${UI_FONT}`;
  for (let i = 0; i <= fields; i++)
    ctx.fillText(String((i * hexes) / fields), left + i * unit, top + 22 * f);
  ctx.restore();
}
