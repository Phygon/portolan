import { useAtomValue } from 'jotai';
import { type RefObject, useMemo, useState } from 'react';

import { splitLands } from '../../render/island-edit.ts';
import { resolveIslands } from '../../render/islands.ts';
import type { MapView } from '../../render/map-view.ts';
import { islandRenamesAtom, planeAtom, reportAtom } from '../../state.ts';

const SHOWN = 30;

/** Durchklickliste der Landmassen mit mehreren Inselnamen (§19). */
export function SplitLands({
  viewRef,
}: {
  viewRef: RefObject<MapView | null>;
}) {
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const [open, setOpen] = useState(false);
  const lands = useMemo(() => {
    const regions = report?.summary.regions.filter((r) => r.plane === plane);
    return regions ? splitLands(resolveIslands(regions, renames)) : [];
  }, [report, plane, renames]);
  if (lands.length === 0) return null;

  return (
    <details
      id="splitlands"
      className="mt-2 text-xs"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-muted">
        Geteilte Landmassen ({lands.length})
      </summary>
      <ul className="mt-1 max-h-48 overflow-y-auto">
        {lands.slice(0, SHOWN).map((parts) => {
          const first = parts[0]!.cells[0]!;
          return (
            <li key={`${first.x},${first.y}`}>
              <button
                type="button"
                className="w-full cursor-pointer rounded px-1 py-0.5 text-left hover:bg-control"
                onClick={() => {
                  viewRef.current?.selectRegion(first);
                  viewRef.current?.flyToCell(first.x, first.y);
                }}
              >
                {parts.map((part) => part.name).join(' / ')}
              </button>
            </li>
          );
        })}
      </ul>
      {lands.length > SHOWN && (
        <p className="text-muted">… und {lands.length - SHOWN} weitere</p>
      )}
    </details>
  );
}
