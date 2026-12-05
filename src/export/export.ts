import { type CrCharset, decodeCr, encodeCr } from '../cr/decode.ts';
import { type InselPatch, patchInselNames } from '../cr/export-cr.ts';
import type { Region } from '../model.ts';
import {
  canvasBlob,
  type ExportWindow,
  exportWindow,
  ISLAND_RINGS,
  NATIVE_HEX_PX,
  renderExport,
} from '../render/export-image.ts';
import { boundsOf } from '../render/hex.ts';
import {
  cellId,
  type IslandRenames,
  parseIslandKey,
  resolveIslands,
} from '../render/islands.ts';
import type { MapView } from '../render/map-view.ts';
import type { TerrainSprites } from '../render/sprites.ts';

/** Which window to paint. */
export type ImageScope = 'view' | 'plane' | 'island';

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
 * Typed island names -> the hexes they stand for.
 *
 * The stored key is one anchor cell of a landmass, so the landmass is looked up
 * again in the report it is being written back into. Only the planes with renames
 * are re-resolved; a 148k-region world map costs one flood pass.
 */
export function patchesForRenames(
  regions: Region[],
  renames: IslandRenames,
): InselPatch[] {
  const anchors = new Map<
    number,
    { x: number; y: number; plane: number; name: string }[]
  >();
  for (const [key, name] of renames) {
    const anchor = parseIslandKey(key);
    if (!anchor) continue;
    const list = anchors.get(anchor.plane);
    if (list) list.push({ ...anchor, name });
    else anchors.set(anchor.plane, [{ ...anchor, name }]);
  }

  const patches: InselPatch[] = [];
  for (const [plane, list] of anchors) {
    const planeRegions = regions.filter((r) => r.plane === plane);
    if (planeRegions.length === 0) continue;
    const islands = resolveIslands(planeRegions);
    for (const anchor of list) {
      const id = islands.landmassOf.get(cellId(anchor.x, anchor.y));
      const landmass = id === undefined ? undefined : islands.landmasses[id];
      if (!landmass) continue; // that hex is not land in this report
      patches.push({ plane, cells: landmass.cells, name: anchor.name });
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

/**
 * One picture of the map, from one of three windows:
 *  - `view`: the canvas as it is, device pixels and all — no re-paint at all
 *  - `plane`: the whole plane that is on screen, at whatever resolution the pixel
 *    budget leaves (a whole Eressea map lands near 5000 x 5000)
 *  - `island`: the selected island, at native tile size with a few rings of ocean
 */
export async function buildImageExport(
  view: MapView,
  filename: string,
  options: {
    scope: ImageScope;
    sprites: TerrainSprites | null;
    tiles: boolean;
    islandNames: boolean;
  },
): Promise<ImageExport | undefined> {
  if (options.scope === 'view') {
    const blob = await view.captureView();
    if (!blob) return undefined;
    const size = view.viewSize;
    return { blob, filename, width: size.width, height: size.height };
  }

  const island = options.scope === 'island' ? view.selectedLandmass : undefined;
  const box = windowFor(view, options.scope);
  if (!box || (options.scope === 'island' && !island)) return undefined;

  const canvas = renderExport({
    regions: view.currentRegions,
    islands: view.islandMap,
    window: box,
    sprites: options.sprites,
    tiles: options.tiles,
    islandNames: options.islandNames,
  });
  if (!canvas) return undefined;

  const blob = await canvasBlob(canvas);
  if (!blob) return undefined;
  return { blob, filename, width: box.width, height: box.height };
}

/** The window a scope paints, or nothing when it has no subject yet. */
function windowFor(view: MapView, scope: ImageScope): ExportWindow | undefined {
  if (scope === 'plane') return exportWindow(view.currentBounds);
  const island = view.selectedLandmass;
  return island
    ? exportWindow(boundsOf(island.cells), {
        hexPx: NATIVE_HEX_PX,
        rings: ISLAND_RINGS,
      })
    : undefined;
}

/** Size the PNG of this scope would get, in pixels, without painting it. */
export function planImage(
  view: MapView,
  scope: ImageScope,
): { width: number; height: number } | undefined {
  if (scope === 'view') return view.viewSize;
  return windowFor(view, scope);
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
