import type { CrSummary } from '../cr/parse.ts';
import { cellCenter } from '../render/hex.ts';
import type { MapView, OverlayTool } from '../render/map-view.ts';
import {
  expandIslands,
  extendSelection,
  invertSelection,
  selectAll,
  selectAllIslands,
} from '../render/selection.ts';
import {
  clampFreeCells,
  ZONE_COLORS,
  type ZoneColorId,
  zoneCenter,
  zoneColor,
} from '../render/zones.ts';
import { type FlagStore, savePins, saveUserZones } from '../settings.ts';
import { $, togglePanel } from './dom.ts';

export interface OverlayUIOptions {
  view: MapView;
  store: FlagStore | undefined;
  getReport: () => string | null;
  getSummary: () => CrSummary | null;
  showStatus: (text: string, warn: boolean) => void;
  renderLegend: (summary: CrSummary) => void;
}

export interface OverlayUI {
  renderZoneList(): void;
  renderPinList(): void;
}

export function setupOverlayUI({
  view,
  store,
  getReport,
  getSummary,
  showStatus,
  renderLegend,
}: OverlayUIOptions): OverlayUI {
  const canvas = $<HTMLCanvasElement>('map');
  const zonetoolButton = $<HTMLButtonElement>('zonetool');
  const zonePanel = $<HTMLDivElement>('zonepanel');
  const zoneColors = $<HTMLDivElement>('zonecolors');
  const zoneLabelInput = $<HTMLInputElement>('zonelabel');
  const zoneList = $<HTMLDivElement>('zonelist');
  const zoneCount = $<HTMLSpanElement>('zonecount');
  const pintoolButton = $<HTMLButtonElement>('pintool');
  const pinPanel = $<HTMLDivElement>('pinpanel');
  const pinColors = $<HTMLDivElement>('pincolors');
  const pinLabelInput = $<HTMLInputElement>('pinlabel');
  const pinList = $<HTMLDivElement>('pinlist');
  const pinCount = $<HTMLSpanElement>('pincount');
  const selecttoolButton = $<HTMLButtonElement>('selecttool');
  const selectPanel = $<HTMLDivElement>('selectpanel');
  const selectCount = $<HTMLSpanElement>('selectcount');
  const selectAllButton = $<HTMLButtonElement>('select-all');
  const selectIslandsAllButton = $<HTMLButtonElement>('select-islands-all');
  const selectNoneButton = $<HTMLButtonElement>('select-none');
  const selectInvertButton = $<HTMLButtonElement>('select-invert');
  const selectExtendButton = $<HTMLButtonElement>('select-extend');
  const selectExpandIslandsButton = $<HTMLButtonElement>(
    'select-expand-islands',
  );
  const selectToZoneButton = $<HTMLButtonElement>('select-to-zone');

  // ---------------------------------------------------------------------------
  // User zones (DESIGN.md §11): the tool button toggles the zone mode, the
  // panel offers the palette strip, the caption field of the selected zone, and
  // the list of the plane's zones. Every mutation flows back through
  // `view.onZonesChange`, which persists it under the open report — the same
  // per-report book as the island names.
  // ---------------------------------------------------------------------------

  view.onZonesChange = (zones) => {
    const report = getReport();
    if (report !== null) saveUserZones(zones, report, store);
    renderZoneList();
  };

  // Eine frische oder geklickte Zone rückt ihr Beschriftungsfeld in den Fokus:
  // das Feld übernimmt den Text, die Tastatur gehört der Zone — wie beim Pin
  // (§12, Entscheidung 2026-12-14).
  view.onZoneSelect = (zone) => {
    if (view.overlayTool !== 'zone') return;
    if (zone === null) {
      zoneLabelInput.value = '';
      return;
    }
    zoneLabelInput.value = zone.label;
    zoneLabelInput.focus();
    // Die Zeilen-Hervorhebung folgt der Auswahl sofort — auch wenn der Klick
    // vom Karten-Canvas kommt und kein onZonesChange (keine Mutation) auslöst.
    renderZoneList();
  };

  /** The palette strip: one swatch per entry; the active one is ringed. */
  const colorButtons = new Map<ZoneColorId, HTMLButtonElement>();
  for (const c of ZONE_COLORS) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.title = `Neue Zone in ${c.label}`;
    swatch.className =
      'h-5 w-5 flex-none cursor-pointer rounded-full border border-line';
    swatch.style.backgroundColor = c.hex;
    swatch.addEventListener('click', () => {
      view.setZoneColor(c.id);
      for (const [id, btn] of colorButtons) {
        btn.classList.toggle('ring-2', id === c.id);
        btn.classList.toggle('ring-white/80', id === c.id);
      }
    });
    zoneColors.appendChild(swatch);
    colorButtons.set(c.id, swatch);
  }
  colorButtons.get('red')?.classList.add('ring-2', 'ring-white/80');

  /** One row per zone of the plane on screen: dot, label, delete. */
  function renderZoneList(): void {
    zoneList.replaceChildren();
    const plane = view.currentPlane;
    let index = 0;
    let total = 0;
    for (const zone of view.userZoneList) {
      total++;
      if (zone.plane !== plane) continue;
      const color = zoneColor(zone.color);
      const row = document.createElement('div');
      row.className =
        'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-control' +
        (zone.id === view.selectedZone ? ' bg-control' : '');
      row.title = 'Klick zentriert die Karte auf die Zone';

      // the dot toggles visibility: filled = shown, hollow = hidden
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.title = zone.hidden ? 'Zone zeigen' : 'Zone verstecken';
      dot.className = 'h-3 w-3 flex-none cursor-pointer rounded-full border';
      dot.style.borderColor = color.hex;
      if (!zone.hidden) dot.style.backgroundColor = color.hex;
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        view.setZoneHidden(zone.id, !zone.hidden);
      });

      const label = document.createElement('span');
      label.className = 'min-w-0 flex-1 truncate text-[12px] tabular-nums';
      const shape =
        zone.shape.kind === 'disk'
          ? `Radius ${zone.shape.radius}`
          : `${zone.shape.cells.length} Hex`;
      label.textContent =
        zone.label === ''
          ? `Zone ${index + 1} · ${color.label} · ${shape}`
          : zone.label;
      index++;

      const del = document.createElement('button');
      del.type = 'button';
      del.title = 'Zone löschen';
      del.className =
        'flex-none cursor-pointer rounded px-1 text-[13px] leading-none text-muted hover:text-text';
      del.textContent = '×';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        view.deleteZone(zone.id);
      });

      row.addEventListener('click', () => {
        view.selectZone(zone.id);
        const c = zoneCenter(zone);
        const { px, py } = cellCenter(c.x, c.y);
        view.centerOn(px, py);
      });

      row.append(dot, label, del);
      zoneList.appendChild(row);
    }
    // das Beschriftungsfeld folgt der Auswahl, außer es ist gerade aktiv —
    // ohne Auswahl steht es leer (etwa nach dem Öffnen einer anderen Karte)
    const selected = view.userZoneList.find((z) => z.id === view.selectedZone);
    if (document.activeElement !== zoneLabelInput)
      zoneLabelInput.value = selected?.label ?? '';
    if (total === 0) zoneCount.textContent = '';
    else if (index === total)
      zoneCount.textContent = total === 1 ? '1 Zone' : `${total} Zonen`;
    else zoneCount.textContent = `${index} von ${total} Zonen`;
  }

  // Das Beschriftungsfeld editiert die gewählte Zone: jeder Tastenschlag
  // zeichnet die Karte neu und persistiert den Text; Enter oder Blur beenden
  // die Bearbeitung einfach — dasselbe Feld-Muster wie beim Pin (§12).
  zoneLabelInput.addEventListener('input', () => {
    const id = view.selectedZone;
    if (id === null) return;
    view.setZoneLabel(id, zoneLabelInput.value);
  });

  // ---------------------------------------------------------------------------
  // User pins (DESIGN.md §12): the tool button toggles the pin mode, the panel
  // offers the palette strip, the caption field of the selected pin, and the
  // list of the plane's pins. Every mutation flows back through
  // `view.onPinsChange`, which persists it under the open report.
  // ---------------------------------------------------------------------------

  view.onPinsChange = (pins) => {
    const report = getReport();
    if (report !== null) savePins(pins, report, store);
    renderPinList();
  };

  // Ein frischer oder geklickter Pin rückt sein Beschriftungsfeld in den
  // Fokus: das Feld übernimmt den Text, die Tastatur gehört dem Pin.
  view.onPinSelect = (pin) => {
    if (view.overlayTool !== 'pin') return;
    if (pin === null) {
      pinLabelInput.value = '';
      return;
    }
    pinLabelInput.value = pin.label;
    pinLabelInput.focus();
    // Die Zeilen-Hervorhebung folgt der Auswahl sofort — auch wenn der Klick
    // vom Karten-Canvas kommt und kein onPinsChange (keine Mutation) auslöst.
    renderPinList();
  };

  /** Der Farbstreifen für Pins: ein Swatch pro Eintrag; der aktive trägt den Ring. */
  const pinColorButtons = new Map<ZoneColorId, HTMLButtonElement>();
  for (const c of ZONE_COLORS) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.title = `Neuen Pin in ${c.label}`;
    swatch.className =
      'h-5 w-5 flex-none cursor-pointer rounded-full border border-line';
    swatch.style.backgroundColor = c.hex;
    swatch.addEventListener('click', () => {
      view.setPinColor(c.id);
      for (const [id, btn] of pinColorButtons) {
        btn.classList.toggle('ring-2', id === c.id);
        btn.classList.toggle('ring-white/80', id === c.id);
      }
    });
    pinColors.appendChild(swatch);
    pinColorButtons.set(c.id, swatch);
  }
  pinColorButtons.get('red')?.classList.add('ring-2', 'ring-white/80');

  /** One row per pin of the plane on screen: dot, caption, delete. */
  function renderPinList(): void {
    pinList.replaceChildren();
    const plane = view.currentPlane;
    let index = 0;
    let total = 0;
    for (const pin of view.pinList) {
      total++;
      if (pin.plane !== plane) continue;
      const color = zoneColor(pin.color);
      const row = document.createElement('div');
      row.className =
        'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 hover:bg-control' +
        (pin.id === view.selectedPin ? ' bg-control' : '');
      row.title = 'Klick zentriert die Karte auf den Pin';

      // the dot toggles visibility: filled = shown, hollow = hidden
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.title = pin.hidden ? 'Pin zeigen' : 'Pin verstecken';
      dot.className = 'h-3 w-3 flex-none cursor-pointer rounded-full border';
      dot.style.borderColor = color.hex;
      if (!pin.hidden) dot.style.backgroundColor = color.hex;
      dot.addEventListener('click', (e) => {
        e.stopPropagation();
        view.setPinHidden(pin.id, !pin.hidden);
      });

      const label = document.createElement('span');
      label.className = 'min-w-0 flex-1 truncate text-[12px] tabular-nums';
      label.textContent =
        pin.label === '' ? `Pin ${index + 1} · ${color.label}` : pin.label;
      index++;

      const del = document.createElement('button');
      del.type = 'button';
      del.title = 'Pin löschen';
      del.className =
        'flex-none cursor-pointer rounded px-1 text-[13px] leading-none text-muted hover:text-text';
      del.textContent = '×';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        view.deletePin(pin.id);
      });

      row.addEventListener('click', () => {
        view.selectPin(pin.id);
        const { px, py } = cellCenter(pin.x, pin.y);
        view.centerOn(px, py);
      });

      row.append(dot, label, del);
      pinList.appendChild(row);
    }
    // das Beschriftungsfeld folgt der Auswahl, außer es ist gerade aktiv —
    // ohne Auswahl steht es leer (etwa nach dem Öffnen einer anderen Karte)
    const selected = view.pinList.find((p) => p.id === view.selectedPin);
    if (document.activeElement !== pinLabelInput)
      pinLabelInput.value = selected?.label ?? '';
    if (total === 0) pinCount.textContent = '';
    else if (index === total)
      pinCount.textContent = total === 1 ? '1 Pin' : `${total} Pins`;
    else pinCount.textContent = `${index} von ${total} Pins`;
  }

  // Das Beschriftungsfeld editiert den gewählten Pin: jeder Tastenschlag
  // zeichnet die Karte neu und persistiert den Text; Enter oder Blur beenden
  // die Bearbeitung einfach.
  pinLabelInput.addEventListener('input', () => {
    const id = view.selectedPin;
    if (id === null) return;
    view.setPinLabel(id, pinLabelInput.value);
  });

  /** Overlay-Modus umschalten: Zone und Pin schließen sich aus. Button-Akzent,
   * Panel und Cursor folgen; der Karten-Zustand lebt in map-view. */
  function setOverlayTool(tool: OverlayTool): void {
    view.setOverlayTool(tool);
    const zoneOn = tool === 'zone';
    const pinOn = tool === 'pin';
    const selectOn = tool === 'select';
    zonetoolButton.setAttribute('aria-pressed', String(zoneOn));
    togglePanel(zonePanel, zoneOn);
    pintoolButton.setAttribute('aria-pressed', String(pinOn));
    togglePanel(pinPanel, pinOn);
    selecttoolButton.setAttribute('aria-pressed', String(selectOn));
    togglePanel(selectPanel, selectOn);
    if (zoneOn) renderZoneList();
    if (pinOn) renderPinList();
    if (selectOn) renderSelectCount();
    if (!zoneOn) zoneLabelInput.value = '';
    if (!pinOn) pinLabelInput.value = '';
  }

  /** Panel count and the enabled state of the operations that need a selection. */
  function renderSelectCount(): void {
    const count = view.selectionCount;
    selectCount.textContent = count > 0 ? `${count} markiert` : '';
    selectExtendButton.disabled = count === 0;
    selectExpandIslandsButton.disabled = count === 0;
    selectToZoneButton.disabled = count === 0;
  }

  /** A panel operation on the current plane's regions. */
  function applySelection(next: ReadonlySet<string>): void {
    view.setSelection(next);
  }

  selectAllButton.addEventListener('click', () =>
    applySelection(selectAll(view.currentRegions)),
  );
  selectIslandsAllButton.addEventListener('click', () =>
    applySelection(selectAllIslands(view.currentRegions)),
  );
  selectNoneButton.addEventListener('click', () => view.clearSelection());
  selectInvertButton.addEventListener('click', () =>
    applySelection(invertSelection(currentSelectionSet(), view.currentRegions)),
  );
  selectExtendButton.addEventListener('click', () =>
    applySelection(extendSelection(currentSelectionSet(), view.currentRegions)),
  );
  selectExpandIslandsButton.addEventListener('click', () =>
    applySelection(expandIslands(currentSelectionSet(), view.currentRegions)),
  );

  // Die Auswahl wird zur freien Zone (DESIGN.md §14): Zellen in Ebenen-
  // Reihenfolge, gestutzt auf MAX_FREE_CELLS. Danach gehört die Zone der
  // Auswahl — die Markierung leert sich und das Zonen-Werkzeug übernimmt,
  // damit die frische Zone gleich beschriftet werden kann.
  selectToZoneButton.addEventListener('click', () => {
    const marked = view.selectionRegions();
    if (marked.length === 0) return;
    const cells = clampFreeCells(
      marked.map((r) => [r.x, r.y] as [number, number]),
    );
    // Erst das Werkzeug wechseln, dann anlegen: onZoneSelect fokussiert das
    // Beschriftungsfeld nur, wenn das Zonen-Werkzeug aktiv ist.
    setOverlayTool('zone');
    view.addFreeZone(cells);
    view.clearSelection();
    showStatus(
      cells.length < marked.length
        ? `Zone mit ${cells.length} Hex erstellt (von ${marked.length} markiert)`
        : `Zone mit ${cells.length} Hex erstellt`,
      false,
    );
  });

  /** The live selection as a set — the panel ops start from the map's own state. */
  function currentSelectionSet(): Set<string> {
    const set = new Set<string>();
    for (const r of view.selectionRegions())
      set.add(`${r.x},${r.y},${r.plane}`);
    return set;
  }

  selecttoolButton.addEventListener('click', () => {
    setOverlayTool(view.overlayTool === 'select' ? 'none' : 'select');
  });

  zonetoolButton.addEventListener('click', () => {
    setOverlayTool(view.overlayTool === 'zone' ? 'none' : 'zone');
  });

  pintoolButton.addEventListener('click', () => {
    setOverlayTool(view.overlayTool === 'pin' ? 'none' : 'pin');
  });

  // Die Auswahl ist flüchtig: Zählung und Legende folgen ihr sofort, nichts wird
  // gespeichert (§14).
  view.onSelectionChange = () => {
    renderSelectCount();
    const summary = getSummary();
    if (summary) renderLegend(summary);
  };

  // Esc verlässt den Overlay-Modus, Delete löscht das gewählte Element.
  // Textboxen behalten ihre Tasten — das Werkzeug gehört der Karte, nicht der
  // Zeile. Ausnahme (Entscheidung 2026-12-15): ENTF/Backspace im *leeren*
  // Beschriftungsfeld löscht die Auswahl. Eine frische Zone oder ein frischer
  // Pin landet mit Fokus im Feld, und im leeren Feld hat die Taste nichts zu
  // editieren — vorher verschluckte sie das Feld und die Zone ließ sich erst
  // nach einem Esc-Blur löschen.
  window.addEventListener('keydown', (event) => {
    const tool = view.overlayTool;
    if (tool === 'none') return;
    const target = event.target;
    const inField =
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement;
    if (inField) {
      if (event.key === 'Escape' && target instanceof HTMLInputElement)
        target.blur();
      const caption = tool === 'zone' ? zoneLabelInput : pinLabelInput;
      const deleteEmptyCaption =
        (event.key === 'Delete' || event.key === 'Backspace') &&
        target === caption &&
        caption.value === '';
      if (!deleteEmptyCaption) return;
      event.preventDefault();
    }
    if (event.key === 'Escape') {
      setOverlayTool('none');
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      if (tool === 'zone' && view.deleteSelectedZone())
        showStatus('Zone gelöscht', false);
      if (tool === 'pin' && view.deleteSelectedPin())
        showStatus('Pin gelöscht', false);
    }
  });

  // Rechtsklick verlässt den Overlay-Modus wie Esc — auf der Karte wie auf einem
  // Overlay-Panel — ohne das native Menü. Textfelder (Pin-Label, Prompt-Box) und
  // das Kopiermenü bleiben außen vor: sie behalten ihr natives Menü, und ein
  // Rechtsklick mitten im Label-Edit soll das Werkzeug nicht beenden. Ein
  // Panel-Rechtsklick außerhalb der Felder schließt das Werkzeug, auch wenn der
  // Zeiger nicht auf der Karte sitzt.
  function exitOverlayOnContextMenu(event: MouseEvent): void {
    if (view.overlayTool === 'none') return;
    if (event.target instanceof HTMLInputElement) return;
    event.preventDefault();
    setOverlayTool('none');
  }
  canvas.addEventListener('contextmenu', exitOverlayOnContextMenu);
  zonePanel.addEventListener('contextmenu', exitOverlayOnContextMenu);
  pinPanel.addEventListener('contextmenu', exitOverlayOnContextMenu);
  selectPanel.addEventListener('contextmenu', exitOverlayOnContextMenu);

  return { renderZoneList, renderPinList };
}
