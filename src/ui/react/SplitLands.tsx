import { useAtomValue } from 'jotai';
import { useMemo, useState } from 'react';

import { splitLands } from '../../render/island-edit.ts';
import { resolveIslands } from '../../render/islands.ts';
import {
  islandRenamesAtom,
  mapViewAtom,
  planeAtom,
  reportAtom,
} from '../../state.ts';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from './primitives.tsx';

const SHOWN = 30;

/** Durchklickliste der Landmassen mit mehreren Inselnamen (§19). */
export function SplitLands() {
  const view = useAtomValue(mapViewAtom);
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
    <Collapsible
      id="splitlands"
      className="text-xs"
      open={open}
      onOpenChange={setOpen}
    >
      <CollapsibleTrigger className="text-muted">
        Geteilte Landmassen ({lands.length})
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="-mx-1 max-h-48 overflow-y-auto p-1">
          {lands.slice(0, SHOWN).map((parts) => {
            const first = parts[0]!.cells[0]!;
            return (
              <li key={`${first.x},${first.y}`}>
                <Button
                  variant="ghost"
                  size="row"
                  className="min-h-0 w-full border-0 px-1 py-0.5 text-text"
                  onClick={() => {
                    view?.selectRegion(first);
                    view?.flyToCell(first.x, first.y);
                  }}
                >
                  {parts.map((part) => part.name).join(' / ')}
                </Button>
              </li>
            );
          })}
        </ul>
        {lands.length > SHOWN && (
          <p className="text-muted">… und {lands.length - SHOWN} weitere</p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
