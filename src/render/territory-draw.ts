/**
 * Drawing of the territories and their legend (DESIGN.md §16), shared by the
 * map view and the PNG export.
 */

import { cellToPixel, HEX_VERTICES, NEIGHBOUR_EDGES } from './hex.ts';
import { CHART_FONT } from './map-style.ts';
import type { TerritoryGroup, TerritoryMode } from './territory.ts';
import { type ZoneColorId, zoneColor, zoneOutline, zoneRgba } from './zones.ts';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface TerritoryArea {
  group: TerritoryGroup;
  /** one colour, or the partners' for stripes */
  colors: ZoneColorId[];
  /** world box around the cells: minX, minY, maxX, maxY */
  box: [number, number, number, number];
  fill: Path2D;
  edge: Path2D;
}

export interface TerritoryLayer {
  mode: TerritoryMode;
  areas: TerritoryArea[];
}

export function territoryArea(
  group: TerritoryGroup,
  cells: readonly [number, number][],
  colors: ZoneColorId[],
): TerritoryArea {
  const fill = new Path2D();
  const box: TerritoryArea['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of cells) {
    const { px, py } = cellToPixel(x, y);
    HEX_VERTICES.forEach(([vx, vy], i) => {
      box[0] = Math.min(box[0], px + vx);
      box[1] = Math.min(box[1], py + vy);
      box[2] = Math.max(box[2], px + vx);
      box[3] = Math.max(box[3], py + vy);
      if (i) fill.lineTo(px + vx, py + vy);
      else fill.moveTo(px + vx, py + vy);
    });
    fill.closePath();
  }
  const edge = new Path2D();
  for (const { x, y, edge: k } of zoneOutline(cells)) {
    const { px, py } = cellToPixel(x, y);
    const [a, b] = NEIGHBOUR_EDGES[k]!;
    edge.moveTo(px + HEX_VERTICES[a]![0], py + HEX_VERTICES[a]![1]);
    edge.lineTo(px + HEX_VERTICES[b]![0], py + HEX_VERTICES[b]![1]);
  }
  return { group, colors, box, fill, edge };
}

/** Width of a stripe along x + y, in world px. */
const STRIPE = 32;

/**
 * Diagonal bands over a box: every `count`th one, from `index` on. They are
 * anchored at the origin, so neighbouring areas continue each other.
 */
function stripes(
  [minX, minY, maxX, maxY]: TerritoryArea['box'],
  index: number,
  count: number,
  width: number,
): Path2D {
  const path = new Path2D();
  const period = width * count;
  const first = Math.floor((minX + minY) / period) * period + index * width;
  for (let s = first; s < maxX + maxY; s += period) {
    path.moveTo(s - minY, minY);
    path.lineTo(s + width - minY, minY);
    path.lineTo(s + width - maxY, maxY);
    path.lineTo(s - maxY, maxY);
    path.closePath();
  }
  return path;
}

/** Widths (world px, half of it inside) and strength of the hand-washed rim. */
const RIM = [
  [72, 0.2],
  [42, 0.25],
  [20, 0.42],
] as const;

/** Paint in world coordinates; `scale` is the screen or file px per world px. */
export function drawTerritories(
  ctx: Ctx,
  layer: TerritoryLayer,
  scale: number,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // the rim reaches beyond the cells
  const pad = RIM[0][0];
  for (const { colors, box, fill, edge } of layer.areas) {
    const width = Math.max(STRIPE, 8 / scale);
    colors.forEach((color, i) => {
      const { hex } = zoneColor(color);
      ctx.save();
      if (colors.length > 1) {
        const [minX, minY, maxX, maxY] = box;
        const wide: TerritoryArea['box'] = [
          minX - pad,
          minY - pad,
          maxX + pad,
          maxY + pad,
        ];
        ctx.clip(stripes(wide, i, colors.length, width));
      }
      ctx.save();
      if (layer.mode === 'fill') {
        ctx.fillStyle = zoneRgba(hex, 0.36);
        ctx.fill(fill);
      } else {
        ctx.clip(fill);
        for (const [rim, alpha] of RIM) {
          ctx.strokeStyle = zoneRgba(hex, alpha);
          ctx.lineWidth = rim;
          ctx.stroke(edge);
        }
      }
      ctx.restore();
      ctx.strokeStyle = zoneRgba(hex, 0.95);
      ctx.lineWidth = Math.max(3, 1.5 / scale);
      ctx.stroke(edge);
      ctx.restore();
    });
  }
  ctx.restore();
}

const ROW = 20;
const PAD = 9;
const SWATCH = 18;

/** The box of the legend, in px at size 1. */
export function legendSize(
  ctx: Ctx,
  groups: readonly TerritoryGroup[],
): { width: number; height: number } {
  ctx.save();
  ctx.font = `13px ${CHART_FONT}`;
  const text = Math.max(0, ...groups.map((g) => ctx.measureText(g.name).width));
  ctx.restore();
  return {
    width: Math.ceil(text) + SWATCH + 3 * PAD,
    height: groups.length * ROW + PAD,
  };
}

/** A parchment plate naming the colours, at (x, y) in the current transform. */
export function drawLegend(
  ctx: Ctx,
  areas: readonly Pick<TerritoryArea, 'group' | 'colors'>[],
  x: number,
  y: number,
  size = 1,
): void {
  const { width, height } = legendSize(
    ctx,
    areas.map((a) => a.group),
  );
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.fillStyle = '#e8d9b0';
  ctx.strokeStyle = '#4a3018';
  ctx.lineWidth = 1.5;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeRect(0, 0, width, height);
  ctx.font = `13px ${CHART_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  areas.forEach(({ group, colors }, i) => {
    const mid = PAD / 2 + i * ROW + ROW / 2;
    const part = SWATCH / colors.length;
    colors.forEach((color, n) => {
      ctx.fillStyle = zoneColor(color).hex;
      ctx.fillRect(PAD + n * part, mid - 6, part, 12);
    });
    ctx.strokeRect(PAD, mid - 6, SWATCH, 12);
    ctx.fillStyle = '#3a2410';
    ctx.fillText(group.name, SWATCH + 2 * PAD, mid);
  });
  ctx.restore();
}
