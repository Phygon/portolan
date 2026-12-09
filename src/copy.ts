import { type Region, TERRAIN_LABELS } from './model.ts';

/** One entry of the right-click copy menu: its label and the text it copies. */
export interface CopyEntry {
  label: string;
  value: string;
}

/**
 * What the right-click copy menu offers for a region, in menu order. The
 * coordinate copies as `x,y` — csmapfx's clipboard format (its popup's
 * „Koordinaten“ entry, `map.cpp`) — not the detail panel's `(x, y) · Ebene n`.
 * Entries with no value (no name, no island) are left out, like csmapfx's
 * popup, which only lists fields the block actually carries. The island name
 * is passed in resolved (after the `Insel` flood and the sidebar renames).
 */
export function copyEntries(
  region: Region,
  islandName: string | undefined,
): CopyEntry[] {
  const entries: CopyEntry[] = [
    { label: 'Koordinaten', value: `${region.x},${region.y}` },
  ];
  if (region.name) entries.push({ label: 'Name', value: region.name });
  entries.push({
    label: 'Terrain',
    value: region.terrainRaw ?? TERRAIN_LABELS[region.terrain],
  });
  if (islandName) entries.push({ label: 'Insel', value: islandName });
  return entries;
}
