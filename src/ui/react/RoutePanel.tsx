import { useAtom, useAtomValue, useSetAtom } from 'jotai';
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
import { Button, Checkbox, ToggleGroup, Tooltip } from './primitives.tsx';
import { ToolPanel } from './ToolPanel.tsx';

const WAYS: { value: RouteWay['base']; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'land', label: 'Land' },
  { value: 'sea', label: 'See' },
];

/** die sechs Küsten wie auf der Karte, „alle“ in der Mitte */
const COASTS = [0, null, 1, 5, 'any', 2, 4, null, 3] as const;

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
  const setChoice = useSetAtom(shipChoiceAtom);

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
      <Checkbox
        id="routecoast"
        checked={way.coast}
        disabled={way.base === 'land'}
        onChange={(coast) => setWay({ ...way, coast })}
      >
        An der Küste
      </Checkbox>
      {ship && way.base !== 'land' && (
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-xs text-muted">
            Schiff liegt an der Küste
          </legend>
          <div className="grid grid-cols-3 gap-1">
            {COASTS.map((entry, index) => {
              if (entry === null)
                // biome-ignore lint/suspicious/noArrayIndexKey: feste Lücken im Raster
                return <span key={index} />;
              const coast = entry === 'any' ? null : entry;
              const token =
                coast === null ? 'alle' : (ROUTE_DIRS[coast]?.token ?? '');
              const reported = coast !== null && ship.offered.includes(coast);
              return (
                <Button
                  key={token}
                  variant="outline"
                  size="sm"
                  aria-pressed={ship.coast === coast}
                  aria-description={reported ? 'laut Bericht' : undefined}
                  className={reported ? 'font-bold underline' : ''}
                  onClick={() =>
                    setChoice((current) => ({
                      ...current,
                      coast: { at: ship.at, coast },
                    }))
                  }
                >
                  {token}
                </Button>
              );
            })}
          </div>
          <p id="shipdeparture" className="text-[11px] text-muted">
            Ablegen:{' '}
            {ship.coast === null
              ? 'jede Richtung'
              : ROUTE_DIRS.filter((_, dir) => mayDepart(ship.coast, dir))
                  .map((dir) => dir.token)
                  .join(', ')}
          </p>
          <Checkbox
            id="routeboat"
            checked={ship.boat}
            onChange={(boat) => setChoice((current) => ({ ...current, boat }))}
          >
            Boot (legt überall an)
          </Checkbox>
        </fieldset>
      )}
    </ToolPanel>
  );
}
