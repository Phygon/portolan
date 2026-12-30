import { Dialog as BaseDialog } from '@base-ui/react/dialog';
import { useAtomValue, useSetAtom } from 'jotai';
import { type RefObject, useEffect, useRef, useState } from 'react';

import {
  buildImageExport,
  exportFilename,
  type ImageScope,
  planImage,
  saveBlob,
} from '../../export/export.ts';
import { EXPORT_MAX_PIXELS, LABEL_MIN_PX } from '../../render/export-image.ts';
import type { MapStyle } from '../../render/map-style.ts';
import type { MapView } from '../../render/map-view.ts';
import {
  exportingAtom,
  exportProgressAtom,
  markedRegionsAtom,
  pngDialogOpenAtom,
  reportAtom,
  statusAtom,
  viewSettingsAtom,
} from '../../state.ts';
import { Button, Checkbox, Select } from './primitives.tsx';

interface PngExportDialogProps {
  viewRef: RefObject<MapView | null>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function scopeLabel(scope: ImageScope): string {
  return scope === 'view'
    ? 'Ansicht'
    : scope === 'island'
      ? 'Insel'
      : scope === 'selection'
        ? 'Auswahl'
        : 'ganze Karte';
}

export function PngExportDialog({ viewRef }: PngExportDialogProps) {
  const view = viewRef.current;
  const report = useAtomValue(reportAtom);
  const settings = useAtomValue(viewSettingsAtom);
  const markedRegions = useAtomValue(markedRegionsAtom);
  const exporting = useAtomValue(exportingAtom);
  const open = useAtomValue(pngDialogOpenAtom);
  const setOpen = useSetAtom(pngDialogOpenAtom);
  const setStatus = useSetAtom(statusAtom);
  const setExporting = useSetAtom(exportingAtom);
  const setProgress = useSetAtom(exportProgressAtom);
  const setSettings = useSetAtom(viewSettingsAtom);

  const [scope, setScope] = useState<ImageScope>('plane');
  const [zoom, setZoom] = useState('auto');
  const [style, setStyle] = useState<MapStyle>(settings.style);
  const [background, setBackground] = useState<'dark' | 'white'>('dark');
  const [coastal, setCoastal] = useState(settings.coastalHighlight);
  const [deep, setDeep] = useState(settings.deepOcean);
  const [islandNames, setIslandNames] = useState(settings.islands);
  const [showNames, setShowNames] = useState(settings.regionNames);
  const [showCoords, setShowCoords] = useState(settings.coords);
  const [ruler, setRuler] = useState(settings.ruler);
  const [territories, setTerritories] = useState(settings.territories);
  const initialized = useRef(false);

  useEffect(() => {
    if (!open) {
      initialized.current = false;
      return;
    }
    if (initialized.current) return;
    initialized.current = true;
    setScope('plane');
    setZoom('auto');
    setStyle(view?.mapStyle ?? settings.style);
    setBackground('dark');
    setCoastal(settings.coastalHighlight);
    setDeep(settings.deepOcean);
    setIslandNames(settings.islands);
    setShowNames(settings.regionNames);
    setShowCoords(settings.coords);
    setRuler(view?.showRuler ?? settings.ruler);
    setTerritories(settings.territories);
  }, [open, settings, view]);

  const hexPx = zoom === 'auto' ? undefined : Number(zoom);
  const plan = view
    ? planImage(view, scope, scope === 'view' ? undefined : hexPx, ruler)
    : undefined;
  const hasIsland = Boolean(view?.selectedLandmass);
  const hasSelection = markedRegions.length > 0;
  const canSave = Boolean(report && view && plan && !exporting);

  let sizeText = 'Keine Karte geladen.';
  if (view && scope === 'view') {
    sizeText = `Die Ansicht wird 1:1 exportiert, Gerätepixel inklusive: ${view.viewSize.width} × ${view.viewSize.height} px.`;
  } else if (view && !plan) {
    sizeText =
      scope === 'selection'
        ? 'Erst Regionen auf der Karte markieren.'
        : 'Erst eine Insel auf der Karte wählen.';
  } else if (plan) {
    const notes: string[] = [];
    if (
      hexPx !== undefined &&
      plan.hexPx !== undefined &&
      plan.width * plan.height > EXPORT_MAX_PIXELS
    ) {
      notes.push(
        'Große Karte: wird streifenweise gerendert — das dauert einen Moment.',
      );
    }
    if (
      hexPx === undefined &&
      plan.hexPx !== undefined &&
      plan.hexPx < LABEL_MIN_PX &&
      (showNames || showCoords)
    ) {
      notes.push(
        `Zu klein für Labels (< ${LABEL_MIN_PX} px/Hex) — beim automatischen Zoom bleiben sie leer.`,
      );
    }
    sizeText =
      `${scopeLabel(scope)}: ${plan.width} × ${plan.height} px` +
      (plan.hexPx === undefined ? '' : ` · ${Math.round(plan.hexPx)} px/Hex`) +
      (notes.length ? `\n${notes.join(' ')}` : '');
  }

  async function runExport(): Promise<void> {
    const currentView = viewRef.current;
    if (!report || !currentView || !canSave || exporting) return;
    const island = currentView.selectedLandmass;
    const filename =
      scope === 'island'
        ? exportFilename(report.name, 'insel', 'png', island?.name)
        : scope === 'plane'
          ? exportFilename(
              report.name,
              `ebene-${currentView.currentPlane}`,
              'png',
            )
          : scope === 'selection'
            ? exportFilename(report.name, 'auswahl', 'png')
            : exportFilename(report.name, 'ansicht', 'png');
    const abort = new AbortController();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') abort.abort();
    };
    window.addEventListener('keydown', onKey);
    const base = scope === 'view' ? 'zeichne Ansicht …' : 'zeichne PNG …';

    setExporting(true);
    setProgress(null);
    setOpen(false);
    setStatus(base);
    try {
      const out = await buildImageExport(currentView, filename, {
        scope,
        sprites: currentView.sprites,
        style: scope === 'view' ? currentView.mapStyle : style,
        deepOcean: deep,
        coastalHighlight: coastal,
        islandNames,
        showNames,
        showCoords,
        background: background === 'white' ? '#ffffff' : undefined,
        ruler,
        territories,
        cartouche: settings.cartouche
          ? {
              title:
                (scope === 'island' && island?.name) ||
                report.name.replace(/\.cr2?$/i, ''),
              subtitle:
                report.summary.turn === undefined
                  ? 'Eressea'
                  : `Eressea · Runde ${report.summary.turn}`,
            }
          : undefined,
        hexPx: scope === 'view' ? undefined : hexPx,
        onProgress: (fraction) => {
          setProgress(fraction);
          setStatus(`${base} ${Math.round(fraction * 100)} %`);
        },
        signal: abort.signal,
      });
      if (!out) {
        setStatus('PNG fehlt: dieses Browser-Canvas erzeugt keine Datei');
      } else {
        saveBlob(out.blob, out.filename);
        setStatus(
          `PNG gespeichert: ${out.filename} · ${out.width} × ${out.height} px · ${megabytes(out.blob.size)}`,
        );
      }
    } catch (error) {
      setStatus(
        abort.signal.aborted
          ? 'PNG abgebrochen'
          : `PNG fehlgeschlagen: ${errorMessage(error)}`,
      );
    } finally {
      window.removeEventListener('keydown', onKey);
      setExporting(false);
      setProgress(null);
    }
  }

  return (
    <BaseDialog.Root open={open} onOpenChange={(next) => setOpen(next)}>
      <BaseDialog.Portal>
        <BaseDialog.Backdrop className="fixed inset-0 z-40 bg-black/60" />
        <BaseDialog.Viewport className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <BaseDialog.Popup
            id="pngdlg"
            className="max-h-[90dvh] w-[min(380px,calc(100vw-24px))] overflow-auto rounded-md border border-line bg-panel text-text shadow-xl"
          >
            <BaseDialog.Title
              id="pngdlgtitle"
              className="border-b border-line px-4 py-2.5 text-sm font-semibold"
            >
              Karte exportieren…
            </BaseDialog.Title>
            <BaseDialog.Description className="sr-only">
              Bereich, Zoom und Bildoptionen für den PNG-Export wählen.
            </BaseDialog.Description>
            <div className="grid gap-2.5 px-4 py-3">
              <Select<ImageScope>
                id="pngscope"
                label="Bereich"
                value={scope}
                options={[
                  { value: 'plane', label: 'ganze Karte' },
                  { value: 'view', label: 'Ansicht (1:1 vom Bildschirm)' },
                  {
                    value: 'island',
                    label: 'gewählte Insel',
                    disabled: !hasIsland,
                  },
                  {
                    value: 'selection',
                    label: 'markierte Regionen',
                    disabled: !hasSelection,
                  },
                ]}
                onValueChange={setScope}
              />
              <div
                id="pngopts"
                hidden={scope === 'view'}
                className="grid gap-2.5"
              >
                <div className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
                  Bild
                </div>
                <Select<string>
                  id="pngzoom"
                  label="Zoomstufe (Pixel pro Hex)"
                  value={zoom}
                  options={[
                    {
                      value: 'auto',
                      label: 'automatisch (an Bildgröße anpassen)',
                    },
                    { value: '8', label: '8' },
                    { value: '16', label: '16' },
                    { value: '32', label: '32' },
                    { value: '64', label: '64 — native Kachelgröße' },
                    { value: '128', label: '128 — doppelte Kachelgröße' },
                  ]}
                  onValueChange={setZoom}
                />
                <Select<MapStyle>
                  id="pngstyle"
                  label="Kartenstil"
                  value={style}
                  options={[
                    { value: 'plain', label: 'Schlicht' },
                    { value: 'classic', label: 'Klassisch' },
                    { value: 'chart', label: 'Seekarte' },
                  ]}
                  onValueChange={setStyle}
                />
                <Select<'dark' | 'white'>
                  id="pngbg"
                  label="Hintergrund"
                  value={background}
                  disabled={style === 'chart'}
                  options={[
                    { value: 'dark', label: 'dunkel' },
                    { value: 'white', label: 'weiß' },
                  ]}
                  onValueChange={setBackground}
                />
                <div className="grid gap-1.5 text-sm">
                  <div className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
                    Karte
                  </div>
                  <Checkbox
                    id="pngcoast"
                    checked={coastal}
                    onChange={setCoastal}
                  >
                    Küstengewässer hervorheben
                  </Checkbox>
                  <Checkbox id="pngdeep" checked={deep} onChange={setDeep}>
                    Tiefsee abdunkeln
                  </Checkbox>
                  <Checkbox
                    id="pngterritories"
                    checked={territories}
                    onChange={setTerritories}
                  >
                    Gebiete mit Legende
                  </Checkbox>
                </div>
                <div className="grid gap-1.5 text-sm">
                  <div className="text-[10px] font-semibold tracking-[0.08em] text-muted uppercase">
                    Beschriftung
                  </div>
                  <Checkbox
                    id="pngislands"
                    checked={islandNames}
                    onChange={setIslandNames}
                  >
                    Inselnamen anzeigen
                  </Checkbox>
                  <Checkbox
                    id="pngnames"
                    checked={showNames}
                    onChange={setShowNames}
                  >
                    Regionsnamen anzeigen
                  </Checkbox>
                  <Checkbox
                    id="pngcoords"
                    checked={showCoords}
                    onChange={setShowCoords}
                  >
                    Koordinaten anzeigen
                  </Checkbox>
                  <Checkbox id="pngruler" checked={ruler} onChange={setRuler}>
                    Koordinatenrand
                  </Checkbox>
                  <Checkbox
                    id="pngcartouche"
                    checked={settings.cartouche}
                    onChange={(checked) =>
                      setSettings((current) => ({
                        ...current,
                        cartouche: checked,
                      }))
                    }
                  >
                    Kartusche mit Maßstab
                  </Checkbox>
                </div>
              </div>
              <p
                id="pngsize"
                className="min-h-[3.3em] whitespace-pre-line text-xs leading-relaxed text-muted tabular-nums"
              >
                {sizeText}
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-line px-4 py-3">
              <BaseDialog.Close
                id="pngcancel"
                className="inline-flex h-8 items-center rounded-md border border-line bg-control px-3 text-sm text-text hover:bg-line"
              >
                Abbrechen
              </BaseDialog.Close>
              <Button
                id="pngsave"
                variant="primary"
                disabled={!canSave}
                onClick={() => void runExport()}
              >
                Als PNG speichern
              </Button>
            </div>
          </BaseDialog.Popup>
        </BaseDialog.Viewport>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  );
}
