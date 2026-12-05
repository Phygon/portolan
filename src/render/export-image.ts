import { type Region, TERRAIN_COLORS } from '../model.ts';
import { type Bounds, CELL_W, cellCenter, HEX_TILE_VERTICES } from './hex.ts';
import type { IslandMap } from './islands.ts';
import { buildRows, createCanvas } from './map-view.ts';
import { pickBucket, type TerrainSprites } from './sprites.ts';

/**
 * Still images of the map: one paint of a chosen window at a chosen size, into a
 * canvas that is then handed out as a PNG.
 *
 * This is deliberately not `MapView.draw()`. That path is built for pan and zoom —
 * chunk caches, a coarse overview bake, a device-pixel transform — and a file
 * needs none of it: it is a single bake at a fixed scale, like the overview bake
 * but at the resolution the file asked for. The shared parts are the primitives
 * (`hex.ts`, `islands.ts`, `sprites.ts`), so the exported map is the map on screen.
 */

/** A 2d context of either canvas kind: a file export may use an OffscreenCanvas. */
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** 25 Mpx is about 100 MB of canvas: the biggest file the browser paints without choking. */
export const EXPORT_MAX_PIXELS = 25_000_000;
export const EXPORT_MAX_SIDE = 12_000;
/** Terrain tiles are 64 px art, so one world pixel per canvas pixel is their native size. */
export const NATIVE_HEX_PX = 64;
/** Ocean around a single island, in hex rings. */
export const ISLAND_RINGS = 3;
/** Below this an exported hex cannot hold a readable tile or name. */
const TILE_MIN_PX = 12;
const LABEL_MIN_PX = 32;
const MAX_LABELS = 4000;

/** The window to paint, in world pixels, and the scale that fits it in the budget. */
export interface ExportWindow {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** canvas pixels per world pixel */
  k: number;
  width: number;
  height: number;
  /** width of one hex box on the canvas */
  hexPx: number;
}

/**
 * Fit a window into the pixel budget. `hexPx` is the wish (canvas pixels per hex);
 * a big window gets shrunk to the budget instead, and nothing is ever magnified
 * past the art's own size.
 */
export function exportWindow(
  bounds: Bounds,
  options: {
    hexPx?: number;
    rings?: number;
    maxPixels?: number;
    maxSide?: number;
  } = {},
): ExportWindow {
  const rings = options.rings ?? 0;
  const pad = rings * CELL_W;
  const minX = bounds.minX - pad;
  const minY = bounds.minY - pad;
  const maxX = bounds.maxX + pad;
  const maxY = bounds.maxY + pad;

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const maxPixels = options.maxPixels ?? EXPORT_MAX_PIXELS;
  const maxSide = options.maxSide ?? EXPORT_MAX_SIDE;

  const byArea = Math.sqrt(maxPixels / (spanX * spanY));
  const bySide = maxSide / Math.max(spanX, spanY);
  const wanted =
    options.hexPx === undefined ? Infinity : options.hexPx / CELL_W;
  let k = Math.min(wanted, byArea, bySide, 1);

  let width = Math.max(1, Math.ceil(spanX * k));
  let height = Math.max(1, Math.ceil(spanY * k));
  // Rounding each side up can land a few pixels over the budget, so back off until
  // the canvas that is actually painted is the one that was promised.
  for (let guard = 0; guard < 4; guard++) {
    if (width * height <= maxPixels && width <= maxSide && height <= maxSide)
      break;
    k *=
      Math.min(
        maxPixels / (width * height),
        maxSide / width,
        maxSide / height,
      ) * 0.9999;
    width = Math.max(1, Math.ceil(spanX * k));
    height = Math.max(1, Math.ceil(spanY * k));
  }
  return { minX, minY, maxX, maxY, k, width, height, hexPx: CELL_W * k };
}

export interface ExportRequest {
  /** regions of the plane being exported */
  regions: Region[];
  islands: IslandMap;
  window: ExportWindow;
  sprites: TerrainSprites | null;
  /** the Terrain-Bilder toggle: without it the export is flat colours */
  tiles: boolean;
  islandNames: boolean;
  background?: string;
}

/** Paint the window. Returns nothing if the browser cannot give a canvas. */
export function renderExport(
  request: ExportRequest,
): OffscreenCanvas | HTMLCanvasElement | undefined {
  const {
    regions,
    islands,
    window: box,
    sprites,
    tiles,
    islandNames,
  } = request;
  const canvas = createCanvas(box.width, box.height);
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return undefined;

  const { k, minX, minY } = box;

  ctx.fillStyle = request.background ?? '#12161c';
  ctx.fillRect(0, 0, box.width, box.height);

  const useTiles = tiles && sprites !== null && box.hexPx >= TILE_MIN_PX;
  const bucket = pickBucket(box.hexPx);
  const hexPx = box.hexPx; // one tile box: 64 world px, square, rows overlapping by 16 px
  const flatStroke = Math.max(0.4, k);

  for (const row of rowsInWindow(buildRows(regions), box, hexPx)) {
    const py = (row.py - minY) * k;
    for (const region of row.cells) {
      const px = (region.x * CELL_W + region.y * (CELL_W / 2) - minX) * k;
      if (px > box.width + hexPx || px + hexPx < 0) continue;

      if (useTiles && sprites) {
        const sprite = sprites.bitmap(region.terrain, bucket);
        if (sprite) {
          ctx.drawImage(sprite, px, py, hexPx, hexPx);
          continue;
        }
      }

      // Flat: the exact-tiling hexagon, so the file shows hexes and not the
      // 64x48 boxes the tiles are drawn into.
      ctx.fillStyle = TERRAIN_COLORS[region.terrain];
      ctx.beginPath();
      const [first, ...rest] = HEX_TILE_VERTICES;
      ctx.moveTo(px + first![0] * k, py + first![1] * k);
      for (const [dx, dy] of rest) ctx.lineTo(px + dx * k, py + dy * k);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = flatStroke;
      ctx.strokeStyle = 'rgba(0,0,0,0.3)';
      ctx.stroke();
    }
  }

  if (box.hexPx >= LABEL_MIN_PX) drawRegionNames(ctx, regions, box);
  if (islandNames) drawIslandNames(ctx, islands, box);

  return canvas;
}

/**
 * The rows of the plane a window shows. `buildRows` returns them in screen order,
 * top row first, so the rows above the window come before it (skip those) and the
 * rows below it come after it (stop there). Getting the two the wrong way round
 * ends the walk before the first row of the window was ever painted, which is an
 * empty map with only its outline and its names on it.
 */
export function rowsInWindow<T extends { py: number }>(
  rows: readonly T[],
  box: ExportWindow,
  hexPx: number,
): T[] {
  const visible: T[] = [];
  for (const row of rows) {
    // Canvas space: `renderExport` places the row at `(row.py - box.minY) * k`,
    // so the same transform decides what is inside the window.
    const rowY = (row.py - box.minY) * box.k;
    if (rowY > box.height + hexPx) break;
    if (rowY + hexPx < 0) continue;
    visible.push(row);
  }
  return visible;
}

function drawRegionNames(ctx: Ctx, regions: Region[], box: ExportWindow): void {
  // Same rule as on screen: the map view draws `11 / max(1, sqrt(scale))` world
  // px under a `scale` transform, so the apparent size is 11·scale CSS px below
  // zoom 1 and 11·sqrt(scale) above it. Here scale === box.k.
  const size = 11 * (box.k < 1 ? box.k : Math.sqrt(box.k));
  ctx.font = `${size}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic'; // baseline anchors, like on screen and in csmap
  ctx.fillStyle = 'rgba(12,14,18,0.85)';
  const m = ctx.measureText('Mg');
  const h =
    (m.fontBoundingBoxAscent ?? size * 0.8) +
    (m.fontBoundingBoxDescent ?? size * 0.2);

  let drawn = 0;
  for (const region of regions) {
    const { px, py } = cellCenter(region.x, region.y);
    const sx = (px - box.minX) * box.k;
    const sy = (py - box.minY) * box.k;
    if (sx < 0 || sx > box.width || sy < 0 || sy > box.height) continue;
    // Same two-line rule as on screen: baselines h apart (csmap's font height),
    // name at −h/6, coords at +5h/6, a lone line at +h/3.
    const coords = `${region.x}:${region.y}`;
    if (region.name) {
      ctx.fillText(region.name, sx, sy - h / 6);
      ctx.fillText(coords, sx, sy + (h * 5) / 6);
    } else {
      ctx.fillText(coords, sx, sy + h / 3);
    }
    if (++drawn >= MAX_LABELS) break;
  }
}

/** Same rule as on screen: the name sizes with the landmass, not with the file. */
function drawIslandNames(
  ctx: Ctx,
  islands: IslandMap,
  box: ExportWindow,
): void {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let drawn = 0;
  for (const label of islands.labels) {
    const sx = (label.x - box.minX) * box.k;
    const sy = (label.y - box.minY) * box.k;
    if (sx < 0 || sx > box.width || sy < 0 || sy > box.height) continue;

    const w = label.width * box.k;
    const h = label.height * box.k;
    const size = Math.max(10, Math.min(24, Math.min(w, h) / 6));
    ctx.font = `600 ${size}px system-ui, sans-serif`;
    ctx.lineWidth = Math.max(2, size / 5);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(12,14,18,0.8)';
    ctx.strokeText(label.name, sx, sy);
    ctx.fillStyle = '#f4ead6';
    ctx.fillText(label.name, sx, sy);
    if (++drawn >= 400) break;
  }
}

export async function canvasBlob(
  canvas: OffscreenCanvas | HTMLCanvasElement,
  type = 'image/png',
): Promise<Blob | undefined> {
  if (typeof canvas !== 'undefined' && 'convertToBlob' in canvas) {
    return canvas.convertToBlob({ type });
  }
  return new Promise((resolve) => {
    (canvas as HTMLCanvasElement).toBlob(
      (blob) => resolve(blob ?? undefined),
      type,
    );
  });
}
