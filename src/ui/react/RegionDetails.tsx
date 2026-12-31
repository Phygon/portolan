import { useAtomValue } from 'jotai';
import { Fragment, type RefObject } from 'react';

import { type Ship, TERRAIN_LABELS } from '../../model.ts';
import type { MapView } from '../../render/map-view.ts';
import { monsterText } from '../../render/monsters.ts';
import { hoveredRegionAtom, selectedRegionAtom } from '../../state.ts';
import { DetailRow } from './DetailRow.tsx';
import { SidebarFold } from './SidebarFold.tsx';

function shipText(ship: Ship): string {
  const parts = [`${ship.typ}${ship.anzahl > 1 ? ` ×${ship.anzahl}` : ''}`];
  if (ship.name) parts.push(`Name: ${ship.name}`);
  if (ship.kueste !== undefined) parts.push(`Küste: ${ship.kueste}`);
  if (ship.schaden !== undefined) parts.push(`Schaden: ${ship.schaden} %`);
  if (ship.groesse !== undefined) parts.push(`Bauholz: ${ship.groesse}`);
  if (ship.capacity !== undefined) parts.push(`Kapazität: ${ship.capacity}`);
  if (ship.cargo !== undefined) parts.push(`Fracht: ${ship.cargo}`);
  if (ship.speed !== undefined) parts.push(`Tempo: ${ship.speed}`);
  if (ship.kapitaen) parts.push(`Kapitän: ${ship.kapitaen}`);
  if (ship.partei) parts.push(`Partei: ${ship.partei}`);
  return parts.join(' · ');
}

interface RegionDetailsProps {
  viewRef: RefObject<MapView | null>;
}

/** Alle im Bericht modellierten Regionenangaben. */
export function RegionDetails({ viewRef }: RegionDetailsProps) {
  const selected = useAtomValue(selectedRegionAtom);
  const hovered = useAtomValue(hoveredRegionAtom);
  const view = viewRef.current;
  const islandName =
    selected && view && selected.plane === view.currentPlane
      ? (view.islandNameAt(selected) ?? selected.island)
      : selected?.island;

  const rows: [string, string][] = selected
    ? [
        ['Name', selected.name ?? '—'],
        [
          'Koordinaten',
          `(${selected.x}, ${selected.y}) · Ebene ${selected.plane}`,
        ],
        ['Terrain', selected.terrainRaw ?? TERRAIN_LABELS[selected.terrain]],
        ['ID', selected.id ?? '—'],
      ]
    : [];

  if (selected && islandName) rows.push(['Insel', islandName]);
  if (selected?.island && islandName !== selected.island)
    rows.push(['Insel (CR)', selected.island]);
  if (selected?.harbor) rows.push(['Hafen', `Größe ${selected.harbor.size}`]);
  if (selected?.lighthouses && selected.lighthouses.length > 0)
    rows.push([
      'Leuchttürme',
      selected.lighthouses
        .map((lighthouse) => `Größe ${lighthouse.size}`)
        .join(', '),
    ]);
  if (selected?.ships && selected.ships.length > 0)
    rows.push(['Schiffe', selected.ships.map(shipText).join('; ')]);
  const monsters = selected && monsterText(selected);
  if (monsters) rows.push(['Monster', monsters]);
  if (selected?.shipTravel) rows.push(['Durchschiffung', 'ja']);

  return (
    <SidebarFold id="regionbox" title="Region" setting="regionOpen">
      <dl
        id="detail"
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm"
      >
        {selected ? (
          rows.map(([label, value]) => (
            <DetailRow key={label} label={label} value={value} />
          ))
        ) : (
          <Fragment>
            <dt className="text-muted">—</dt>
            <dd className="break-words">Hex anklicken</dd>
          </Fragment>
        )}
      </dl>
      {hovered && (
        <p className="mt-2 text-xs text-muted">
          Hover: {hovered.x}, {hovered.y}
        </p>
      )}
    </SidebarFold>
  );
}
