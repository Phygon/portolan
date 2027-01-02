import { useAtomValue } from 'jotai';
import { type RefObject, useEffect, useReducer } from 'react';

import { type Region, TERRAIN_LABELS, type Terrain } from '../../model.ts';
import { NOT_LAND } from '../../render/islands.ts';
import { flatColor, type MapStyle } from '../../render/map-style.ts';
import type { MapView } from '../../render/map-view.ts';
import type { TerrainSprites } from '../../render/sprites.ts';
import { territoryCells } from '../../render/territory.ts';
import { shapeCells } from '../../render/zones.ts';
import {
  islandRenamesAtom,
  mapSettingsAtom,
  markedRegionsAtom,
  overlayToolAtom,
  planeAtom,
  reportAtom,
  selectedRegionAtom,
  selectedZoneAtom,
  terrainSpritesAtom,
  territoriesAtom,
  territoryGroupAtom,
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

/**
 * Gezählt wird, woran gerade gearbeitet wird: das Gebiet im offenen
 * Gebiete-Werkzeug, sonst gewählte Zone, Insel, Auswahl oder die Ebene auf
 * dem Schirm. Solange im offenen Auswahl-Werkzeug etwas markiert ist, geht
 * die Auswahl der Insel vor.
 */
export function TerrainLegend({ viewRef }: TerrainLegendProps) {
  const report = useAtomValue(reportAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const settings = useAtomValue(mapSettingsAtom);
  const sprites = useAtomValue(terrainSpritesAtom);
  const marked = useAtomValue(markedRegionsAtom);
  // Renames must refresh the island name in the fold title as well.
  useAtomValue(islandRenamesAtom);
  const plane = useAtomValue(planeAtom);
  const tool = useAtomValue(overlayToolAtom);
  const territories = useAtomValue(territoriesAtom);
  const picked = useAtomValue(territoryGroupAtom);
  // Die Karte wechselt Bericht und Ebene erst in einem Effekt: noch einmal
  // zeichnen, damit das Gebiet aus ihren Regionen gezählt wird.
  // nur im Zonen-Werkzeug gesetzt
  const selectedZone = useAtomValue(selectedZoneAtom);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Auslöser
  useEffect(redraw, [report, plane]);

  const view = viewRef.current;
  const territory =
    tool === 'area'
      ? (territories.groups.find((g) => g.id === picked) ??
        territories.groups[0])
      : undefined;
  let territoryRegions: Region[] | undefined;
  if (territory && view) {
    const own = new Set(
      territoryCells(
        territories,
        view.currentRegions,
        view.islandMap,
        view.currentPlane,
      )
        .get(territory.id)
        ?.map(([x, y]) => `${x},${y}`),
    );
    territoryRegions = view.currentRegions.filter((r) =>
      own.has(`${r.x},${r.y}`),
    );
  }
  const zone =
    !territory && selectedZone?.plane === plane ? selectedZone : undefined;
  let zoneRegions: Region[] | undefined;
  if (zone) {
    const own = new Set(shapeCells(zone.shape).map(([x, y]) => `${x},${y}`));
    zoneRegions = report?.summary.regions.filter(
      (r) => r.plane === plane && own.has(`${r.x},${r.y}`),
    );
  }
  const land =
    !territory &&
    !zone &&
    !(tool === 'select' && marked.length > 0) &&
    selected &&
    view &&
    selected.plane === view.currentPlane
      ? view.islandAt(selected)
      : undefined;
  const cells: Region[] =
    territoryRegions ??
    zoneRegions ??
    (land
      ? land.cells
      : marked.length > 0
        ? marked
        : (report?.summary.regions.filter((r) => r.plane === plane) ?? []));

  const counts = new Map<Terrain, number>();
  for (const region of cells)
    counts.set(region.terrain, (counts.get(region.terrain) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const groups = [
    { id: 'land', label: 'Land', land: true },
    { id: 'other', label: 'Kein Land', land: false },
  ]
    .map((group) => {
      const groupRows = rows.filter(
        ([terrain]) => NOT_LAND.has(terrain) !== group.land,
      );
      const total = groupRows.reduce((sum, [, count]) => sum + count, 0);
      return { ...group, rows: groupRows, total };
    })
    .filter((group) => group.rows.length > 0);
  const rawTerrains = [
    ...new Set(
      cells
        .map((region) => region.terrainRaw)
        .filter((value): value is string => Boolean(value)),
    ),
  ].slice(0, 4);

  const title = territory
    ? `Terrain · ${territory.name}`
    : zone
      ? `Terrain · ${zone.label || 'Zone'}`
      : land
        ? `Terrain · ${land.name ?? `unbenannte Insel (${land.cells.length} Hex)`}`
        : marked.length > 0
          ? `Terrain · Auswahl (${marked.length} Hex)`
          : 'Terrain';

  return (
    <SidebarFold id="legendbox" title={title} setting="terrainOpen">
      {!report && <p className="text-sm text-muted">Keine Karte geladen.</p>}
      <div id="legend" className="grid gap-2">
        {groups.map((group) => (
          <section key={group.id} data-group={group.id}>
            <h3 className="mb-1 flex justify-between font-bold">
              <span>{group.label}</span>
              <span className="tabular-nums">{group.total}</span>
            </h3>
            <ul className="grid gap-1">
              {group.rows.map(([terrain, count]) => (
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
                  <span className="text-right tabular-nums text-muted">
                    {count}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </SidebarFold>
  );
}
