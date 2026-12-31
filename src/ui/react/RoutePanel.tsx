import { useAtom, useAtomValue } from 'jotai';
import { Trash2, Undo2 } from 'lucide-react';

import { ROUTE_DIRS } from '../../route/route.ts';
import { mayDepart } from '../../route/ship.ts';
import {
  overlayToolAtom,
  routeUndoAtom,
  routeWayAtom,
  shipChoiceAtom,
  shipStateAtom,
} from '../../state.ts';
import type { RouteWay } from '../calculator.ts';
import { CoastPicker } from './CoastPicker.tsx';
import { Button, ToggleGroup, ToggleSet, Tooltip } from './primitives.tsx';
import { ToolPanel } from './ToolPanel.tsx';

const WAYS: { value: RouteWay['base']; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'land', label: 'Land' },
  { value: 'sea', label: 'See' },
];

/** Panel des Routen-Werkzeugs: Wegart, Schiff und Rückgängig. */
export function RoutePanel({
  onUndo,
  onClear,
}: {
  onUndo: () => void;
  onClear: () => void;
}) {
  const active = useAtomValue(overlayToolAtom) === 'route';
  const can = useAtomValue(routeUndoAtom);
  const [way, setWay] = useAtom(routeWayAtom);
  const ship = useAtomValue(shipStateAtom);
  const [choice, setChoice] = useAtom(shipChoiceAtom);

  return (
    <ToolPanel id="routepanel" label="Routen-Werkzeug" active={active}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-muted uppercase">Route</h2>
        <div className="flex gap-1.5">
          <Tooltip label="Letztes Ziel zurücknehmen · Strg+Z">
            <Button
              variant="outline"
              size="icon"
              id="routeundo"
              aria-label="Letztes Ziel zurücknehmen"
              disabled={!can.undo}
              onClick={onUndo}
            >
              <Undo2 size={14} aria-hidden="true" />
            </Button>
          </Tooltip>
          <Tooltip label="Route löschen">
            <Button
              variant="outline"
              size="icon"
              id="routeclear"
              aria-label="Route löschen"
              disabled={!can.clear}
              onClick={onClear}
            >
              <Trash2 size={14} aria-hidden="true" />
            </Button>
          </Tooltip>
        </div>
      </div>
      <div className="flex">
        <ToggleGroup
          label="Wegart"
          value={way.base}
          options={WAYS}
          onValueChange={(base) => setWay({ ...way, base })}
        />
      </div>
      <div className="flex">
        <ToggleSet
          label="Schiff und Weg"
          options={[
            {
              label: 'An der Küste',
              hint: 'Seewege bleiben möglichst an der Küste',
              pressed: way.coast,
              disabled: way.base === 'land',
              onPressedChange: (coast) => setWay({ ...way, coast }),
            },
            {
              label: 'Boot',
              hint: 'Ein Boot legt überall an',
              pressed: ship?.boat ?? choice.boat ?? false,
              disabled: way.base === 'land',
              onPressedChange: (boat) =>
                setChoice((current) => ({ ...current, boat })),
            },
          ]}
        />
      </div>
      {ship && way.base !== 'land' && (
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-xs text-muted">
            Schiff in{' '}
            <strong id="shipplace" className="font-semibold text-text">
              {ship.place}
            </strong>
          </legend>
          <CoastPicker
            coast={ship.coast}
            reported={ship.offered}
            onChange={(coast) =>
              setChoice((current) => ({
                ...current,
                coast: { at: ship.at, coast },
              }))
            }
          />
          <p id="shipdeparture" className="text-[11px] text-muted">
            Ablegen:{' '}
            {ship.coast === null
              ? 'jede Richtung'
              : ROUTE_DIRS.filter((_, dir) => mayDepart(ship.coast, dir))
                  .map((dir) => dir.token)
                  .join(', ')}
          </p>
        </fieldset>
      )}
    </ToolPanel>
  );
}
