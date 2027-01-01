import { type CrCharset, decodeCr, encodeCr } from '../cr/decode.ts';
import { type InselPatch, patchInselNames } from '../cr/export-cr.ts';
import type { Region } from '../model.ts';
import {
  bandRanges,
  EXPORT_MAX_PIXELS,
  EXPORT_MAX_SIDE,
  type ExportRequest,
  type ExportWindow,
  exportSize,
  exportWindow,
  ISLAND_RINGS,
  NATIVE_HEX_PX,
  renderExport,
  renderSlice,
} from '../render/export-image.ts';
import { boundsOf, NEIGHBOURS } from '../render/hex.ts';
import {
  appliedName,
  type IslandRenames,
  isPin,
  type Landmass,
  parseIslandKey,
  resolveIslands,
} from '../render/islands.ts';
import type { MapStyle } from '../render/map-style.ts';
import type { MapView } from '../render/map-view.ts';
import type { TerrainSprites } from '../render/sprites.ts';
import { PngEncoder, srgbChunk, textChunk } from './png-stream.ts';

/** Which window to paint. */
export type ImageScope = 'view' | 'plane' | 'island' | 'selection';

/**
 * Getting a map out of the browser: the report back out as `.cr` with the island
 * names the viewer typed, and the picture out as `.png`.
 *
 * Both start from what is on screen — the plane that is selected, the landmasses
 * as they were resolved, the typed names as they were stored — so the file matches
 * the map that was looked at. What happens after that is one pure function each:
 * `patchInselNames` for the text, `renderExport` for the canvas.
 */

export interface ReportExport {
  blob: Blob;
  filename: string;
  /** the encoding the file was written in, which is the one it came in */
  charset: CrCharset;
  /** region blocks that got an `Insel` tag */
  written: number;
  /** typed names whose landmass was not in this report (another plane, an older map) */
  skipped: number;
  /** characters the report's own charset cannot hold, written as `?` */
  replaced: number;
}

/**
 * Typed island names -> the `Insel` tags to write, as few as csmapfx's flood
 * needs to read the same islands back.
 *
 * A whole landmass takes one tag. A split one takes a tag on every hex that
 * borders another part: any hex further in is closer to its own border than to
 * a foreign one, so the flood cannot move it, whichever way it breaks ties.
 *
 * The stored key is one anchor cell of a landmass, so the landmass is looked up
 * again in the report it is being written back into. Only the planes with renames
 * are re-resolved; a 148k-region world map costs one flood pass.
 */
export function patchesForRenames(
  regions: Region[],
  renames: IslandRenames,
): InselPatch[] {
  const planes = new Set<number>();
  for (const key of renames.keys()) {
    const anchor = parseIslandKey(key);
    if (anchor) planes.add(anchor.plane);
  }

  const patches: InselPatch[] = [];
  for (const plane of planes) {
    const planeRegions = regions.filter((r) => r.plane === plane);
    if (planeRegions.length === 0) continue;
    const islands = resolveIslands(planeRegions);
    // land with hexes set by hand: tag every hex, so the border reads back
    const cleaned = resolveIslands(planeRegions, renames);
    const byHand = new Set<number>();
    for (const [key, rename] of renames) {
      const at = parseIslandKey(key);
      if (!isPin(rename) || at?.plane !== plane) continue;
      const part = cleaned.islandAt(at.x, at.y);
      if (part) byHand.add(part.land);
    }
    for (const { land, name, cells } of cleaned.landmasses)
      if (name && byHand.has(land))
        patches.push({ plane, cells, drop: [], name });
    // in the order of `renames`, the first one on an island wins, as on screen
    const renamed = new Map<Landmass, string>();
    for (const [key, rename] of renames) {
      const anchor = parseIslandKey(key);
      if (anchor?.plane !== plane || isPin(rename)) continue;
      const island = islands.islandAt(anchor.x, anchor.y);
      if (!island || byHand.has(island.land) || renamed.has(island)) continue;
      const name = appliedName(rename, island.reported);
      if (name !== undefined) renamed.set(island, name);
    }

    const parts = new Map<number, number>();
    for (const { land } of islands.landmasses)
      parts.set(land, (parts.get(land) ?? 0) + 1);
    const touched = new Set([...renamed.keys()].map((island) => island.land));

    for (const island of islands.landmasses) {
      if (!touched.has(island.land)) continue;
      const newName = renamed.get(island);
      const name = newName ?? island.name;
      if (name === undefined) continue;
      const tagged = island.cells.filter(
        (r) => r.island && !/^\d+$/.test(r.island),
      );
      if (!name) {
        // removed: its tags go, also those on the sea next to it
        const beside = new Set(
          island.cells.flatMap((r) =>
            NEIGHBOURS.map(([dx, dy]) => `${r.x + dx},${r.y + dy}`),
          ),
        );
        const atSea = planeRegions.filter(
          (r) =>
            r.island === island.reported &&
            beside.has(`${r.x},${r.y}`) &&
            !islands.islandAt(r.x, r.y),
        );
        patches.push({
          plane,
          cells: [],
          drop: [...tagged, ...atSea],
          name: '',
        });
        continue;
      }
      let cells: Region[];
      if (parts.get(island.land) === 1) cells = [tagged[0] ?? island.cells[0]!];
      else
        cells = island.cells.filter((r) =>
          NEIGHBOURS.some(([dx, dy]) => {
            const next = islands.islandAt(r.x + dx, r.y + dy);
            return next !== undefined && next !== island;
          }),
        );
      // other names on the other islands stay as they are
      const keep = new Set(cells);
      const drop =
        newName === undefined ? [] : tagged.filter((r) => !keep.has(r));
      patches.push({ plane, cells, drop, name });
    }
  }
  return patches;
}

/**
 * The report as it was read, with the typed names written into it, in the encoding
 * it came in: same `charset` tag, same BOM, same bytes for `Wüste`.
 */
export function buildReportExport(
  source: ArrayBuffer | Uint8Array,
  patches: readonly InselPatch[],
  filename: string,
): ReportExport {
  const { text, charset, bom } = decodeCr(source);
  const patched = patchInselNames(text, patches);
  const encoded = encodeCr(patched.text, charset, { bom });

  return {
    blob: new Blob([encoded.bytes], { type: `text/plain;charset=${charset}` }),
    filename,
    charset,
    written: patched.written,
    skipped: patched.skipped,
    replaced: encoded.replaced,
  };
}

export interface ImageExport {
  blob: Blob;
  filename: string;
  width: number;
  height: number;
}

/** The options the export dialog collects, on top of the window itself. */
export interface ImageOptions {
  scope: ImageScope;
  sprites: TerrainSprites | null;
  style: MapStyle;
  /** Tiefsee Abdunkelung abschaltbar; die Ansicht ist ohnehin Bildschirm-Look */
  deepOcean: boolean;
  /** Küstengewässer-Highlight wie im Live-View */
  coastalHighlight: boolean;
  islandNames: boolean;
  showNames: boolean;
  showCoords: boolean;
  ruler?: boolean | undefined;
  cartouche?: ExportRequest['cartouche'];
  /** territories and their legend (§16); the screen view shows what it shows */
  territories?: boolean | undefined;
  /** canvas background for the painted scopes: unset is the app's dark */
  background?: string | undefined;
  /** the chosen zoom in canvas px per hex; unset is the scope's automatic size */
  hexPx?: number | undefined;
  /** 0…1 as the painted scopes advance — the banded path reports every band */
  onProgress?: ((fraction: number) => void) | undefined;
  /** Escape or whatever: the banded path checks it between bands and throws */
  signal?: AbortSignal | undefined;
}

/**
 * One picture of the map, from one of three windows:
 *  - `view`: the canvas as it is, device pixels and all — no re-paint at all
 *  - `plane`: the whole plane that is on screen, at whatever resolution the pixel
 *    budget leaves (a whole Eressea map lands near 5000 x 5000)
 *  - `island`: the selected island, at native tile size with a few rings of ocean
 *  - `selection`: the marked regions (§14), windowed to their bounds at native
 *    tile size — no rings, the selection is already the shape the user chose
 *
 * Every scope is written by the `PngEncoder` — even the screenshot and the
 * small single-canvas paints — so every file carries the same chunks: sRGB and
 * the provenance `tEXt` fields below.
 */
export async function buildImageExport(
  view: MapView,
  filename: string,
  options: ImageOptions,
): Promise<ImageExport | undefined> {
  if (options.scope === 'view') {
    const pixels = view.capturePixels();
    if (!pixels) return undefined;
    options.onProgress?.(0);
    const blob = await streamPng(
      pixels.width,
      pixels.height,
      pixels.data,
      metaChunks(exportComment('view', {}, options, view.viewport.scale)),
    );
    options.onProgress?.(1);
    const size = view.viewSize;
    return { blob, filename, width: size.width, height: size.height };
  }

  const island = options.scope === 'island' ? view.selectedLandmass : undefined;
  // A chosen zoom is honoured exactly — the pixel budget no longer shrinks it,
  // it decides instead *how* the file is painted (one canvas or bands).
  const box = windowFor(view, options.scope, options.hexPx, options.ruler);
  if (
    !box ||
    (options.scope === 'island' && !island) ||
    (options.scope === 'selection' && view.selectionRegions().length === 0)
  )
    return undefined;

  const request: ExportRequest = {
    regions: view.currentRegions,
    islands: view.islandMap,
    window: box,
    sprites: options.sprites,
    style: options.style,
    deepOcean: options.deepOcean,
    coastalHighlight: options.coastalHighlight,
    showNames: options.showNames,
    showCoords: options.showCoords,
    islandNames: options.islandNames,
    explicitZoom: options.hexPx !== undefined,
    background: options.background,
    ruler: options.ruler,
    cartouche: options.cartouche,
    hexRose: view.hexRose,
    territories: view.territoryLayer(options.territories ?? false),
  };
  const size = exportSize(box, options.ruler);

  const chunks = metaChunks(
    exportComment(
      options.scope,
      { hexPx: options.hexPx, autoHexPx: box.hexPx },
      options,
    ),
  );

  if (
    options.hexPx !== undefined &&
    (size.width > EXPORT_MAX_SIDE ||
      size.width * size.height > EXPORT_MAX_PIXELS)
  ) {
    const blob = await renderExportChunked(
      request,
      chunks,
      options.onProgress,
      options.signal,
    );
    if (!blob) return undefined;
    return { blob, filename, ...size };
  }

  options.onProgress?.(0);
  const canvas = renderExport(request);
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return undefined;
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const blob = await streamPng(canvas.width, canvas.height, data, chunks);
  options.onProgress?.(1);
  return { blob, filename, ...size };
}

/** Push whole-image pixels through the encoder with the metadata chunks. */
async function streamPng(
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
  chunks: Uint8Array[],
): Promise<Blob> {
  const encoder = new PngEncoder(width, height);
  encoder.push(rgba);
  return encoder.finish(chunks);
}

declare const __BUILD__: { sha: string; date: string } | undefined;

/** sRGB plus the provenance fields, in the order PNG wants ancillary chunks. */
function metaChunks(comment: string): Uint8Array[] {
  const build = typeof __BUILD__ === 'undefined' ? undefined : __BUILD__;
  return [
    srgbChunk(),
    textChunk(
      'Software',
      build ? `portolan ${build.sha} (${build.date})` : 'portolan',
    ),
    textChunk('Comment', comment),
  ];
}

const STYLE_COMMENT: Record<MapStyle, string> = {
  plain: 'Flat colours',
  classic: 'Terrain images',
  chart: 'Sea chart',
};

/**
 * The `Comment` chunk: what the file cannot show itself. Flags appear only
 * when they are on; the CR's own name stays out of the file on purpose.
 */
function exportComment(
  scope: ImageScope,
  zoom: { hexPx?: number | undefined; autoHexPx?: number | undefined },
  options: ImageOptions,
  screenZoom?: number,
): string {
  const parts = [
    `Exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    scope === 'view'
      ? 'Screen view'
      : scope === 'plane'
        ? 'Full plane'
        : scope === 'selection'
          ? 'Selected regions'
          : 'Selected island',
  ];
  if (scope === 'view') {
    if (screenZoom !== undefined && Number.isFinite(screenZoom))
      parts.push(`Zoom ${screenZoom.toFixed(1)}×`);
  } else if (zoom.hexPx !== undefined) {
    parts.push(`Zoom ${zoom.hexPx} px/hex`);
  } else if (zoom.autoHexPx !== undefined) {
    parts.push(`Zoom auto (~${Math.round(zoom.autoHexPx)} px/hex)`);
  }
  parts.push(STYLE_COMMENT[options.style]);
  if (scope !== 'view' && !options.deepOcean) parts.push('Uniform ocean');
  if (options.coastalHighlight) parts.push('Coastal highlight');
  if (options.showNames) parts.push('Region names');
  if (options.showCoords) parts.push('Coordinates');
  if (scope !== 'view' && options.ruler) parts.push('Coordinate ruler');
  if (scope !== 'view' && options.cartouche) parts.push('Cartouche');
  if (scope !== 'view' && options.territories) parts.push('Territories');
  // the chart brings its own paper
  if (scope !== 'view' && options.style !== 'chart')
    parts.push(options.background ? 'Light background' : 'Dark background');
  return parts.join(' · ');
}

/**
 * Paint the window in horizontal bands and stream them into a PNG — the way
 * `csmap_savePNG` writes csmapfx's maps, and the only way a world map at a
 * chosen zoom gets out of a browser whose canvas tops out well below it.
 */
async function renderExportChunked(
  request: ExportRequest,
  chunks: Uint8Array[],
  onProgress?: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<Blob | undefined> {
  const { width, height } = exportSize(request.window, request.ruler);
  const encoder = new PngEncoder(width, height);
  onProgress?.(0);
  for (const { y0, y1 } of bandRanges(height, width)) {
    // The only seam a cancel can happen at: between bands, where nothing is
    // half-painted and the file just stays unwritten.
    if (signal?.aborted)
      throw new DOMException('PNG-Export abgebrochen', 'AbortError');
    const canvas = renderSlice(request, y0, y1);
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return undefined;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    encoder.push(data);
    onProgress?.(y1 / height);
    // Let the UI breathe between bands: the spinner has to keep spinning
    // through a minute of painting and deflating.
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return encoder.finish(chunks);
}

/**
 * The window a scope paints, or nothing when it has no subject yet. `hexPx`
 * undefined is the automatic size — the pixel-budget fit for the whole plane,
 * the native tile size for an island — and the only size the budget may
 * shrink. A chosen zoom is not shrunk: what does not fit one canvas is
 * painted in bands instead.
 */
function windowFor(
  view: MapView,
  scope: ImageScope,
  hexPx?: number,
  ruler = false,
): ExportWindow | undefined {
  // Luft zum Koordinatenrand: sonst stößt er an die äußersten Hexspitzen.
  const rings = ruler ? 0.5 : 0;
  const budget =
    hexPx === undefined
      ? {}
      : {
          maxPixels: Number.POSITIVE_INFINITY,
          maxSide: Number.POSITIVE_INFINITY,
        };
  if (scope === 'plane')
    return exportWindow(view.currentBounds, {
      ...budget,
      ...(hexPx === undefined ? {} : { hexPx }),
      rings,
    });
  if (scope === 'selection') {
    const cells = view.selectionRegions();
    return cells.length > 0
      ? exportWindow(boundsOf(cells), {
          ...budget,
          hexPx: hexPx ?? NATIVE_HEX_PX,
          rings,
        })
      : undefined;
  }
  const island = view.selectedLandmass;
  return island
    ? exportWindow(boundsOf(island.cells), {
        ...budget,
        hexPx: hexPx ?? NATIVE_HEX_PX,
        rings: ISLAND_RINGS,
      })
    : undefined;
}

/**
 * Size the PNG of this scope would get, in pixels, without painting it. The
 * painted scopes also carry the `hexPx` the budget left; the view scope is
 * the canvas as it stands and has no zoom of its own.
 */
export function planImage(
  view: MapView,
  scope: ImageScope,
  hexPx?: number,
  ruler = false,
): { width: number; height: number; hexPx?: number } | undefined {
  if (scope === 'view') return view.viewSize;
  const box = windowFor(view, scope, hexPx, ruler);
  return box && { ...exportSize(box, ruler), hexPx: box.hexPx };
}

/**
 * Save through a temporary link. A `download` attribute is the only way to pick the
 * file name, and the object URL has to outlive the click.
 */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** A file name that will not collide with the map it came from or break a filesystem. */
export function exportFilename(
  reportName: string,
  suffix: string,
  extension: string,
  extra?: string,
): string {
  const base = reportName
    .replace(/\.cr2?$/i, '')
    .replace(/[\\/:*?"<>|\s]+/g, '-');
  const tail = (extra ?? '')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const parts = [base || 'karte', suffix, tail].filter((p) => p.length > 0);
  return `${parts.join('-')}.${extension}`;
}
