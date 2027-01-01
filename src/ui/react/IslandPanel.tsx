import { useAtomValue, useSetAtom } from 'jotai';
import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { Region } from '../../model.ts';

import { browserStore } from '../../persistence.ts';
import { partsOfLand, pinCells, unpinCells } from '../../render/island-edit.ts';
import {
  appliedName,
  islandKey,
  isPin,
  type Rename,
  renameName,
} from '../../render/islands.ts';
import { saveIslandNames } from '../../settings.ts';
import {
  islandRenamesAtom,
  mapViewAtom,
  overlayToolAtom,
  reportAtom,
  selectedRegionAtom,
  statusAtom,
} from '../../state.ts';
import {
  Button,
  ButtonGroup,
  Input,
  PanelTitle,
  Tooltip,
} from './primitives.tsx';
import { SplitLands } from './SplitLands.tsx';
import { ToolPanel } from './ToolPanel.tsx';

/** Insel-Werkzeug (§19): die gewählte Insel benennen, Felder dazumalen,
 * neue Inseln anlegen. */
export function IslandPanel() {
  const report = useAtomValue(reportAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const setRenames = useSetAtom(islandRenamesAtom);
  const setStatus = useSetAtom(statusAtom);
  const view = useAtomValue(mapViewAtom);
  const active = useAtomValue(overlayToolAtom) === 'island';
  const [newName, setNewName] = useState('');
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
      renameName(rename) !== '' &&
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
    // an empty field removes the name, the report's too
    store(
      name || reported !== undefined
        ? { name, was: [reported ?? ''] }
        : undefined,
      name
        ? `Insel umbenannt: ${currentName || 'unbenannt'} → ${name}`
        : `Inselname entfernt: ${currentName}`,
    );
  }

  function takeOver(): void {
    if (former === undefined || typeof former === 'string') return;
    store(
      { name: former.name, was: [...former.was, reported ?? ''] },
      `Insel umbenannt: ${currentName} → ${former.name}`,
    );
  }

  useEffect(() => {
    if (!active) setNewName('');
  }, [active]);

  /** A click picks an island, a drag (or Shift+click) paints hexes to it. */
  function stroke(regions: Region[], shift: boolean): void {
    if (!view) return;
    const first = regions[0]!;
    const fresh = newName.trim();
    if (!fresh && regions.length === 1 && !shift) {
      view.selectRegion(first);
      return;
    }
    const chosen =
      selected && selected.plane === view.currentPlane ? landmass : undefined;
    const target = chosen ?? view.islandAt(first);
    const name = fresh || target?.name;
    if (!name) {
      view.selectRegion(first);
      setStatus('Erst der Insel einen Namen geben, dann Felder malen');
      return;
    }
    const added = fresh
      ? regions
      : regions.filter((r) => view.islandAt(r) !== target);
    if (!chosen || fresh) view.selectRegion(first);
    if (added.length === 0) return;
    save(
      pinCells(renames, view.currentRegions, added, name),
      `${added.length} Hex gehören zu ${name}`,
    );
    setNewName('');
  }

  useEffect(() => {
    if (!view) return;
    view.onIslandStroke = stroke;
    return () => {
      view.onIslandStroke = null;
    };
  });

  const disabled = !report || !landmass;
  const placeholder = selected
    ? 'keine Insel: hier ist Meer oder Feuerwand'
    : 'keine Region gewählt';

  return (
    <ToolPanel id="islandpanel" label="Insel-Werkzeug" active={active}>
      <PanelTitle>Insel</PanelTitle>
      <form
        className="min-w-0 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <label htmlFor="islandname" className="sr-only">
          Inselname
        </label>
        <ButtonGroup>
          <Input
            id="islandname"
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
          <Tooltip label="Speichern">
            <Button
              type="submit"
              size="icon"
              aria-label="Speichern"
              disabled={disabled || draft.trim() === currentName}
            >
              <Save size={16} aria-hidden="true" />
            </Button>
          </Tooltip>
        </ButtonGroup>
        {landmass && (
          <p className="flex items-center gap-2 text-xs text-muted">
            {landmass.cells.length} Hex
            {renamed
              ? currentName
                ? ' · im Browser umbenannt'
                : ' · Name entfernt'
              : ''}
          </p>
        )}
        {renamed && reported !== undefined && reported !== currentName && (
          <p className="flex items-center gap-2 text-xs text-muted">
            im Bericht: {reported}
            <Button
              variant="link"
              size="inline"
              id="islandrestore"
              onClick={() =>
                store(undefined, `Name aus dem Bericht: ${reported}`)
              }
            >
              wiederherstellen
            </Button>
          </p>
        )}
        {parts.length > 1 && mergedName && (
          <Button
            variant="outline"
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
            variant="outline"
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
          <p className="flex items-center gap-2 text-xs text-muted">
            früher: {renameName(former)}
            <Button
              variant="link"
              size="inline"
              id="islandformer"
              onClick={takeOver}
            >
              übernehmen
            </Button>
          </p>
        )}
      </form>
      <label htmlFor="islandnew" className="text-[11px] text-muted">
        Neue Insel
      </label>
      <Input
        id="islandnew"
        value={newName}
        placeholder="Name, dann Felder malen"
        onChange={(event) => setNewName(event.target.value)}
      />
      <SplitLands />
      <p className="text-[11px] leading-snug text-muted text-pretty">
        Klick: Insel wählen · Ziehen oder Shift+Klick: Felder zur Insel malen ·
        Esc oder Rechtsklick: beenden
      </p>
    </ToolPanel>
  );
}
