import { useAtomValue } from 'jotai';
import type { RefObject } from 'react';

import { type Region, TERRAIN_LABELS, type Terrain } from '../../model.ts';
import { flatColor, type MapStyle } from '../../render/map-style.ts';
import type { MapView } from '../../render/map-view.ts';
import type { TerrainSprites } from '../../render/sprites.ts';
import {
  islandRenamesAtom,
  markedRegionsAtom,
  reportAtom,
  selectedRegionAtom,
  terrainSpritesAtom,
  viewSettingsAtom,
} from '../../state.ts';

import { SidebarFold } from './SidebarFold.tsx';

/** Hexagonal swatch with the same tile and flat colour as the map. */
interface TerrainSwatchProps {
  terrain: Terrain;
  style: MapStyle;
  sprites: TerrainSprites | null;
}

function TerrainSwatch({ terrain, style, sprites }: TerrainSwatchProps) {
  const tile = style === 'classic' ? sprites?.urlFor(terrain) : undefined;
  return (
    <span className="ic swatch size-4 shrink-0" aria-hidden="true">
      <span className="rim" />
      <span
        className="fill"
        data-terrain={terrain}
        style={{
          backgroundColor: flatColor(style, terrain),
          backgroundImage: tile ? `url("${tile}")` : 'none',
          backgroundSize: 'contain',
          backgroundRepeat: 'no-repeat',
        }}
      />
    </span>
  );
}

interface TerrainLegendProps {
  viewRef: RefObject<MapView | null>;
}

/** Terrain counts follow the legacy working context: selection, island, report. */
export function TerrainLegend({ viewRef }: TerrainLegendProps) {
  const report = useAtomValue(reportAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const settings = useAtomValue(viewSettingsAtom);
  const sprites = useAtomValue(terrainSpritesAtom);
  const marked = useAtomValue(markedRegionsAtom);
  // Renames must refresh the island name in the fold title as well.
  useAtomValue(islandRenamesAtom);

  const view = viewRef.current;
  const land =
    marked.length === 0 &&
    selected &&
    view &&
    selected.plane === view.currentPlane
      ? view.islandAt(selected)
      : undefined;
  const cells: Region[] =
    marked.length > 0
      ? marked
      : land
        ? land.cells
        : (report?.summary.regions ?? []);

  const counts = new Map<Terrain, number>();
  for (const region of cells)
    counts.set(region.terrain, (counts.get(region.terrain) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const rawTerrains = [
    ...new Set(
      cells
        .map((region) => region.terrainRaw)
        .filter((value): value is string => Boolean(value)),
    ),
  ].slice(0, 4);

  const title =
    marked.length > 0
      ? `Terrain · Auswahl (${marked.length} Hex)`
      : land
        ? `Terrain · ${land.name ?? `unbenannte Insel (${land.cells.length} Hex)`}`
        : 'Terrain';

  return (
    <SidebarFold id="legendbox" title={title} setting="terrainOpen">
      {!report && <p className="text-sm text-muted">Keine Karte geladen.</p>}
      <ul id="legend" className="grid gap-1">
        {rows.map(([terrain, count]) => (
          <li
            key={terrain}
            data-terrain={terrain}
            className="grid grid-cols-[16px_minmax(0,1fr)_max-content] items-center gap-x-1.5"
          >
            <TerrainSwatch
              terrain={terrain}
              style={settings.style}
              sprites={sprites}
            />
            <span className="min-w-0 break-words">
              {TERRAIN_LABELS[terrain]}
              {terrain === 'unknown' && rawTerrains.length > 0
                ? ` (${rawTerrains.join(', ')})`
                : ''}
            </span>
            <span className="text-right tabular-nums text-muted">{count}</span>
          </li>
        ))}
      </ul>
    </SidebarFold>
  );
}
