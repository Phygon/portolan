import { useAtom, useAtomValue, useSetAtom } from 'jotai';

import { browserStore } from '../../persistence.ts';
import {
  groupColors,
  paintHex,
  type TerritoryState,
  unpaint,
} from '../../render/territory.ts';
import { saveTerritories, TERRITORY_SAVE_FAILED } from '../../settings.ts';
import {
  markedRegionsAtom,
  planeAtom,
  reportAtom,
  statusAtom,
  territoriesAtom,
} from '../../state.ts';
import { Button } from './primitives.tsx';
import { swatchBackground } from './swatch.ts';

/** Markierte Hexe einem Gebiet geben, auch Teile einer Insel (§16). */
export function SelectionTerritory() {
  const marked = useAtomValue(markedRegionsAtom);
  const plane = useAtomValue(planeAtom);
  const game = useAtomValue(reportAtom)?.summary.game ?? '';
  const [state, setState] = useAtom(territoriesAtom);
  const setStatus = useSetAtom(statusAtom);
  if (marked.length === 0 || state.groups.length === 0) return null;

  function store(next: TerritoryState, status: string): void {
    setState(next);
    const saved = saveTerritories(next, game, browserStore());
    setStatus(saved ? status : TERRITORY_SAVE_FAILED);
  }

  return (
    <fieldset id="select-territory" className="grid gap-1.5">
      <legend className="mb-1 text-[11px] text-muted">Zum Gebiet</legend>
      {state.groups.map((group) => (
        <Button
          variant="outline"
          key={group.id}
          size="row"
          onClick={() =>
            store(
              marked.reduce(
                (next, r) => paintHex(next, plane, r.x, r.y, group.id),
                state,
              ),
              `${marked.length} Hex zu „${group.name}“`,
            )
          }
        >
          <span
            aria-hidden="true"
            className="size-3 flex-none rounded-sm"
            style={{
              background: swatchBackground(groupColors(group, state.groups)),
            }}
          />
          {group.name}
        </Button>
      ))}
      <Button
        variant="outline"
        size="row"
        onClick={() =>
          store(
            unpaint(state, plane, marked),
            `${marked.length} Hex wieder wie ihre Insel`,
          )
        }
      >
        Wie die Insel
      </Button>
    </fieldset>
  );
}
