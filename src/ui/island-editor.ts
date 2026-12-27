import type { CrSummary } from '../cr/parse.ts';
import type { Region } from '../model.ts';
import { islandKey } from '../render/islands.ts';
import type { MapView } from '../render/map-view.ts';
import { type FlagStore, saveIslandName } from '../settings.ts';
import { $ } from './dom.ts';

export interface IslandEditorUIOptions {
  view: MapView;
  store: FlagStore | undefined;
  getReport: () => string | null;
  getRenames: () => Map<string, string>;
  getSelected: () => Region | null;
  getSummary: () => CrSummary | null;
  renderDetail: (region: Region | null) => void;
  renderLegend: (summary: CrSummary) => void;
  updateExport: () => void;
}

export interface IslandEditorUI {
  render(region: Region | null): void;
}

export function setupIslandEditor({
  view,
  store,
  getReport,
  getRenames,
  getSelected,
  getSummary,
  renderDetail,
  renderLegend,
  updateExport,
}: IslandEditorUIOptions): IslandEditorUI {
  const islandInput = $<HTMLInputElement>('islandname');
  const islandSave = $<HTMLButtonElement>('islandsave');
  const islandHint = $<HTMLSpanElement>('islandhint');
  const loading = $<HTMLDivElement>('loading');
  const statusEl = $<HTMLSpanElement>('status');
  let editing: { key: string; name: string } | undefined;

  /** The editor belongs to the selected region's landmass, not to the hover. */
  function render(region: Region | null): void {
    const landmass = view.islandAt(region);
    if (!landmass) {
      editing = undefined;
      islandInput.disabled = true;
      islandInput.value = '';
      islandInput.placeholder = region
        ? 'keine Insel: hier ist Meer oder Feuerwand'
        : 'keine Region gewählt';
      islandSave.disabled = true;
      islandHint.textContent = '';
      updateExport(); // the "gewählte Insel" export only exists while an island is selected
      return;
    }

    const key = islandKey(landmass.cells);
    editing = { key, name: landmass.name ?? '' };
    islandInput.disabled = false;
    islandInput.value = landmass.name ?? '';
    islandInput.placeholder = `unbenannte Insel (${landmass.cells.length} Hex)`;
    islandHint.textContent = `${landmass.cells.length} Hex${getRenames().has(key) ? ' · im Browser umbenannt' : ''}`;
    syncSave();
    updateExport();
  }

  function syncSave(): void {
    islandSave.disabled = !editing || islandInput.value.trim() === editing.name;
  }

  /**
   * Apply the typed name to the map and keep it: the label, the hover status line
   * and the detail rows all read the landmass name, so re-resolving the islands is
   * enough to make the change visible everywhere.
   */
  function commit(): void {
    if (!editing) return;
    const { key, name: before } = editing;
    const name = islandInput.value.trim();
    if (name === before) return;

    const renames = getRenames();
    if (name) renames.set(key, name);
    else renames.delete(key);
    const report = getReport();
    if (report) saveIslandName(report, key, name, store);
    view.setIslandNames(renames);

    renderDetail(getSelected());
    const summary = getSummary();
    if (summary) renderLegend(summary); // der Inselname steht auch im Terrain-Panel-Kopf
    if (!loading.hidden) return;
    const where = `Ebene ${key.slice(key.lastIndexOf(',') + 1)}, Hex ${key.slice(0, key.lastIndexOf(','))}`;
    statusEl.textContent = name
      ? `Insel umbenannt: ${before || 'unbenannt'} → ${name} (${where})`
      : `Umbenennung zurückgenommen: ${before || 'unbenannt'} (${where})`;
  }

  islandInput.addEventListener('input', syncSave);
  islandInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      render(getSelected()); // throw away what was typed
    }
  });
  islandSave.addEventListener('click', commit);

  return { render };
}
