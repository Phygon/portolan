import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useState } from 'react';

import { browserStore } from '../../persistence.ts';
import { pinCells } from '../../render/island-edit.ts';
import { saveIslandNames } from '../../settings.ts';
import {
  islandRenamesAtom,
  mapViewAtom,
  markedRegionsAtom,
  reportAtom,
  statusAtom,
} from '../../state.ts';
import { Button } from './primitives.tsx';

/** Markierte Hexe zu einer eigenen Insel machen oder einer zuschlagen (§19). */
export function SelectionIsland() {
  const view = useAtomValue(mapViewAtom);
  const marked = useAtomValue(markedRegionsAtom);
  const report = useAtomValue(reportAtom);
  const [renames, setRenames] = useAtom(islandRenamesAtom);
  const setStatus = useSetAtom(statusAtom);
  const [draft, setDraft] = useState('');
  if (marked.length === 0) return null;

  function assign(): void {
    const name = draft.trim();
    if (!name || !view || !report) return;
    const land = marked.filter((r) => view.islandAt(r));
    const next = pinCells(renames, view.currentRegions, land, name);
    try {
      saveIslandNames(report.summary.game ?? '', next, browserStore());
    } catch {
      // Die Namen gelten auch ohne Speicher für diese Sitzung.
    }
    view.setIslandNames(next);
    setRenames(next);
    view.clearSelection();
    setStatus(`${land.length} Hex gehören zu ${name}`);
  }

  return (
    <form
      id="select-island"
      className="grid gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        assign();
      }}
    >
      <label htmlFor="select-island-name" className="text-[11px] text-muted">
        Zur Insel
      </label>
      <input
        id="select-island-name"
        className="h-8 min-w-0 rounded-md border border-line bg-control px-2 text-xs"
        value={draft}
        placeholder="Inselname"
        onChange={(event) => setDraft(event.target.value)}
      />
      <Button type="submit" size="row" disabled={!draft.trim()}>
        Als Insel benennen
      </Button>
    </form>
  );
}
