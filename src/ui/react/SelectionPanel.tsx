import { useAtomValue, useSetAtom } from 'jotai';

import {
  expandIslands,
  extendSelection,
  invertSelection,
  selectAll,
  selectAllIslands,
  selectionKey,
} from '../../render/selection.ts';
import { clampFreeCells } from '../../render/zones.ts';
import {
  mapViewAtom,
  markedRegionsAtom,
  overlayToolAtom,
  statusAtom,
} from '../../state.ts';
import { Button } from './primitives.tsx';
import { SelectionIsland } from './SelectionIsland.tsx';
import { SelectionTerritory } from './SelectionTerritory.tsx';
import { ToolPanel } from './ToolPanel.tsx';

/** Flüchtige Regions-Auswahl der aktuellen Ebene (DESIGN.md §14). */
export function SelectionPanel() {
  const view = useAtomValue(mapViewAtom);
  const marked = useAtomValue(markedRegionsAtom);
  const overlayTool = useAtomValue(overlayToolAtom);
  const setOverlayTool = useSetAtom(overlayToolAtom);
  const setStatus = useSetAtom(statusAtom);
  const active = overlayTool === 'select';
  const count = view?.selectionCount ?? marked.length;
  const regions = view?.currentRegions ?? [];
  const currentSelection = (): Set<string> => {
    if (!view) return new Set();
    return new Set(
      view
        .selectionRegions()
        .map((region) => selectionKey(region.x, region.y, region.plane)),
    );
  };

  return (
    <ToolPanel id="selectpanel" label="Auswahl-Werkzeug" active={active}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
          Auswahl
        </span>
        <span
          id="selectcount"
          aria-live="polite"
          className="min-h-[1.5em] text-[11px] leading-[1.5] text-muted tabular-nums"
        >
          {count > 0 ? `${count} markiert` : ''}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <Button
          id="select-none"
          size="row"
          onClick={() => view?.clearSelection()}
        >
          Keine
        </Button>
        <Button
          id="select-all"
          size="row"
          onClick={() => view?.setSelection(selectAll(regions))}
        >
          Alle
        </Button>
        <Button
          id="select-invert"
          size="row"
          onClick={() =>
            view?.setSelection(invertSelection(currentSelection(), regions))
          }
        >
          Invertieren
        </Button>
        <Button
          id="select-islands-all"
          size="row"
          onClick={() => view?.setSelection(selectAllIslands(regions))}
        >
          Alle Inseln
        </Button>
        <Button
          id="select-extend"
          disabled={count === 0}
          size="row"
          onClick={() =>
            view?.setSelection(extendSelection(currentSelection(), regions))
          }
        >
          Erweitern (+1 Ring)
        </Button>
        <Button
          id="select-expand-islands"
          disabled={count === 0}
          size="row"
          onClick={() =>
            view?.setSelection(expandIslands(currentSelection(), regions))
          }
        >
          Inseln (ganze Landmasse)
        </Button>
        <Button
          id="select-to-zone"
          disabled={count === 0}
          size="row"
          className="col-span-2"
          onClick={() => {
            if (!view) return;
            const marked = view.selectionRegions();
            if (marked.length === 0) return;
            const cells = clampFreeCells(
              marked.map((region) => [region.x, region.y] as [number, number]),
            );
            // Erst den Renderer-Modus setzen, damit onZoneSelect den frischen
            // Beschriftungs-Fokus auslöst; das Atom folgt für die Shell.
            view.setOverlayTool('zone');
            setOverlayTool('zone');
            view.addFreeZone(cells);
            view.clearSelection();
            setStatus(
              cells.length < marked.length
                ? `Zone mit ${cells.length} Hex erstellt (von ${marked.length} markiert)`
                : `Zone mit ${cells.length} Hex erstellt`,
            );
          }}
        >
          In Zone umwandeln
        </Button>
      </div>
      <SelectionIsland />
      <SelectionTerritory />
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Klick: Hex umschalten · Drag: malen · Rechts-Drag: Karte verschieben ·
        Esc oder Rechtsklick: beenden
      </p>
    </ToolPanel>
  );
}
