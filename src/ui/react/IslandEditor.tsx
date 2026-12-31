import { useAtomValue, useSetAtom } from 'jotai';
import { Save } from 'lucide-react';
import { type RefObject, useEffect, useState } from 'react';

import { browserStore } from '../../persistence.ts';
import { partsOfLand, pinCells, unpinCells } from '../../render/island-edit.ts';
import {
  appliedName,
  islandKey,
  isPin,
  type Rename,
  renameName,
} from '../../render/islands.ts';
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
import { Button } from './primitives.tsx';
import { SidebarFold } from './SidebarFold.tsx';
import { SplitLands } from './SplitLands.tsx';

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
  // an island that grew may carry an older anchor: all of them are its names
  const own = new Set(
    landmass?.cells.map((r) => `${r.x},${r.y},${r.plane}`) ?? [],
  );
  const stored = [...renames].filter(([old]) => own.has(old));
  const reported = landmass?.reported;
  const renamed = stored.some(
    ([, rename]) => appliedName(rename, reported) === currentName,
  );
  // a typed name the report has since overtaken
  const former = stored.find(
    ([, rename]) =>
      appliedName(rename, reported) === undefined &&
      renameName(rename) !== currentName,
  )?.[1];
  const selectionKey = selected
    ? `${selected.x},${selected.y},${selected.plane}`
    : '';
  const [draft, setDraft] = useState(currentName);

  useEffect(() => {
    setDraft(selectionKey ? currentName : '');
  }, [currentName, selectionKey]);

  const parts = view && landmass ? partsOfLand(view.islandMap, landmass) : [];
  const landCells = parts.flatMap((part) => part.cells);
  const landPinned = landCells.some((r) => {
    const rename = renames.get(`${r.x},${r.y},${r.plane}`);
    return rename !== undefined && isPin(rename);
  });
  const mergedName = draft.trim() || currentName;

  function save(next: Map<string, Rename>, status: string): void {
    if (!report) return;
    try {
      saveIslandNames(report.summary.game ?? '', next, browserStore());
    } catch {
      // The session rename still works when storage is blocked.
    }
    view?.setIslandNames(next);
    setRenames(next);
    setStatus(status);
  }

  /** Put `rename` in place of everything stored for this island. */
  function store(rename: Rename | undefined, status: string): void {
    if (!report || !landmass || !key) return;
    const next = new Map(renames);
    for (const [old] of stored) next.delete(old);
    if (rename) next.set(key, rename);
    save(next, status);
  }

  const pinned = stored.some(([, rename]) => isPin(rename));

  function commit(): void {
    const name = draft.trim();
    if (name === currentName) return;
    // hand-set hexes carry their name themselves: rename them all
    if (pinned && name && view && landmass) {
      save(
        pinCells(renames, view.currentRegions, landmass.cells, name),
        `Insel umbenannt: ${currentName || 'unbenannt'} → ${name}`,
      );
      return;
    }
    store(
      name ? { name, was: [reported ?? ''] } : undefined,
      name
        ? `Insel umbenannt: ${currentName || 'unbenannt'} → ${name}`
        : `Umbenennung zurückgenommen: ${currentName || 'unbenannt'}`,
    );
  }

  function takeOver(): void {
    if (former === undefined || typeof former === 'string') return;
    store(
      { name: former.name, was: [...former.was, reported ?? ''] },
      `Insel umbenannt: ${currentName} → ${former.name}`,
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
            {renamed ? ' · im Browser umbenannt' : ''}
          </InputGroupText>
        )}
        {parts.length > 1 && mergedName && (
          <Button
            id="islandmerge"
            size="row"
            className="w-full"
            onClick={() => {
              if (!view) return;
              save(
                pinCells(renames, view.currentRegions, landCells, mergedName),
                `Ganze Landmasse heißt ${mergedName}`,
              );
            }}
          >
            Ganze Landmasse: {mergedName}
          </Button>
        )}
        {landPinned && (
          <Button
            id="islandunpin"
            size="row"
            className="w-full"
            onClick={() =>
              save(unpinCells(renames, landCells), 'Aufteilung zurückgenommen')
            }
          >
            Aufteilung zurücknehmen
          </Button>
        )}
        {former !== undefined && (
          <InputGroupText className="text-xs">
            früher: {renameName(former)}
            <button
              type="button"
              id="islandformer"
              className="cursor-pointer underline"
              onClick={takeOver}
            >
              übernehmen
            </button>
          </InputGroupText>
        )}
      </form>
      <SplitLands viewRef={viewRef} />
    </SidebarFold>
  );
}
