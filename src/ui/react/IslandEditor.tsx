import { useAtomValue, useSetAtom } from 'jotai';
import { Save } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';

import { browserStore } from '../../persistence.ts';
import { islandKey, parseIslandKey } from '../../render/islands.ts';
import type { MapView } from '../../render/map-view.ts';
import { saveIslandNames } from '../../settings.ts';
import {
  islandRenamesAtom,
  reportAtom,
  selectedRegionAtom,
  statusAtom,
} from '../../state.ts';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from './input-group.tsx';
import { SidebarFold } from './SidebarPanels.tsx';

interface IslandEditorProps {
  viewRef: RefObject<MapView | null>;
}

/** Rename the landmass of the selected region, not of the hovered one. */
export function IslandEditor({ viewRef }: IslandEditorProps) {
  const report = useAtomValue(reportAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const setRenames = useSetAtom(islandRenamesAtom);
  const setStatus = useSetAtom(statusAtom);
  const view = viewRef.current;
  const landmass =
    view && selected && selected.plane === view.currentPlane
      ? view.islandAt(selected)
      : undefined;
  const key = landmass ? islandKey(landmass.cells) : '';
  const currentName = landmass?.name ?? '';
  const selectionKey = selected
    ? `${selected.x},${selected.y},${selected.plane}`
    : '';
  const [draft, setDraft] = useState(currentName);

  useEffect(() => {
    setDraft(selectionKey ? currentName : '');
  }, [currentName, selectionKey]);

  function commit(): void {
    if (!report || !landmass || !key) return;
    const name = draft.trim();
    if (name === currentName) return;

    const next = new Map(renames);
    // an island that grew may carry an older anchor: one name per island
    for (const old of renames.keys()) {
      const at = parseIslandKey(old);
      if (
        at &&
        landmass.cells.some(
          (r) => r.x === at.x && r.y === at.y && r.plane === at.plane,
        )
      )
        next.delete(old);
    }
    if (name) next.set(key, name);
    try {
      saveIslandNames(report.summary.game ?? '', next, browserStore());
    } catch {
      // The session rename still works when storage is blocked.
    }
    view?.setIslandNames(next);
    setRenames(next);
    setStatus(
      name
        ? `Insel umbenannt: ${currentName || 'unbenannt'} → ${name}`
        : `Umbenennung zurückgenommen: ${currentName || 'unbenannt'}`,
    );
  }

  const disabled = !report || !landmass;
  const placeholder = selected
    ? 'keine Insel: hier ist Meer oder Feuerwand'
    : 'keine Region gewählt';

  return (
    <SidebarFold id="islandbox" title="Inselname" setting="islandOpen">
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <label htmlFor="islandname" className="sr-only">
          Inselname
        </label>
        <InputGroup className="h-8">
          <InputGroupInput
            id="islandname"
            className="h-8"
            value={draft}
            disabled={disabled}
            placeholder={
              landmass
                ? `unbenannte Insel (${landmass.cells.length} Hex)`
                : placeholder
            }
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                setDraft(currentName);
              }
            }}
          />
          <InputGroupAddon align="inline-end" className="py-0">
            <InputGroupButton
              type="submit"
              variant="ghost"
              size="icon-sm"
              aria-label="Speichern"
              title="Speichern"
              disabled={disabled || draft.trim() === currentName}
            >
              <Save size={16} aria-hidden="true" />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
        {landmass && (
          <InputGroupText className="text-xs">
            {landmass.cells.length} Hex
            {renames.has(key) ? ' · im Browser umbenannt' : ''}
          </InputGroupText>
        )}
      </form>
    </SidebarFold>
  );
}
