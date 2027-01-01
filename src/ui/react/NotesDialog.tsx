import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useEffect, useState } from 'react';

import { saveBlob } from '../../export/export.ts';
import {
  alignNotes,
  buildNotes,
  mergeNames,
  mergeTerritories,
  type Notes,
  parseNotes,
  serializeNotes,
} from '../../export/notes.ts';
import { browserStore } from '../../persistence.ts';
import {
  saveIslandNames,
  saveTerritories,
  TERRITORY_SAVE_FAILED,
} from '../../settings.ts';
import {
  islandRenamesAtom,
  notesDialogAtom,
  reportAtom,
  statusAtom,
  territoriesAtom,
} from '../../state.ts';
import { Button, buttonVariants, Checkbox } from './primitives.tsx';

/** Inselnamen und Gebiete als Datei sichern oder einlesen (DESIGN.md §17). */
export function NotesDialog() {
  const [mode, setMode] = useAtom(notesDialogAtom);
  const report = useAtomValue(reportAtom);
  const [renames, setRenames] = useAtom(islandRenamesAtom);
  const [territories, setTerritories] = useAtom(territoriesAtom);
  const setStatus = useSetAtom(statusAtom);
  const [names, setNames] = useState(true);
  const [areas, setAreas] = useState(true);
  const [overwrite, setOverwrite] = useState(true);
  const [notes, setNotes] = useState<Notes>();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!mode) return;
    setNames(true);
    setAreas(true);
    setOverwrite(true);
    setNotes(undefined);
    setError('');
  }, [mode]);

  const game = report?.summary.game ?? '';
  const regions = report?.summary.regions ?? [];
  const importing = mode === 'import';
  const merged =
    importing && notes?.names && names
      ? mergeNames(regions, renames, notes.names, !overwrite)
      : undefined;

  async function read(file: File): Promise<void> {
    setNotes(undefined);
    const parsed = parseNotes(await file.text());
    if (!parsed) return setError('Das ist keine Notizen-Datei.');
    if (parsed.game !== game)
      return setError(`Die Datei gehört zum Spiel „${parsed.game}“.`);
    const aligned = alignNotes(parsed, regions);
    if (!aligned)
      return setError(
        'Keine gemeinsame Region: die Koordinaten lassen sich nicht zuordnen.',
      );
    setError('');
    setNotes(aligned);
  }

  function run(): void {
    if (!importing) {
      const out = buildNotes(game, regions, renames, territories, {
        names,
        territories: areas,
      });
      const filename = `notizen-${game.replace(/[^\w-]+/g, '-') || 'karte'}.json`;
      saveBlob(
        new Blob([serializeNotes(out)], { type: 'application/json' }),
        filename,
      );
      setStatus(`Notizen gespeichert: ${filename}`);
    } else {
      let saved = true;
      if (merged) {
        setRenames(merged.names);
        saveIslandNames(game, merged.names, browserStore());
      }
      if (areas && notes?.territories) {
        const next = mergeTerritories(territories, notes.territories, regions);
        setTerritories(next);
        saved = saveTerritories(next, game, browserStore());
      }
      setStatus(saved ? 'Notizen importiert' : TERRITORY_SAVE_FAILED);
    }
    setMode(null);
  }

  const wanted = importing
    ? (names && notes?.names !== undefined) ||
      (areas && notes?.territories !== undefined)
    : names || areas;

  return (
    <BaseDialog.Root
      open={mode !== null}
      onOpenChange={(open) => {
        if (!open) setMode(null);
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-black/60" />
        <BaseDialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <BaseDialog.Popup
            id="notesdlg"
            className="w-[min(380px,calc(100vw-24px))] rounded-md border border-line bg-panel text-text shadow-xl"
          >
            <BaseDialog.Title className="font-heading chart:text-base border-b border-line px-4 py-2.5 text-sm font-semibold">
              {importing ? 'Notizen importieren…' : 'Notizen exportieren…'}
            </BaseDialog.Title>
            <BaseDialog.Description className="sr-only">
              Inselnamen und Gebiete als Datei sichern oder einlesen.
            </BaseDialog.Description>
            <div className="grid gap-2 px-4 py-3 text-sm">
              {importing && (
                <input
                  id="notesfile"
                  type="file"
                  accept=".json,application/json"
                  aria-label="Notizen-Datei"
                  className="text-xs file:mr-2 file:cursor-pointer file:rounded-md file:border file:border-line file:bg-control file:px-3 file:py-1.5 file:text-text"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void read(file);
                  }}
                />
              )}
              <Checkbox id="notesnames" checked={names} onChange={setNames}>
                Inselnamen
              </Checkbox>
              <Checkbox id="notesareas" checked={areas} onChange={setAreas}>
                Gebiete
              </Checkbox>
              {importing && (
                <Checkbox
                  id="notesoverwrite"
                  checked={overwrite}
                  onChange={setOverwrite}
                >
                  Eigene Inselnamen überschreiben
                </Checkbox>
              )}
              <p
                id="notesinfo"
                aria-live="polite"
                className={`min-h-[1.5em] text-xs ${error ? 'text-danger' : 'text-muted'}`}
              >
                {error ||
                  [
                    merged &&
                      `Namen: ${merged.added} neu, ${merged.changed} anders benannt`,
                    areas &&
                      notes?.territories &&
                      `Gebiete: ${notes.territories.groups.length}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
              <BaseDialog.Close
                className={buttonVariants({ variant: 'outline' })}
              >
                Abbrechen
              </BaseDialog.Close>
              <Button
                id="notesrun"
                disabled={!report || !wanted || (importing && !notes)}
                onClick={run}
              >
                {importing ? 'Importieren' : 'Speichern'}
              </Button>
            </div>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
