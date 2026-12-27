import type { CrSummary } from '../cr/parse.ts';
import {
  buildImageExport,
  exportFilename,
  type ImageScope,
  planImage,
  saveBlob,
} from '../export/export.ts';
import { EXPORT_MAX_PIXELS, LABEL_MIN_PX } from '../render/export-image.ts';
import { isMapStyle } from '../render/map-style.ts';
import type { MapView } from '../render/map-view.ts';
import { $ } from './dom.ts';

export interface PngExportUIOptions {
  view: MapView;
  /** The cartouche choice also belongs to the persisted view in main.ts. */
  cartoucheInput: HTMLInputElement;
  getSummary: () => CrSummary | null;
  getCurrentName: () => string | null;
  getDefaults: () => {
    islands: boolean;
    coastal: boolean;
    deep: boolean;
  };
  isExporting: () => boolean;
  setExporting: (exporting: boolean) => void;
  updateExport: () => void;
  afterPaint: (text: string, work: () => void) => void;
  persistView: () => void;
}

export interface PngExportUI {
  open(): void;
}

export function setupPngExport({
  view,
  cartoucheInput,
  getSummary,
  getCurrentName,
  getDefaults,
  isExporting,
  setExporting,
  updateExport,
  afterPaint,
  persistView,
}: PngExportUIOptions): PngExportUI {
  // The PNG export dialog (csmapfx' FXExportDlg in web form): scope, zoom, what
  // to paint, background — and the size the choices really produce.
  const pngDlg = $<HTMLDialogElement>('pngdlg');
  const pngScope = $<HTMLSelectElement>('pngscope');
  const pngOpts = $<HTMLDivElement>('pngopts');
  const pngZoom = $<HTMLSelectElement>('pngzoom');
  const pngNames = $<HTMLInputElement>('pngnames');
  const pngCoords = $<HTMLInputElement>('pngcoords');
  const pngIslands = $<HTMLInputElement>('pngislands');
  const pngStyle = $<HTMLSelectElement>('pngstyle');
  const pngCoast = $<HTMLInputElement>('pngcoast');
  const pngDeep = $<HTMLInputElement>('pngdeep');
  const pngBg = $<HTMLSelectElement>('pngbg');
  const pngSize = $<HTMLParagraphElement>('pngsize');
  const pngSave = $<HTMLButtonElement>('pngsave');
  const pngRuler = $<HTMLInputElement>('pngruler');
  const pngCancel = $<HTMLButtonElement>('pngcancel');

  const statusEl = $<HTMLSpanElement>('status');
  const loading = $<HTMLDivElement>('loading');
  const loadingText = $<HTMLSpanElement>('loadingtext');
  const progressBar = $<HTMLDivElement>('progressbar');
  const progressFill = $<HTMLDivElement>('progressfill');
  const loadingHint = $<HTMLSpanElement>('loadinghint');

  function scopeLabel(scope: ImageScope): string {
    return scope === 'view'
      ? 'Ansicht'
      : scope === 'island'
        ? 'Insel'
        : scope === 'selection'
          ? 'Auswahl'
          : 'ganze Karte';
  }

  const megabytes = (bytes: number): string =>
    `${(bytes / 1024 / 1024).toFixed(1)} MB`;

  const errorText = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

  /** The chosen zoom in canvas px per hex, or undefined for the automatic size. */
  function pngZoomPx(): number | undefined {
    return pngZoom.value === 'auto' ? undefined : Number(pngZoom.value);
  }

  /**
   * What the dialog's choices produce, before anything is painted: the size the
   * window really gets (the pixel budget may shrink it below the chosen zoom)
   * and the label caveat of the automatic sizing.
   */
  function updatePngPlan(): void {
    const scope = pngScope.value as ImageScope;
    const painted = scope !== 'view';
    pngOpts.hidden = !painted;
    if (!painted) {
      pngSize.textContent = `Die Ansicht wird 1:1 exportiert, Gerätepixel inklusive: ${view.viewSize.width} × ${view.viewSize.height} px.`;
      pngSave.disabled = false;
      return;
    }

    const hexPx = pngZoomPx();
    const plan = planImage(view, scope, hexPx, pngRuler.checked);
    if (!plan) {
      pngSize.textContent =
        scope === 'selection'
          ? 'Erst Regionen auf der Karte markieren.'
          : 'Erst eine Insel auf der Karte wählen.';
      pngSave.disabled = true;
      return;
    }
    pngSave.disabled = false;

    // the chart paints its own paper
    pngBg.disabled = pngStyle.value === 'chart';

    const hexNow = plan.hexPx;
    const notes: string[] = [];
    if (
      hexPx !== undefined &&
      hexNow !== undefined &&
      plan.width * plan.height > EXPORT_MAX_PIXELS
    )
      notes.push(
        'Große Karte: wird streifenweise gerendert — das dauert einen Moment.',
      );
    if (
      hexPx === undefined &&
      hexNow !== undefined &&
      hexNow < LABEL_MIN_PX &&
      (pngNames.checked || pngCoords.checked)
    )
      notes.push(
        `Zu klein für Labels (< ${LABEL_MIN_PX} px/Hex) — beim automatischen Zoom bleiben sie leer.`,
      );
    pngSize.textContent =
      `${scopeLabel(scope)}: ${plan.width} × ${plan.height} px` +
      (hexNow === undefined ? '' : ` · ${Math.round(hexNow)} px/Hex`) +
      (notes.length ? `\n${notes.join(' ')}` : '');
  }

  /** Open the export dialog with the current map's defaults. */
  function openPngDialog(): void {
    if (!getSummary() || isExporting()) return;
    const defaults = getDefaults();
    const island = view.selectedLandmass;
    const option = pngScope.options.namedItem('island');
    if (option) option.disabled = !island;
    if (option?.disabled && pngScope.value === 'island')
      pngScope.value = 'plane';
    const selectionOption = pngScope.options.namedItem('selection');
    if (selectionOption) selectionOption.disabled = view.selectionCount === 0;
    if (selectionOption?.disabled && pngScope.value === 'selection')
      pngScope.value = 'plane';
    pngZoom.value = 'auto';
    pngNames.checked = true;
    pngCoords.checked = true;
    pngIslands.checked = defaults.islands;
    pngStyle.value = view.mapStyle;
    pngCoast.checked = defaults.coastal;
    pngDeep.checked = defaults.deep;
    pngBg.value = 'dark';
    pngRuler.checked = view.showRuler;
    updatePngPlan();
    pngDlg.showModal();
  }

  /** Title of the cartouche: the island that is exported, else the report. */
  function cartoucheText(
    scope: ImageScope,
    island: string | undefined,
  ): { title: string; subtitle: string } {
    const report = (getCurrentName() ?? 'Karte').replace(/\.cr2?$/i, '');
    const turn = getSummary()?.turn;
    return {
      title: (scope === 'island' && island) || report,
      subtitle: turn === undefined ? 'Eressea' : `Eressea · Runde ${turn}`,
    };
  }

  /** Paint one PNG with the dialog's choices and hand it to the browser. */
  function runPngExport(): void {
    if (!getSummary() || isExporting()) return;
    const scope = pngScope.value as ImageScope;
    const island = view.selectedLandmass;
    const reportName = getCurrentName() ?? 'karte';
    const filename =
      scope === 'island'
        ? exportFilename(reportName, 'insel', 'png', island?.name)
        : scope === 'plane'
          ? exportFilename(reportName, `ebene-${view.currentPlane}`, 'png')
          : scope === 'selection'
            ? exportFilename(reportName, 'auswahl', 'png')
            : exportFilename(reportName, 'ansicht', 'png');
    const hexPx = pngZoomPx();

    setExporting(true);
    updateExport();
    pngDlg.close();

    // Escape cancels a running export: the banded path checks the signal between
    // bands. Only the painted scopes can take it — the view capture is one step.
    const abort = new AbortController();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') abort.abort();
    };
    window.addEventListener('keydown', onKey);

    const base = scope === 'view' ? 'zeichne Ansicht …' : 'zeichne PNG …';
    loadingHint.hidden = scope === 'view';
    // The banded export reports every band: the bar fills and the spinner text
    // counts up. The fast path jumps 0 → 1 and reads as a flicker.
    const onProgress = (fraction: number): void => {
      const pct = Math.round(fraction * 100);
      progressBar.hidden = false;
      progressBar.setAttribute('aria-valuenow', String(pct));
      progressFill.style.width = `${pct}%`;
      const text = `${base} ${pct} %`;
      loadingText.textContent = text;
      statusEl.textContent = text;
    };

    afterPaint(base, () => {
      void (async () => {
        try {
          const out = await buildImageExport(view, filename, {
            scope,
            sprites: view.sprites,
            // the screenshot shows the screen, whatever the dialog says
            style:
              scope === 'view' || !isMapStyle(pngStyle.value)
                ? view.mapStyle
                : pngStyle.value,
            deepOcean: pngDeep.checked,
            coastalHighlight: pngCoast.checked,
            islandNames: pngIslands.checked,
            showNames: pngNames.checked,
            showCoords: pngCoords.checked,
            background: pngBg.value === 'white' ? '#ffffff' : undefined,
            ruler: pngRuler.checked,
            cartouche: cartoucheInput.checked
              ? cartoucheText(scope, island?.name)
              : undefined,
            hexPx,
            onProgress,
            signal: abort.signal,
          });
          if (!out) {
            statusEl.textContent =
              'PNG fehlt: dieses Browser-Canvas erzeugt keine Datei';
          } else {
            saveBlob(out.blob, out.filename);
            statusEl.textContent = `PNG gespeichert: ${out.filename} · ${out.width} × ${out.height} px · ${megabytes(out.blob.size)}`;
          }
        } catch (error) {
          statusEl.textContent = abort.signal.aborted
            ? 'PNG abgebrochen'
            : `PNG fehlgeschlagen: ${errorText(error)}`;
        } finally {
          window.removeEventListener('keydown', onKey);
          setExporting(false);
          loading.hidden = true;
          progressBar.hidden = true;
          progressFill.style.width = '0%';
          loadingHint.hidden = true;
          updateExport();
        }
      })();
    });
  }

  pngDlg.addEventListener('close', updateExport);
  pngScope.addEventListener('change', updatePngPlan);
  pngZoom.addEventListener('change', updatePngPlan);
  pngStyle.addEventListener('change', updatePngPlan);
  pngNames.addEventListener('change', updatePngPlan);
  pngCoords.addEventListener('change', updatePngPlan);
  pngRuler.addEventListener('change', updatePngPlan);
  cartoucheInput.addEventListener('change', persistView);
  pngCancel.addEventListener('click', () => pngDlg.close());
  pngSave.addEventListener('click', runPngExport);

  return { open: openPngDialog };
}
