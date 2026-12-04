import { TERRAIN_COLORS, type Region } from '../model.ts';
import {
  cellId,
  landmassEdges,
  resolveIslands,
  type IslandMap,
  type IslandRenames,
  type Landmass,
} from './islands.ts';
import {
  boundsOf,
  cellToPixel,
  CELL_W,
  HEX_TILE_VERTICES,
  HEX_VERTICES,
  pixelToCell,
  ROW_STEP_Y,
  type Bounds,
} from './hex.ts';
import { pickBucket, type TerrainSprites } from './sprites.ts';

// A whole Eressea map is roughly 525 x 650 cells (~54,000 x 31,000 world px),
// so fitting it into a laptop window needs a scale around 0.02.
const MIN_SCALE = 0.01;
const MAX_SCALE = 8;
const LABEL_SCALE = 0.5;
const MAX_LABELS = 4000;
// Below this a hex is a dozen device pixels wide: terrain tiles would be an
// unreadable smear and a landmass outline costs a 37k-edge stroke nobody sees.
const DETAIL_MIN_PX = 12;
/** Below this on-screen hex size the tiles are baked into chunks instead of drawn per hex. */
const CHUNK_MAX_PX = 64;
const CHUNK_CACHE_LIMIT = 24;
const CHUNK_MAX_AREA = 600_000;
// Overview paint: one coarse bake of the whole plane, blitted instead of
// re-painting 148k hexes. 2048 px on the long side is ~17 MB and about 4 px per
// hex on a whole Eressea map, which is what a fitted map needs.
const BASE_MAX_PX = 2048; // longest side of the overview bake
const BASE_MAX_AREA = 4_000_000; // and its total pixels (about 16 MB)
const BASE_UPSCALE = 2.5; // how much the overview bake may be scaled up before hexes are re-baked per chunk

function hexOutline(path: Path2D, px: number, py: number): Path2D {
  const [first, ...rest] = HEX_VERTICES;
  path.moveTo(px + first![0], py + first![1]);
  for (const [dx, dy] of rest) path.lineTo(px + dx, py + dy);
  path.closePath();
  return path;
}

/** Regions grouped into hex rows, screen top first, each row ordered by x. */
function buildRows(regions: Region[]): { y: number; baseX: number; py: number; cells: Region[] }[] {
  const rows = new Map<number, Region[]>();
  for (const region of regions) {
    const row = rows.get(region.y);
    if (row) row.push(region);
    else rows.set(region.y, [region]);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([y, cells]) => {
      cells.sort((a, b) => a.x - b.x);
      const { px, py } = cellToPixel(0, y);
      return { y, baseX: px, py, cells };
    });
}

const MAX_ISLAND_LABELS = 400;
const HIGHLIGHT_CACHE = 64;

/**
 * Hex rows and columns baked into one chunk canvas. Chunks stay around 512x256
 * device pixels: small enough to bake cheaply, big enough that a screen is a
 * couple of dozen blits.
 */
export function chunkShape(tilePx: number): { rows: number; cols: number } {
  const k = tilePx / CELL_W; // world px -> device px
  // A chunk is a block of hexes, not a fixed number of canvas pixels: at whole-map
  // scale a screenful must be a handful of chunks, or the cache thrashes and every
  // frame re-bakes the map. Shrink the block only to stay inside the memory budget.
  // Shrink the block until the canvas it bakes to fits the memory budget, using
  // the same extent bakeChunk measures, so a block is never rejected there and
  // falls back to drawing every hex on its own.
  const extent = (rows: number, cols: number): number =>
    (CELL_W * cols + (CELL_W / 2) * rows + CELL_W) * k * (ROW_STEP_Y * rows + CELL_W) * k;
  let rows = 48;
  let cols = 96;
  while (rows > 4 && cols > 4 && extent(rows, cols) > CHUNK_MAX_AREA) {
    rows = Math.max(4, Math.floor(rows * 0.9));
    cols = Math.max(4, Math.floor(cols * 0.9));
  }
  return { rows, cols };
}

/** Whole-plane overview bake, in world px of its own coarse scale k. */
interface Base {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  k: number;
  minWx: number;
  minWy: number;
  maxWx: number;
  maxWy: number;
}

interface Chunk {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  minPx: number;
  minPy: number;
  maxPx: number;
  maxPy: number;
}

function createCanvas(width: number, height: number): OffscreenCanvas | HTMLCanvasElement | undefined {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export type HoverListener = (region: Region | null, cell: { x: number; y: number }) => void;
export type SelectListener = (region: Region | null) => void;
/** where the map is looking: which plane, how far in, and what part of it is on screen */
export type Viewport = { plane: number; scale: number; offsetX: number; offsetY: number };

/** Canvas renderer for the terrain-only hex map, with pan/zoom and hit testing. */
export class MapView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private regions: Region[] = [];
  private byCell = new Map<string, Region>();
  private plane = 0;
  private bounds: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  private dragging = false;
  private dragged = false;
  private lastX = 0;
  private lastY = 0;

  onHover: HoverListener | null = null;
  onSelect: SelectListener | null = null;
  /** fired when the user pans, zooms or fits, so the app can remember the view */
  onView: ((viewport: Viewport) => void) | null = null;

  /** csmapfx shows island names at any zoom (Shift-F5 there); this is its switch. */
  showIslands = true;

  /** Off turns the hover/click island marking off; names and the status line stay. */
  showHighlight = true;

  /** csmapfx region graphics per terrain; null keeps the flat terrain colours. */
  sprites: TerrainSprites | null = null;
  showSprites = true;

  /** names typed in the sidebar, keyed by `islandKey()`; they outrank the report's tags */
  renames: IslandRenames = new Map();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d context unavailable');
    this.ctx = ctx;

    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointerleave', () => {
      this.hoverId = undefined;
      this.draw();
      if (this.onHover) this.onHover(null, { x: 0, y: 0 });
    });
  }

  setData(regions: Region[], plane: number): void {
    this.plane = plane;
    this.regions = regions.filter((r) => r.plane === plane);
    this.byCell = new Map();
    for (const r of this.regions) this.byCell.set(`${r.x},${r.y},${r.plane}`, r);
    this.bounds = boundsOf(this.regions);
    this.rows = buildRows(this.regions);
    this.rowIndex = new Map(this.rows.map((row) => [row.y, row.cells]));
    this.islands = resolveIslands(this.regions, this.renames);
    // Baked paint belongs to a plane: drop it when the plane changes.
    this.chunks.clear();
    this.base = null;
    this.highlights.clear();
    this.hoverId = undefined;
    this.fit();
  }

  /**
   * Rows of the current plane, top of the screen first. Terrain tiles are 64 px
   * tall on a 48 px row step, so each tile reaches into the row below it: drawing
   * in this order is what makes the nearer row overpaint the farther one, like in
   * csmapfx.
   */
  private rows: { y: number; baseX: number; py: number; cells: Region[] }[] = [];
  private rowIndex = new Map<number, Region[]>();
  private chunks = new Map<string, Chunk>();
  private base: Base | null = null;

  /** landmass this cell belongs to (sea and firewall cells have none) */
  islandAt(region: Region | null): Landmass | undefined {
    return region ? this.islands.islandAt(region.x, region.y) : undefined;
  }

  /** name of the island this cell belongs to, after the `Insel` flood */
  islandNameAt(region: Region | null): string | undefined {
    return this.islandAt(region)?.name;
  }

  /**
   * Swap in typed-in island names without re-indexing the plane. Landmass ids and
   * their outlines do not depend on names, so the highlight cache stays valid.
   */
  setIslandNames(renames: IslandRenames): void {
    this.renames = renames;
    this.islands = resolveIslands(this.regions, renames);
    this.draw();
  }

  get viewport(): Viewport {
    return { plane: this.plane, scale: this.scale, offsetX: this.offsetX, offsetY: this.offsetY };
  }

  /**
   * Put the view back where it was: the same zoom, the same part of the plane.
   * Values come from storage, so the scale goes through the same clamp the wheel
   * is under and anything unusable is ignored.
   */
  setView(view: { scale: number; offsetX: number; offsetY: number }): void {
    if (!Number.isFinite(view.scale) || view.scale <= 0) return;
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale));
    if (Number.isFinite(view.offsetX)) this.offsetX = view.offsetX;
    if (Number.isFinite(view.offsetY)) this.offsetY = view.offsetY;
    this.draw();
  }

  private notifyView(): void {
    if (this.onView) this.onView(this.viewport);
  }

  fit(): void {
    const { minX, minY, maxX, maxY } = this.bounds;
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.min(cw / w, ch / h) * 0.97));
    this.offsetX = (cw - (minX + maxX) * this.scale) / 2;
    this.offsetY = (ch - (minY + maxY) * this.scale) / 2;
    this.draw();
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.draw();
  }

  private keyOf(x: number, y: number): string {
    return `${x},${y},${this.plane}`;
  }

  private toWorld(clientX: number, clientY: number): { px: number; py: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      px: (clientX - rect.left - this.offsetX) / this.scale,
      py: (clientY - rect.top - this.offsetY) / this.scale,
    };
  }

  pick(clientX: number, clientY: number): Region | null {
    const { px, py } = this.toWorld(clientX, clientY);
    const { x, y } = pixelToCell(px, py);
    return this.byCell.get(this.keyOf(x, y)) ?? null;
  }

  draw(): void {
    const { ctx, canvas } = this;
    const dpr = canvas.width / Math.max(1, canvas.clientWidth);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const viewMinX = -this.offsetX / this.scale;
    const viewMinY = -this.offsetY / this.scale;
    const viewMaxX = viewMinX + canvas.clientWidth / this.scale;
    const viewMaxY = viewMinY + canvas.clientHeight / this.scale;

    const tilePx = CELL_W * this.scale * dpr;
    const detailed = tilePx >= DETAIL_MIN_PX;
    const sprites = this.showSprites ? this.sprites : null;
    const base = tilePx < DETAIL_MIN_PX ? this.ensureBase() : null;

    if (base && this.scale * dpr <= base.k * BASE_UPSCALE) this.drawBase(base, dpr, viewMinX, viewMinY, viewMaxX, viewMaxY);
    else this.drawSprites(sprites, dpr, tilePx, detailed, viewMinX, viewMinY, viewMaxX, viewMaxY);

    ctx.setTransform(dpr * this.scale, 0, 0, dpr * this.scale, dpr * this.offsetX, dpr * this.offsetY);

    // Island marking is only the coastline, and only where it can be seen.
    if (this.showHighlight) this.drawHighlight();

    if (this.scale >= LABEL_SCALE) {
      const size = 11 / Math.max(1, Math.sqrt(this.scale));
      ctx.font = `${size}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(12,14,18,0.85)';
      let drawn = 0;
      for (const region of this.regions) {
        if (!region.name) continue;
        const { px, py } = cellToPixel(region.x, region.y);
        if (px + 64 < viewMinX || px > viewMaxX || py + 64 < viewMinY || py > viewMaxY) continue;
        ctx.fillText(region.name, px + 32, py + 32);
        if (++drawn >= MAX_LABELS) break;
      }
    }

    const marked = this.selectedRegion;
    if (marked) {
      const { px, py } = cellToPixel(marked.x, marked.y);
      const path = hexOutline(new Path2D(), px, py);
      ctx.lineWidth = 3 / this.scale;
      ctx.strokeStyle = '#f5f7fa';
      ctx.stroke(path);
    }

    this.drawIslandNames(dpr);
  }

  /**
   * Whole-plane overview bake: every hex filled and outlined once into one small
   * offscreen canvas, then shown as a single scaled blit. Panning and zooming at
   * whole-map scale is a transform change with no per-hex work at all.
   *
   * Grouped paths are not an option here: Chrome builds Path2D quadratically,
   * 8000 hexes take 0.6 s and 148k hexes never finish. One path per hex is
   * linear (~3.5 us), so a whole map costs about half a second, once.
   */
  private ensureBase(): Base | null {
    if (this.base) return this.base;
    const { bounds, regions } = this;
    if (regions.length === 0) return null;

    // boundsOf already returns world pixel bounds including the hex extent.
    const {minWx, minWy, maxWx, maxWy} = {minWx: bounds.minX, minWy: bounds.minY, maxWx: bounds.maxX, maxWy: bounds.maxY};
    const spanX = maxWx - minWx;
    const spanY = maxWy - minWy;
    // Bake about one pixel per world pixel capped by what a screen and the memory
    // budget hold. A fixed "8 px per hex" cap used to bake a small map at a tenth
    // of the screen size, and the blit then upscaled it: blurry hexagons with dark
    // seams, which read as regions that are not hex cells.
    const k = Math.min(1, BASE_MAX_PX / Math.max(spanX, spanY), Math.sqrt(BASE_MAX_AREA / (spanX * spanY)));

    const canvas = createCanvas(Math.ceil((maxWx - minWx) * k), Math.ceil((maxWy - minWy) * k));
    const bctx = canvas?.getContext('2d');
    if (!canvas || !bctx) return null;

    const hex = (region: Region): void => {
      const {px, py} = cellToPixel(region.x, region.y);
      const ox = (px - minWx) * k;
      const oy = (py - minWy) * k;
      bctx.beginPath();
      const [first, ...rest] = HEX_TILE_VERTICES;
      bctx.moveTo(ox + first![0] * k, oy + first![1] * k);
      for (const [dx, dy] of rest) bctx.lineTo(ox + dx * k, oy + dy * k);
      bctx.closePath();
    };

    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.lineWidth = Math.max(0.4, k);
    bctx.strokeStyle = 'rgba(0,0,0,0.35)';
    // Fill and stroke on the same path: building each hex path costs more than
    // the paint, and a neighbour strokes the shared edge anyway.
    for (const [terrain, color] of Object.entries(TERRAIN_COLORS)) {
      bctx.fillStyle = color;
      for (const region of regions) {
        if (region.terrain !== terrain) continue;
        hex(region);
        bctx.fill();
        bctx.stroke();
      }
    }

    this.base = {canvas, k, minWx, minWy, maxWx, maxWy};
    return this.base;
  }

  private drawBase(base: Base, dpr: number, viewMinX: number, viewMinY: number, viewMaxX: number, viewMaxY: number): void {
    const { ctx } = this;
    const srcX = Math.max(0, (viewMinX - base.minWx) * base.k);
    const srcY = Math.max(0, (viewMinY - base.minWy) * base.k);
    const srcR = Math.min(base.canvas.width, (viewMaxX - base.minWx) * base.k);
    const srcB = Math.min(base.canvas.height, (viewMaxY - base.minWy) * base.k);
    if (srcR <= srcX || srcB <= srcY) return;

    // Destination in CSS px under the dpr transform: the canvas is dpr times
    // bigger in device px, so a blit placed at raw CSS numbers would land in the
    // top-left corner at half the size.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(
      base.canvas,
      srcX,
      srcY,
      srcR - srcX,
      srcB - srcY,
      this.offsetX + (srcX / base.k + base.minWx) * this.scale,
      this.offsetY + (srcY / base.k + base.minWy) * this.scale,
      (srcR - srcX) / base.k * this.scale,
      (srcB - srcY) / base.k * this.scale,
    );
  }

  /**
   * csmapfx region graphics: the 64x64 tile of the terrain, drawn into the same
   * box the hexagon fills. Only visible cells.
   *
   * Measured on a 148k-hex report (1976x1438 device px): one drawImage per hex
   * costs ~7 us, so ~4800 tiles at 27 px take 30-45 ms, whether the source is a
   * scaled bitmap or a pre-scaled one -- the cost is the number of calls. The
   * same screen baked into 512x256 chunk canvases and blitted is 0.1 ms, so
   * small tiles go through the chunk cache and only large ones are drawn per
   * hex, where few of them are on screen.
   */
  private drawSprites(
    sprites: TerrainSprites | null,
    dpr: number,
    tilePx: number,
    detailed: boolean,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    if (tilePx < CHUNK_MAX_PX) {
      this.drawChunks(sprites, dpr, tilePx, detailed, viewMinX, viewMinY, viewMaxX, viewMaxY);
      return;
    }
    if (!sprites) {
      this.drawFlatHexes(tilePx, dpr, viewMinX, viewMinY, viewMaxX, viewMaxY);
      return;
    }

    const { ctx } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const row of this.rows) {
      if (row.py > viewMaxY) break; // rows come in screen order, so this is the end
      if (row.py + CELL_W < viewMinY) continue;
      for (const region of row.cells) {
        const px = row.baseX + region.x * CELL_W;
        if (px + CELL_W < viewMinX) continue;
        if (px > viewMaxX) break; // x increases within a row
        this.drawCell(sprites, region, px, row.py, tilePx, dpr);
      }
    }
  }

  /** One region tile, in device pixels, over the whole tile box (spill included). */
  private drawCell(
    sprites: TerrainSprites | null,
    region: Region,
    px: number,
    py: number,
    tilePx: number,
    dpr: number,
  ): void {
    const { ctx } = this;
    const size = tilePx / dpr; // the same box in CSS px
    const sprite = sprites?.bitmap(region.terrain, tilePx);
    const sx = this.offsetX + px * this.scale;
    const sy = this.offsetY + py * this.scale;
    if (sprite) {
      ctx.drawImage(sprite, sx, sy, size, size);
      return;
    }
    // No sprite for this terrain: a hexagon in its own box. A square would sit
    // on a 64x48 grid and read as overlapping cubes.
    ctx.fillStyle = TERRAIN_COLORS[region.terrain];
    this.hexPath(sx, sy, size / CELL_W);
    ctx.fill();
  }

  /** Sprites off and zoomed in: hexes straight onto the canvas, one path each. */
  private drawFlatHexes(
    tilePx: number,
    dpr: number,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    // CSS px per world px (tilePx is a device-px hex), drawn under the dpr
    // transform like every other path here.
    const k = tilePx / CELL_W / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 0.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    for (const row of this.rows) {
      if (row.py > viewMaxY) break;
      if (row.py + CELL_W < viewMinY) continue;
      for (const region of row.cells) {
        const px = row.baseX + region.x * CELL_W;
        if (px + CELL_W < viewMinX) continue;
        if (px > viewMaxX) break;
        ctx.fillStyle = TERRAIN_COLORS[region.terrain];
        this.tilePath(this.offsetX + px * this.scale, this.offsetY + row.py * this.scale, k);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  /**
   * One exact-tiling hexagon in the cell box at (sx, sy), scaled by k. Flat fills
   * use this instead of the 64x64 art hexagon: the strokes then form one grid of
   * shared edges instead of hexagons whose outlines cut into their neighbours.
   */
  private tilePath(sx: number, sy: number, k: number): void {
    const { ctx } = this;
    const [first, ...rest] = HEX_TILE_VERTICES;
    ctx.beginPath();
    ctx.moveTo(sx + first![0] * k, sy + first![1] * k);
    for (const [dx, dy] of rest) ctx.lineTo(sx + dx * k, sy + dy * k);
    ctx.closePath();
  }

  /** One hexagon at screen position (sx, sy), scaled by k (device px per world px). */
  private hexPath(sx: number, sy: number, k: number): void {
    const { ctx } = this;
    const [first, ...rest] = HEX_VERTICES;
    ctx.beginPath();
    ctx.moveTo(sx + first![0] * k, sy + first![1] * k);
    for (const [dx, dy] of rest) ctx.lineTo(sx + dx * k, sy + dy * k);
    ctx.closePath();
  }

  private drawChunks(
    sprites: TerrainSprites | null,
    dpr: number,
    tilePx: number,
    detailed: boolean,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    const bucket = pickBucket(tilePx);
    const shape = chunkShape(bucket);

    // The top of the screen is the largest hex y, so chunk blocks are visited
    // top to bottom and left to right: a chunk lower or further right on the
    // screen overpaints the spill of the chunk above it, which is exactly the
    // order single hexes would have been drawn in.
    const yTop = Math.floor((CELL_W - viewMinY) / ROW_STEP_Y);
    const yBottom = Math.ceil((CELL_W - viewMaxY) / ROW_STEP_Y);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (let cy = Math.floor(yTop / shape.rows); cy >= Math.floor(yBottom / shape.rows); cy--) {
      const cells: Region[] = [];
      for (let y = cy * shape.rows + shape.rows - 1; y >= cy * shape.rows; y--) {
        const row = this.rowIndex.get(y);
        if (row) for (const region of row) cells.push(region);
      }
      if (cells.length === 0) continue;

      const columns = new Map<number, Region[]>();
      for (const region of cells) {
        const cx = Math.floor(region.x / shape.cols);
        const column = columns.get(cx);
        if (column) column.push(region);
        else columns.set(cx, [region]);
      }

      const colSpan = shape.cols * CELL_W;
      const bandMinY = cy * shape.rows;
      const bandMaxY = bandMinY + shape.rows - 1;
      for (const cx of [...columns.keys()].sort((a, b) => a - b)) {
        const column = columns.get(cx)!;

        // Cull before baking: the band covers every hex column of these rows, and
        // baking a band that is off screen is what makes a pan re-bake the map.
        const blockMinX = cx * colSpan + bandMinY * (CELL_W / 2);
        const blockMaxX = (cx + 1) * colSpan - CELL_W + bandMaxY * (CELL_W / 2) + CELL_W;
        if (blockMaxX < viewMinX || blockMinX > viewMaxX) continue;

        const chunk = this.bakeChunk(column, cx, cy, sprites, detailed, bucket);
        if (!chunk) {
          for (const region of column) {
            this.drawCell(
              sprites,
              region,
              region.x * CELL_W + region.y * (CELL_W / 2),
              -region.y * ROW_STEP_Y,
              tilePx,
              dpr,
            );
          }
          continue;
        }
        if (chunk.maxPx < viewMinX || chunk.minPx > viewMaxX) continue;
        ctx.drawImage(
          chunk.canvas,
          this.offsetX + chunk.minPx * this.scale,
          this.offsetY + chunk.minPy * this.scale,
          (chunk.maxPx - chunk.minPx) * this.scale,
          (chunk.maxPy - chunk.minPy) * this.scale,
        );
      }
    }
  }

  /**
   * Bake one block of hexes into its own canvas at the bucket size, or return
   * the cached one. The canvas covers the tiles including their 16 px spill onto
   * the row below, so showing it is one scaled blit and the overlap order is the
   * same as drawing the hexes one by one. Keyed by bucket, so panning reuses it
   * and only a zoom into another bucket costs a re-bake.
   */
  private bakeChunk(
    cells: Region[],
    cx: number,
    cy: number,
    sprites: TerrainSprites | null,
    detailed: boolean,
    bucket: number,
  ): Chunk | undefined {
    const tiles = sprites !== null && detailed;
    const key = `${this.plane}:${tiles ? 'tiles' : 'flat'}:${bucket}:${cx}:${cy}`;
    const cached = this.chunks.get(key);
    if (cached) return cached;

    let minPx = Infinity;
    let minPy = Infinity;
    let maxPx = -Infinity;
    let maxPy = -Infinity;
    for (const region of cells) {
      const px = region.x * CELL_W + region.y * (CELL_W / 2);
      const py = -region.y * ROW_STEP_Y;
      if (px < minPx) minPx = px;
      if (py < minPy) minPy = py;
      if (px > maxPx) maxPx = px;
      if (py > maxPy) maxPy = py;
    }
    maxPx += CELL_W;
    maxPy += CELL_W;

    const k = bucket / CELL_W; // world px -> baked canvas px
    const width = Math.max(1, Math.ceil((maxPx - minPx) * k));
    const height = Math.max(1, Math.ceil((maxPy - minPy) * k));
    if (width * height > CHUNK_MAX_AREA) return undefined;

    const canvas = createCanvas(width, height);
    const bctx = canvas?.getContext('2d');
    if (!canvas || !bctx) return undefined;

    if (tiles && sprites) {
      for (const region of cells) {
        const px = (region.x * CELL_W + region.y * (CELL_W / 2) - minPx) * k;
        const py = (-region.y * ROW_STEP_Y - minPy) * k;
        const sprite = sprites.bitmap(region.terrain, bucket);
        if (sprite) {
          bctx.drawImage(sprite, px, py, bucket, bucket);
          continue;
        }
        // Terrain without a tile (an unmapped name): a coloured hexagon. A
        // fillRect here would sit on the 64x48 grid as an overlapping square.
        bctx.fillStyle = TERRAIN_COLORS[region.terrain];
        bctx.beginPath();
        bctx.moveTo(px, py);
        for (const [dx, dy] of HEX_VERTICES.slice(1)) bctx.lineTo(px + dx * k, py + dy * k);
        bctx.closePath();
        bctx.fill();
      }
    }
    else {
      // Flat bake: one path per hex. Chrome builds paths with many subpaths
      // quadratically, so nothing here is batched into a single path.
      bctx.lineWidth = Math.max(0.6, k);
      bctx.strokeStyle = 'rgba(0,0,0,0.3)';
      for (const region of cells) {
        const px = (region.x * CELL_W + region.y * (CELL_W / 2) - minPx) * k;
        const py = (-region.y * ROW_STEP_Y - minPy) * k;
        bctx.fillStyle = TERRAIN_COLORS[region.terrain];
        bctx.beginPath();
        const [first, ...rest] = HEX_TILE_VERTICES;
        bctx.moveTo(px + first![0] * k, py + first![1] * k);
        for (const [dx, dy] of rest) bctx.lineTo(px + dx * k, py + dy * k);
        bctx.closePath();
        bctx.fill();
        bctx.stroke();
      }
    }

    const chunk: Chunk = { canvas, minPx, minPy, maxPx, maxPy };
    if (this.chunks.size >= CHUNK_CACHE_LIMIT) this.chunks.clear();
    this.chunks.set(key, chunk);
    return chunk;
  }

  /**
   * Island names, drawn in screen space so their size is independent of zoom
   * (csmapfx does the same with a fixed font): 10 px at whole-map zoom, up to
   * 24 px when zoomed in, +2 px for the island the pointer is on.
   */
  private drawIslandNames(dpr: number): void {
    if (!this.showIslands || this.islands.labels.length === 0) return;
    const { ctx, canvas } = this;
    const cw = canvas.clientWidth || 1;
    const ch = canvas.clientHeight || 1;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const highlighted = this.showHighlight ? this.highlightId() : undefined;
    let drawn = 0;
    for (const label of this.islands.labels) {
      const sx = this.offsetX + label.x * this.scale;
      const sy = this.offsetY + label.y * this.scale;
      if (sx < 0 || sx > cw || sy < 0 || sy > ch) continue;

      const w = label.width * this.scale;
      const h = label.height * this.scale;
      const warm = label.landmass === highlighted;
      const size = Math.max(10, Math.min(24, Math.min(w, h) / 6)) + (warm ? 2 : 0);
      ctx.font = `600 ${size}px system-ui, sans-serif`;

      ctx.lineWidth = Math.max(2, size / 5);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(12,14,18,0.8)';
      ctx.strokeText(label.name, sx, sy);
      ctx.fillStyle = warm ? '#ffe9b8' : '#f4ead6';
      ctx.fillText(label.name, sx, sy);
      if (++drawn >= MAX_ISLAND_LABELS) break;
    }
  }

  private selectedRegion: Region | null = null;
  private hoverId: number | undefined = undefined;

  /** Hex outlines grouped by terrain, in world coordinates, so pan and zoom are
   * just a transform change instead of a rebuild. */

  /** landmasses and `Insel` labels of the current plane, computed once per plane */
  private islands: IslandMap = resolveIslands([]);

  /** coastline of a highlighted landmass, built on first use */
  private highlights = new Map<number, Path2D>();

  /** the pointer wins; a click keeps its island marked while the pointer is elsewhere */
  private highlightId(): number | undefined {
    if (this.hoverId !== undefined) return this.hoverId;
    const selected = this.selectedRegion;
    return selected ? this.islands.landmassOf.get(cellId(selected.x, selected.y)) : undefined;
  }

  private highlightShape(id: number): Path2D | undefined {
    const cached = this.highlights.get(id);
    if (cached) return cached;

    const landmass = this.islands.landmasses[id];
    if (!landmass) return undefined;

    const sameIsland = (x: number, y: number): boolean =>
      this.islands.landmassOf.get(cellId(x, y)) === id;

    const edge = new Path2D();
    for (const [x1, y1, x2, y2] of landmassEdges(landmass.cells, sameIsland)) {
      edge.moveTo(x1, y1);
      edge.lineTo(x2, y2);
    }

    if (this.highlights.size >= HIGHLIGHT_CACHE) this.highlights.clear();
    this.highlights.set(id, edge);
    return edge;
  }

  private drawHighlight(): void {
    const id = this.highlightId();
    if (id === undefined) return;
    const edge = this.highlightShape(id);
    if (!edge) return;

    const { ctx } = this;
    ctx.lineWidth = 2.5 / this.scale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#ffd98a';
    ctx.stroke(edge);
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.0015);
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
    const rect = this.canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const wx = (cx - this.offsetX) / this.scale;
    const wy = (cy - this.offsetY) / this.scale;
    this.scale = next;
    this.offsetX = cx - wx * next;
    this.offsetY = cy - wy * next;
    this.draw();
    this.notifyView();
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.dragging = true;
    this.dragged = false;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.canvas.setPointerCapture(e.pointerId);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.dragging) {
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.dragged = true;
      this.offsetX += dx;
      this.offsetY += dy;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }

    const { x, y } = this.worldCell(e.clientX, e.clientY);
    const id = this.islands.landmassOf.get(cellId(x, y));
    const islandChanged = id !== this.hoverId;
    this.hoverId = id;
    if (this.onHover) this.onHover(this.byCell.get(this.keyOf(x, y)) ?? null, { x, y });
    // redraw on pan, and when the pointer moves onto or off another island
    if ((islandChanged && this.showHighlight) || this.dragging) this.draw();
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.dragging = false;
    this.canvas.releasePointerCapture(e.pointerId);
    if (this.dragged) {
      this.notifyView();
      return;
    }
    this.selectedRegion = this.pick(e.clientX, e.clientY);
    if (this.onSelect) this.onSelect(this.selectedRegion);
    this.draw();
  };

  private worldCell(clientX: number, clientY: number): { x: number; y: number } {
    const { px, py } = this.toWorld(clientX, clientY);
    return pixelToCell(px, py);
  }
}
