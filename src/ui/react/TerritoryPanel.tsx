import { useAtom, useAtomValue } from 'jotai';
import { X } from 'lucide-react';
import {
  addGroup,
  MAX_RING,
  removeGroup,
  type TerritoryMode,
  type TerritoryState,
} from '../../render/territory.ts';
import { ZONE_COLORS, zoneColor } from '../../render/zones.ts';
import { saveTerritories } from '../../settings.ts';
import {
  overlayToolAtom,
  reportAtom,
  territoriesAtom,
  territoryGroupAtom,
} from '../../state.ts';
import { Button } from './primitives.tsx';

const MODES: readonly [TerritoryMode, string][] = [
  ['rim', 'Saum'],
  ['fill', 'Fläche'],
];
const RINGS = [...Array(MAX_RING + 1).keys()];
const choice = (on: boolean): string =>
  `h-7 min-h-0 min-w-0 flex-1 justify-center px-0! py-0 text-xs ${on ? 'border-accent! text-accent!' : ''}`;

/** Gebiete-Werkzeug: Gruppen, Meeresbreite und Darstellung (DESIGN.md §16). */
export function TerritoryPanel() {
  const [overlayTool, setOverlayTool] = useAtom(overlayToolAtom);
  const [state, setState] = useAtom(territoriesAtom);
  const [picked, setPicked] = useAtom(territoryGroupAtom);
  const report = useAtomValue(reportAtom);
  const active = overlayTool === 'area';
  const current = state.groups.find((g) => g.id === picked) ?? state.groups[0];
  const change = (next: TerritoryState): void => {
    setState(next);
    saveTerritories(next, report?.summary.game ?? '', window.localStorage);
  };

  return (
    <section
      id="areapanel"
      aria-label="Gebiete-Werkzeug"
      hidden={!active}
      className={
        active
          ? 'absolute right-3 top-3 z-30 grid w-60 gap-2 rounded-md border border-line bg-panel p-2.5 shadow-[0_8px_20px_rgb(0_0_0/0.45)]'
          : 'hidden'
      }
      onContextMenu={(event) => {
        if (!active || event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        setOverlayTool('none');
      }}
    >
      <span className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
        Gebiete
      </span>
      <div id="arealist" className="max-h-44 space-y-1 overflow-y-auto">
        {state.groups.map((group) => (
          <div key={group.id} className="flex items-center gap-1.5">
            <input
              type="radio"
              name="areagroup"
              aria-label={`${group.name} wählen`}
              checked={group.id === current?.id}
              onChange={() => setPicked(group.id)}
            />
            <span
              className="size-3.5 flex-none rounded-sm border border-line"
              style={{ backgroundColor: zoneColor(group.color).hex }}
            />
            <input
              aria-label="Gebietsname"
              className="h-7 min-w-0 flex-1 rounded-md border border-line bg-control px-2 text-sm text-text outline-none focus:border-accent"
              maxLength={60}
              value={group.name}
              onFocus={() => setPicked(group.id)}
              onChange={(event) =>
                change({
                  ...state,
                  groups: state.groups.map((g) =>
                    g.id === group.id ? { ...g, name: event.target.value } : g,
                  ),
                })
              }
            />
            <button
              type="button"
              aria-label={`${group.name} löschen`}
              className="cursor-pointer text-muted hover:text-text"
              onClick={() => change(removeGroup(state, group.id))}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
      {current && (
        <div className="flex flex-wrap gap-1.5">
          {ZONE_COLORS.map((color) => (
            <button
              key={color.id}
              type="button"
              aria-label={`Gebietsfarbe ${color.label}`}
              aria-pressed={current.color === color.id}
              className={`size-5 flex-none cursor-pointer rounded-full border border-line ${
                current.color === color.id ? 'ring-2 ring-white/80' : ''
              }`}
              style={{ backgroundColor: color.hex }}
              onClick={() =>
                change({
                  ...state,
                  groups: state.groups.map((g) =>
                    g.id === current.id ? { ...g, color: color.id } : g,
                  ),
                })
              }
            />
          ))}
        </div>
      )}
      <Button
        id="area-add"
        className="h-8 min-h-0 text-xs"
        onClick={() => {
          const id = `g${Date.now().toString(36)}`;
          change(addGroup(state, id));
          setPicked(id);
        }}
      >
        Neues Gebiet
      </Button>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="w-10">Meer</span>
        {RINGS.map((ring) => (
          <Button
            key={ring}
            aria-label={`${ring} Felder Meer`}
            aria-pressed={state.ring === ring}
            className={choice(state.ring === ring)}
            onClick={() => change({ ...state, ring })}
          >
            {ring}
          </Button>
        ))}
      </div>
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <span className="w-10">Farbe</span>
        {MODES.map(([mode, label]) => (
          <Button
            key={mode}
            aria-pressed={state.mode === mode}
            className={choice(state.mode === mode)}
            onClick={() => change({ ...state, mode })}
          >
            {label}
          </Button>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Klick auf Insel: zuordnen · auf Meer: malen oder wegnehmen · Esc oder
        Rechtsklick: beenden
      </p>
    </section>
  );
}
