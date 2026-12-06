import type { Terrain } from '../model.ts';

/** One terrain tile from public/terrain/manifest.json. */
export interface TerrainTile {
  terrain: Terrain;
  file: string;
  source: string;
  provenance: 'phygon-2018' | 'csmapfx-post-2018' | 'portolan-generated';
  license: string;
  clarification?: string;
}

interface TerrainManifest {
  width: number;
  height: number;
  tiles: TerrainTile[];
}

/**
 * Tile sizes in device pixels that tiles are pre-scaled to. Nearest-bucket
 * drawing keeps every resample under ~1.5x, which is what makes 5000 tiles per
 * frame cheap: scaling 64 px up to 300 px per call instead is the slow part.
 */
export const BUCKETS: readonly number[] = [
  8, 12, 18, 27, 40, 60, 90, 135, 202, 303, 455,
];
const MIP_CACHE = 48;

/** The bucket closest to `tilePx` in log space, clamped to BUCKETS. */
export function pickBucket(tilePx: number): number {
  let best = BUCKETS[0]!;
  let bestError = Number.POSITIVE_INFINITY;
  for (const bucket of BUCKETS) {
    const error = Math.abs(Math.log(bucket / tilePx));
    if (error < bestError) {
      bestError = error;
      best = bucket;
    }
  }
  return best;
}

/** Anything `drawImage` accepts as a source. */
type SpriteSource = OffscreenCanvas | HTMLCanvasElement | ImageBitmap;

function scaleTo(
  source: ImageBitmap,
  size: number,
): OffscreenCanvas | HTMLCanvasElement {
  const canvas =
    typeof OffscreenCanvas === 'undefined'
      ? Object.assign(document.createElement('canvas'), {
          width: size,
          height: size,
        })
      : new OffscreenCanvas(size, size);
  const dc = canvas.getContext('2d');
  if (dc) {
    dc.imageSmoothingEnabled = true;
    dc.imageSmoothingQuality = 'high';
    dc.drawImage(source, 0, 0, size, size);
  }
  return canvas;
}

/**
 * csmapfx region graphics: one 64x64 tile per terrain, drawn into the hexagon the
 * tile is sized for. Loaded once; the bitmaps stay in memory for the session.
 */
export class TerrainSprites {
  readonly width: number;
  readonly height: number;

  private readonly tiles = new Map<Terrain, TerrainTile>();
  private readonly bitmaps = new Map<Terrain, ImageBitmap>();
  private readonly mips = new Map<string, SpriteSource>();
  /** Ocean tile with 50 % black over it — csmap's terrainShadow trick. */
  private deepSource: ImageBitmap | null = null;
  /** Ocean tile washed with the accent teal — coastal waters. */
  private coastalSource: ImageBitmap | null = null;

  private constructor(manifest: TerrainManifest) {
    this.width = manifest.width;
    this.height = manifest.height;
    for (const tile of manifest.tiles) this.tiles.set(tile.terrain, tile);
  }

  /** Fetches the manifest and every tile it lists. */
  static async load(
    manifestPath = 'terrain/manifest.json',
  ): Promise<TerrainSprites> {
    const url = new URL(manifestPath, document.baseURI);
    // Default cache mode: ETag revalidation keeps repeat loads cheap, but a
    // replaced tile (same filename, no build hash) still arrives — force-cache
    // would pin the old bytes forever.
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`terrain manifest: HTTP ${response.status}`);
    const manifest = (await response.json()) as TerrainManifest;

    const sprites = new TerrainSprites(manifest);
    await Promise.all(
      manifest.tiles.map(async (tile) => {
        const file = new URL(`terrain/${tile.file}`, document.baseURI);
        const blob = await fetch(file).then((r) => {
          if (!r.ok)
            throw new Error(`terrain tile ${tile.file}: HTTP ${r.status}`);
          return r.blob();
        });
        sprites.bitmaps.set(tile.terrain, await createImageBitmap(blob));
      }),
    );
    const ocean = sprites.bitmaps.get('ocean');
    if (ocean) {
      sprites.deepSource = await darkenHalf(ocean);
      sprites.coastalSource = await tintCoastal(ocean);
    }
    return sprites;
  }

  has(terrain: Terrain): boolean {
    return this.tiles.has(terrain) && this.bitmaps.has(terrain);
  }

  /** Absolute URL of a tile, for the legend swatches. */
  urlFor(terrain: Terrain): string | undefined {
    const tile = this.tiles.get(terrain);
    return tile
      ? new URL(`terrain/${tile.file}`, document.baseURI).href
      : undefined;
  }

  /** The tile for `terrain`, pre-scaled to the bucket nearest `tilePx` device px. */
  bitmap(terrain: Terrain, tilePx: number): SpriteSource | undefined {
    const source = this.bitmaps.get(terrain);
    return source ? this.scaled(source, terrain, tilePx) : undefined;
  }

  /**
   * The darkened ocean tile for deep sea. Baking the darkening into the tile
   * (instead of tinting an overlay hexagon on top) keeps the spill compositing
   * clean: the neighbours' overlapping bevels carry the darkening with them.
   */
  deepOcean(tilePx: number): SpriteSource | undefined {
    return this.deepSource
      ? this.scaled(this.deepSource, 'deep', tilePx)
      : undefined;
  }

  /** The teal-washed ocean tile for coastal waters. */
  coastalOcean(tilePx: number): SpriteSource | undefined {
    return this.coastalSource
      ? this.scaled(this.coastalSource, 'coast', tilePx)
      : undefined;
  }

  private scaled(
    source: SpriteSource,
    key: string,
    tilePx: number,
  ): SpriteSource {
    const bucket = pickBucket(tilePx);
    const cacheKey = `${key}:${bucket}`;
    const cached = this.mips.get(cacheKey);
    if (cached) return cached;

    if (this.mips.size >= MIP_CACHE) this.mips.clear();
    const scaled =
      bucket === this.width ? source : scaleTo(source as ImageBitmap, bucket);
    this.mips.set(cacheKey, scaled);
    return scaled;
  }
}

/** The same tile with 50 % black over the opaque pixels — csmap's shadow tiles. */
async function darkenHalf(source: ImageBitmap): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const dc = canvas.getContext('2d');
  if (!dc) return source;
  dc.drawImage(source, 0, 0);
  dc.globalCompositeOperation = 'source-atop';
  dc.fillStyle = 'rgba(0, 0, 0, 0.5)';
  dc.fillRect(0, 0, source.width, source.height);
  return createImageBitmap(canvas);
}

/** The tile lightened with 16 % white — the coastal-waters tone
 *  (`COASTAL_OCEAN` in model.ts is the flat-colour twin of this). */
async function tintCoastal(source: ImageBitmap): Promise<ImageBitmap> {
  const canvas = new OffscreenCanvas(source.width, source.height);
  const dc = canvas.getContext('2d');
  if (!dc) return source;
  dc.drawImage(source, 0, 0);
  dc.globalCompositeOperation = 'source-atop';
  dc.fillStyle = 'rgba(255, 255, 255, 0.16)';
  dc.fillRect(0, 0, source.width, source.height);
  return createImageBitmap(canvas);
}

/**
 * A looping sprite strip (N frames of 64px side by side) drawn over terrain
 * tiles: the Mahlstrom whirlpool and the active volcano both use one. Not
 * part of the manifest — it is a motion layer, not a terrain tile. The
 * content fades out radially before the hexagon rim so the tile edge stays
 * visible at any frame.
 */
export class FlipbookOverlay {
  readonly frames: number;
  private readonly sources: ImageBitmap[];
  private readonly mips = new Map<string, SpriteSource>();

  private constructor(sources: ImageBitmap[]) {
    this.sources = sources;
    this.frames = sources.length;
  }

  static async load(
    path = 'terrain/mahlstrom-flipbook.png',
  ): Promise<FlipbookOverlay> {
    const url = new URL(path, document.baseURI);
    const response = await fetch(url);
    if (!response.ok)
      throw new Error(`flipbook ${path}: HTTP ${response.status}`);
    const blob = await response.blob();
    const sheet = await createImageBitmap(blob);
    if (sheet.height !== 64 || sheet.width % 64 !== 0) {
      sheet.close?.();
      throw new Error(`flipbook ${path}: expected a strip of 64px frames`);
    }
    const sources: ImageBitmap[] = [];
    for (let x = 0; x < sheet.width; x += 64)
      sources.push(await createImageBitmap(sheet, x, 0, 64, sheet.height));
    sheet.close?.();
    return new FlipbookOverlay(sources);
  }

  /** One frame, pre-scaled to the bucket nearest `tilePx` device px. */
  bitmap(tilePx: number, frame: number): SpriteSource {
    const bucket = pickBucket(tilePx);
    const key = `${frame}:${bucket}`;
    const cached = this.mips.get(key);
    if (cached) return cached;

    if (this.mips.size >= MIP_CACHE) this.mips.clear();
    const source = this.sources[frame]!;
    const scaled = bucket === 64 ? source : scaleTo(source, bucket);
    this.mips.set(key, scaled);
    return scaled;
  }
}
