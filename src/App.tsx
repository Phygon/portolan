import { useAtom, useSetAtom } from 'jotai';
import {
  BoxDashed,
  CircleDashed,
  FileDown,
  Flag,
  FolderOpen,
  Fullscreen,
  Image as ImageIcon,
  Map as MapIcon,
  MapPin,
  NotebookPen,
  NotebookText,
  PanelRightClose,
  PanelRightOpen,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { CrSummary } from './cr/parse.ts';
import {
  buildReportExport,
  exportFilename,
  patchesForRenames,
  saveBlob,
} from './export/export.ts';
import { MapCanvas, type PendingSelect } from './MapCanvas.tsx';
import {
  browserStore,
  clearSavedSession,
  readLastReport,
  readSnapshotRenames,
  restoredBytes,
  restoredSummary,
  saveReportSnapshot,
  saveSessionSnapshot,
  snapshotId,
} from './persistence.ts';
import { isMapStyle } from './render/map-style.ts';
import type { MapView } from './render/map-view.ts';
import type { Place } from './search/search.ts';
import {
  deleteReport,
  listReports,
  type MapSession,
  readSession,
  readStoredReport,
  type StoredMapMeta,
  touchReport,
  type ViewSettings,
  writeView,
} from './settings.ts';
import {
  exportingAtom,
  exportProgressAtom,
  INITIAL_STATUS,
  islandRenamesAtom,
  loadingAtom,
  notesDialogAtom,
  overlayToolAtom,
  planeAtom,
  pngDialogOpenAtom,
  reportAtom,
  restoredViewportAtom,
  selectedRegionAtom,
  statusAtom,
  storageNoteAtom,
  viewportAtom,
  viewSettingsAtom,
} from './state.ts';
import { BrandCard } from './ui/react/BrandCard.tsx';
import {
  type CalculatorHandle,
  CalculatorPanel,
  type PromptAction,
} from './ui/react/CalculatorPanel.tsx';
import { ChangelogDialog } from './ui/react/ChangelogDialog.tsx';
import { IslandEditor } from './ui/react/IslandEditor.tsx';
import {
  Button,
  Menu,
  Menubar,
  MenuCheckboxItem,
  MenuGroup,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  Tooltip,
  TooltipProvider,
} from './ui/react/index.ts';
import { MapLibrary } from './ui/react/MapLibrary.tsx';
import { NotesDialog } from './ui/react/NotesDialog.tsx';
import { PngExportDialog } from './ui/react/PngExportDialog.tsx';
import { SelectionPanel } from './ui/react/SelectionPanel.tsx';
import {
  MinimapPanel,
  RegionDetails,
  ReportPanel,
  TerrainLegend,
} from './ui/react/SidebarPanels.tsx';
import { TerritoryPanel } from './ui/react/TerritoryPanel.tsx';
import { PinPanel, ZonePanel } from './ui/react/ZonePinPanel.tsx';

type ParseResponse =
  | { ok: true; id: number; name: string; summary: CrSummary }
  | { ok: false; id: number; name: string; error: string };

interface PendingRequest {
  buffer: ArrayBuffer;
  name: string;
  restore?: MapSession | undefined;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function App() {
  const [report, setReport] = useAtom(reportAtom);
  useEffect(() => {
    const name = report?.name.replace(/\.[^.]+$/, '');
    document.title = `Portolan · ${name || 'Das ultimative Kartentool'}`;
  }, [report]);
  const setPlane = useSetAtom(planeAtom);
  const [settings, setSettings] = useAtom(viewSettingsAtom);
  const [selected, setSelected] = useAtom(selectedRegionAtom);
  const [overlayTool, setOverlayTool] = useAtom(overlayToolAtom);
  const [viewport, setViewport] = useAtom(viewportAtom);
  const [status, setStatus] = useAtom(statusAtom);
  const [loading, setLoading] = useAtom(loadingAtom);
  const [renames, setRenames] = useAtom(islandRenamesAtom);
  const [exporting, setExporting] = useAtom(exportingAtom);
  const [restoredViewport, setRestoredViewport] = useAtom(restoredViewportAtom);
  const setStorageNote = useSetAtom(storageNoteAtom);
  const setPngOpen = useSetAtom(pngDialogOpenAtom);
  const setNotesDialog = useSetAtom(notesDialogAtom);
  const setExportProgress = useSetAtom(exportProgressAtom);
  const [libraryEntries, setLibraryEntries] = useState<StoredMapMeta[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [promptAction, setPromptAction] = useState<PromptAction | null>(null);
  const [promptRevision, setPromptRevision] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const mapViewRef = useRef<MapView | null>(null);
  const calculatorRef = useRef<CalculatorHandle | null>(null);
  const pendingSelectRef = useRef<PendingSelect | null>(null);
  const currentReportIdRef = useRef<string | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const pendingRef = useRef(new Map<number, PendingRequest>());
  const requestRef = useRef(0);
  const pendingSavesRef = useRef(new Map<string, Promise<unknown>>());
  const libraryRequestRef = useRef(0);

  const refreshLibrary = useCallback(async () => {
    const request = ++libraryRequestRef.current;
    try {
      const entries = await listReports(browserStore());
      if (request !== libraryRequestRef.current) return;
      setLibraryEntries(entries);
      setLibraryError('');
    } catch (error) {
      if (request !== libraryRequestRef.current) return;
      setLibraryError(`Bibliothek nicht lesbar: ${errorMessage(error)}`);
    }
  }, []);

  const applyReport = useCallback(
    (
      name: string,
      bytes: ArrayBuffer,
      summary: CrSummary,
      restore?: MapSession,
    ) => {
      const snapshot = { name, bytes, summary };
      const restorePlane =
        restore && summary.planes.includes(restore.plane)
          ? restore.plane
          : undefined;
      setReport(snapshot);
      setRenames(readSnapshotRenames(snapshot));
      setPlane(restorePlane ?? summary.planes[0] ?? 0);
      setSelected(null);
      setViewport(null);
      setRestoredViewport(
        restore && restorePlane !== undefined
          ? {
              plane: restorePlane,
              scale: restore.scale,
              offsetX: restore.offsetX,
              offsetY: restore.offsetY,
            }
          : null,
      );
      setLoading(false);
      setStorageNote('');
      setStatus(
        `${name}: ${summary.regions.length} Regionen, ${summary.planes.length} Ebenen`,
      );
      const requestId = requestRef.current;
      const id = snapshotId(snapshot);
      const mode =
        restore?.report === id
          ? 'restore'
          : currentReportIdRef.current === id
            ? 'keep'
            : 'clear';
      setPromptAction({
        report: id,
        mode,
        ...(restore?.route !== undefined ? { route: restore.route } : {}),
        ...(restore?.ansStack !== undefined
          ? { ansStack: restore.ansStack }
          : {}),
      });
      currentReportIdRef.current = id;
      const restoredRegion =
        restore?.sel && restore.sel.plane === restorePlane
          ? summary.regions.find(
              (region) =>
                region.plane === restore.sel?.plane &&
                region.x === restore.sel.x &&
                region.y === restore.sel.y,
            )
          : undefined;
      pendingSelectRef.current = restoredRegion
        ? { region: restoredRegion, fly: false }
        : null;
      const save = (async () => {
        const outcome = await saveReportSnapshot(snapshot);
        if (outcome === 'stored') await touchReport(id);
        return outcome;
      })();
      pendingSavesRef.current.set(id, save);
      void save.then(
        (outcome) => {
          if (pendingSavesRef.current.get(id) === save) {
            pendingSavesRef.current.delete(id);
          }
          if (requestId !== requestRef.current) return;
          if (outcome === 'too-large') {
            setStorageNote('Karte nicht gemerkt: zu groß für den Speicher');
          } else if (outcome !== 'stored') {
            setStorageNote('Karte nicht gemerkt: Speicher voll oder blockiert');
          } else {
            void refreshLibrary();
          }
        },
        () => {
          if (pendingSavesRef.current.get(id) === save) {
            pendingSavesRef.current.delete(id);
          }
          if (requestId === requestRef.current) {
            setStorageNote('Karte nicht gemerkt: Speicher blockiert');
          }
        },
      );
    },
    [
      setLoading,
      setPlane,
      setReport,
      setRenames,
      setRestoredViewport,
      setSelected,
      setStatus,
      setStorageNote,
      setViewport,
      refreshLibrary,
    ],
  );

  useEffect(() => {
    const worker = new Worker(
      new URL('./worker/parse-worker.ts', import.meta.url),
      { type: 'module' },
    );
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<ParseResponse>) => {
      const message = event.data;
      const pending = pendingRef.current.get(message.id);
      if (!pending) return;
      pendingRef.current.delete(message.id);
      // Ein späterer Drop oder Schließen macht ältere Antworten irrelevant.
      if (message.id !== requestRef.current) return;
      if (!message.ok) {
        setLoading(false);
        setStatus(`Fehler: ${message.error}`);
        return;
      }
      applyReport(
        message.name,
        pending.buffer,
        message.summary,
        pending.restore,
      );
    };
    worker.onerror = () => {
      pendingRef.current.clear();
      setLoading(false);
      setStatus('Der Parser konnte nicht gestartet werden.');
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
      pendingRef.current.clear();
    };
  }, [applyReport, setLoading, setStatus]);

  useEffect(() => {
    let cancelled = false;
    const initialRequest = requestRef.current;
    void (async () => {
      const restored = await readLastReport();
      if (cancelled || requestRef.current !== initialRequest || !restored)
        return;
      const { stored, session } = restored;
      const summary = restoredSummary(stored);
      const bytes = restoredBytes(stored);
      if (summary) {
        applyReport(stored.name, bytes, summary, session);
        return;
      }
      const worker = workerRef.current;
      if (!worker) {
        setStatus('Der Parser ist noch nicht bereit.');
        return;
      }
      const id = ++requestRef.current;
      setLoading(true);
      setStatus(`stelle ${stored.name} wieder her …`);
      pendingRef.current.set(id, {
        buffer: bytes,
        name: stored.name,
        restore: session,
      });
      worker.postMessage({ buffer: bytes, name: stored.name, id });
    })().catch((error: unknown) => {
      if (!cancelled && requestRef.current === initialRequest) {
        setLoading(false);
        setStatus(`Wiederherstellung fehlgeschlagen: ${errorMessage(error)}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [applyReport, setLoading, setStatus]);

  const loadFile = useCallback(
    async (file: File) => {
      if (exporting) return;
      const worker = workerRef.current;
      if (!worker) {
        setStatus('Der Parser ist noch nicht bereit.');
        return;
      }
      const id = ++requestRef.current;
      setLoading(true);
      setStatus(`Lade ${file.name} …`);
      try {
        const buffer = await file.arrayBuffer();
        if (id !== requestRef.current) return;
        pendingRef.current.set(id, { buffer, name: file.name });
        worker.postMessage({ buffer, name: file.name, id });
      } catch (error) {
        if (id === requestRef.current) {
          setLoading(false);
          setStatus(
            `Datei konnte nicht gelesen werden: ${errorMessage(error)}`,
          );
        }
      }
    },
    [exporting, setLoading, setStatus],
  );

  const clearReport = useCallback(() => {
    requestRef.current += 1;
    pendingRef.current.clear();
    clearSavedSession();
    setLoading(false);
    setReport(null);
    setSelected(null);
    setPlane(0);
    setViewport(null);
    setRestoredViewport(null);
    setRenames(new Map());
    currentReportIdRef.current = null;
    pendingSelectRef.current = null;
    setPromptAction(null);
    setPngOpen(false);
    setOverlayTool('none');
    setExportProgress(null);
    setStorageNote('');
    setStatus(INITIAL_STATUS);
  }, [
    setExportProgress,
    setLoading,
    setPlane,
    setPngOpen,
    setOverlayTool,
    setReport,
    setRenames,
    setRestoredViewport,
    setSelected,
    setStatus,
    setStorageNote,
    setViewport,
  ]);

  const openStoredReport = useCallback(
    async (id: string) => {
      if (exporting || loading || libraryBusy) return;
      setLibraryOpen(false);
      if (report && snapshotId(report) === id) return;

      const requestId = ++requestRef.current;
      pendingRef.current.clear();
      setLibraryBusy(true);
      setLoading(true);
      setStatus(`stelle gespeicherte Karte …`);
      try {
        const stored = await readStoredReport(id);
        if (requestId !== requestRef.current) return;
        if (!stored) {
          setLoading(false);
          setStatus('Gespeicherte Karte nicht gefunden.');
          await refreshLibrary();
          return;
        }
        const session = readSession(browserStore());
        const restore = session?.report === id ? session : undefined;
        const bytes = restoredBytes(stored);
        const summary = restoredSummary(stored);
        if (summary) {
          applyReport(stored.name, bytes, summary, restore);
        } else {
          const worker = workerRef.current;
          if (!worker) {
            setLoading(false);
            setStatus('Der Parser ist noch nicht bereit.');
            return;
          }
          pendingRef.current.set(requestId, {
            buffer: bytes,
            name: stored.name,
            restore,
          });
          worker.postMessage({
            buffer: bytes,
            name: stored.name,
            id: requestId,
          });
        }
      } catch (error) {
        if (requestId === requestRef.current) {
          setLoading(false);
          setStatus(
            `Karte konnte nicht geöffnet werden: ${errorMessage(error)}`,
          );
        }
      } finally {
        setLibraryBusy(false);
      }
    },
    [
      applyReport,
      exporting,
      libraryBusy,
      loading,
      refreshLibrary,
      report,
      setLoading,
      setStatus,
    ],
  );

  const deleteStoredReport = useCallback(
    async (id: string) => {
      if (exporting || loading || libraryBusy) return;
      setLibraryBusy(true);
      try {
        const pending = pendingSavesRef.current.get(id);
        if (pending) await pending.catch(() => undefined);
        await deleteReport(id);
        if (report && snapshotId(report) === id) clearReport();
        await refreshLibrary();
        setStatus('Karte aus der Bibliothek gelöscht.');
      } catch (error) {
        setStatus(`Löschen fehlgeschlagen: ${errorMessage(error)}`);
      } finally {
        setLibraryBusy(false);
      }
    },
    [
      clearReport,
      exporting,
      libraryBusy,
      loading,
      refreshLibrary,
      report,
      setStatus,
    ],
  );

  const closeCurrentReport = useCallback(() => {
    setLibraryOpen(false);
    clearReport();
  }, [clearReport]);

  const gotoPlace = useCallback(
    (place: Place) => {
      const view = mapViewRef.current;
      if (!view) return;
      if (place.kind === 'region') {
        const region = place.region;
        const message = `${region.name} (${region.x},${region.y}) · Ebene ${region.plane}`;
        if (region.plane !== view.currentPlane) {
          pendingSelectRef.current = { region, fly: true, message };
          setPlane(region.plane);
          return;
        }
        view.selectRegion(region);
        view.flyToCell(region.x, region.y);
        setStatus(message);
      } else {
        view.selectRegion(null);
        view.flyToBounds(place.minX, place.minY, place.maxX, place.maxY);
        setStatus(`Insel ${place.name} · ${place.cells} Hex`);
      }
    },
    [setPlane, setStatus],
  );

  const showPromptStatus = useCallback((text: string) => {
    calculatorRef.current?.showStatus(text, false);
  }, []);

  useEffect(() => {
    if (libraryOpen) void refreshLibrary();
  }, [libraryOpen, refreshLibrary]);

  // Die Prompt-Logik schreibt Status und Warnfarbe direkt in diese Zeile.
  // React aktualisiert sie nur bei einem neuen Status-Atom, nicht bei jeder
  // Prompt-Eingabe (das würde eine imperativ gesetzte Meldung überschreiben).
  useEffect(() => {
    const element = statusRef.current;
    if (!element) return;
    element.textContent = status;
    element.classList.remove('warn');
  }, [status]);

  useEffect(() => {
    try {
      writeView(settings, window.localStorage);
    } catch {
      // private mode oder blockierter Storage: die Shell funktioniert weiter.
    }
  }, [settings]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: promptRevision ist der bewusst externe Session-Trigger der Prompt-Logik.
  useEffect(() => {
    if (!report) return;
    const timer = window.setTimeout(() => {
      const current = restoredViewport ?? viewport;
      if (current) {
        saveSessionSnapshot(
          report,
          current,
          selected,
          calculatorRef.current?.getPromptSession(),
        );
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [promptRevision, report, restoredViewport, selected, viewport]);

  function updateSetting<K extends keyof ViewSettings>(
    key: K,
    value: ViewSettings[K],
  ): void {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  const exportCr = useCallback(async () => {
    if (!report || exporting) return;
    setExporting(true);
    setExportProgress(null);
    setStatus('schreibe .cr …');
    try {
      // Let the status and exporting overlay paint before the synchronous encoder.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      const patches = patchesForRenames(report.summary.regions, renames);
      const out = buildReportExport(
        report.bytes,
        patches,
        exportFilename(report.name, 'portolan', 'cr'),
      );
      saveBlob(out.blob, out.filename);
      const notes = [megabytes(out.blob.size), out.charset];
      if (patches.length) {
        notes.push(`${out.written} Regionen mit neuem Inselnamen`);
      }
      if (out.skipped) {
        notes.push(
          `${out.skipped} Umbenennungen ohne Region in diesem Bericht`,
        );
      }
      if (out.replaced) {
        notes.push(`${out.replaced} Zeichen passen nicht in ${out.charset}`);
      }
      setStatus(`.cr gespeichert: ${out.filename} · ${notes.join(' · ')}`);
    } catch (error) {
      setStatus(`.cr fehlgeschlagen: ${errorMessage(error)}`);
    } finally {
      setExporting(false);
      setExportProgress(null);
    }
  }, [exporting, report, renames, setExporting, setExportProgress, setStatus]);

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col">
        <header
          id="topbar"
          className="flex flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2"
        >
          <BrandCard />
          <div className="flex flex-wrap items-center gap-2">
            <ChangelogDialog />
            <Menubar>
              <Menu
                inMenubar
                tooltip="Datei-Menü"
                trigger={
                  <Button>
                    <FolderOpen size={16} aria-hidden="true" />
                    Datei
                  </Button>
                }
              >
                <MenuItem
                  disabled={exporting}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <MapIcon size={15} aria-hidden="true" />
                  Karte öffnen…
                </MenuItem>
                <MenuItem
                  disabled={exporting || (!report && !loading)}
                  onClick={closeCurrentReport}
                >
                  <X size={15} aria-hidden="true" />
                  Karte schließen
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  disabled={!report || exporting}
                  onClick={() => setNotesDialog('import')}
                >
                  <NotebookText size={15} aria-hidden="true" />
                  Notizen importieren…
                </MenuItem>
                <MenuItem
                  disabled={!report || exporting}
                  onClick={() => setNotesDialog('export')}
                >
                  <NotebookPen size={15} aria-hidden="true" />
                  Notizen exportieren…
                </MenuItem>
                <MenuSeparator />
                <MenuItem
                  disabled={!report || exporting}
                  onClick={() => void exportCr()}
                >
                  <FileDown size={15} aria-hidden="true" />
                  CR exportieren
                </MenuItem>
                <MenuItem
                  disabled={!report || exporting}
                  onClick={() => setPngOpen(true)}
                >
                  <ImageIcon size={15} aria-hidden="true" />
                  PNG exportieren…
                </MenuItem>
              </Menu>

              <MapLibrary
                entries={libraryEntries}
                activeReport={report ? snapshotId(report) : null}
                open={libraryOpen}
                onOpenChange={setLibraryOpen}
                onOpen={(id) => void openStoredReport(id)}
                onDelete={(id) => void deleteStoredReport(id)}
                disabled={exporting || loading || libraryBusy}
                error={libraryError}
              />

              <Menu
                inMenubar
                tooltip="Kartenansicht und Overlay-Optionen"
                contentClassName="flex max-h-[var(--available-height)] flex-col p-1"
                trigger={
                  <Button>
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    Ansicht
                  </Button>
                }
              >
                <div className="flex min-h-0 w-56 flex-col gap-1 overflow-y-auto">
                  <MenuGroup title="Karte">
                    <MenuRadioGroup
                      label="Kartenstil"
                      value={settings.style}
                      onValueChange={(style) => {
                        if (isMapStyle(style)) {
                          updateSetting('style', style);
                        }
                      }}
                    >
                      <MenuRadioItem value="plain">Schlicht</MenuRadioItem>
                      <MenuRadioItem value="classic">Klassisch</MenuRadioItem>
                      <MenuRadioItem value="chart">Seekarte</MenuRadioItem>
                    </MenuRadioGroup>
                    <MenuCheckboxItem
                      id="whirls"
                      checked={settings.whirls}
                      onChange={(checked) => updateSetting('whirls', checked)}
                    >
                      Animationen anzeigen
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      checked={settings.coastalHighlight}
                      onChange={(checked) =>
                        updateSetting('coastalHighlight', checked)
                      }
                    >
                      Küstenwasser hervorheben
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      checked={settings.deepOcean}
                      onChange={(checked) =>
                        updateSetting('deepOcean', checked)
                      }
                    >
                      Tiefsee abdunkeln
                    </MenuCheckboxItem>
                  </MenuGroup>
                  <MenuGroup title="Beschriftung & Marker">
                    <MenuCheckboxItem
                      checked={settings.islands}
                      onChange={(checked) => updateSetting('islands', checked)}
                    >
                      Inselnamen
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      checked={settings.regionNames}
                      onChange={(checked) =>
                        updateSetting('regionNames', checked)
                      }
                    >
                      Regionsnamen
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      checked={settings.coords}
                      onChange={(checked) => updateSetting('coords', checked)}
                    >
                      Koordinaten
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="ruler"
                      checked={settings.ruler}
                      onChange={(checked) => updateSetting('ruler', checked)}
                    >
                      Koordinatenrand
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="hexrose"
                      checked={settings.hexRose}
                      disabled={settings.style !== 'chart'}
                      onChange={(checked) => updateSetting('hexRose', checked)}
                    >
                      Kompass mit Hex-Richtungen
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="monsters"
                      checked={settings.monsters}
                      onChange={(checked) => updateSetting('monsters', checked)}
                    >
                      Monster
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      checked={settings.highlight}
                      onChange={(checked) =>
                        updateSetting('highlight', checked)
                      }
                    >
                      Insel markieren
                    </MenuCheckboxItem>
                  </MenuGroup>
                  <MenuGroup title="Schifffahrt">
                    <MenuCheckboxItem
                      id="harbors"
                      checked={settings.harbors}
                      onChange={(checked) => updateSetting('harbors', checked)}
                    >
                      Häfen &amp; Leuchttürme
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="ships"
                      checked={settings.ships}
                      onChange={(checked) => updateSetting('ships', checked)}
                    >
                      Schiffe
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="landing"
                      checked={settings.landing}
                      onChange={(checked) => updateSetting('landing', checked)}
                    >
                      Anlandbarkeit
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="lhradius"
                      checked={settings.lighthouseRadius}
                      onChange={(checked) =>
                        updateSetting('lighthouseRadius', checked)
                      }
                    >
                      Leuchtturm-Radius
                    </MenuCheckboxItem>
                  </MenuGroup>
                  <MenuGroup title="Eigene Overlays">
                    <MenuCheckboxItem
                      id="userzones"
                      checked={settings.userZones}
                      onChange={(checked) =>
                        updateSetting('userZones', checked)
                      }
                    >
                      Zonen
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="userpins"
                      checked={settings.userPins}
                      onChange={(checked) => updateSetting('userPins', checked)}
                    >
                      Pins
                    </MenuCheckboxItem>
                    <MenuCheckboxItem
                      id="territories"
                      checked={settings.territories}
                      onChange={(checked) =>
                        updateSetting('territories', checked)
                      }
                    >
                      Gebiete
                    </MenuCheckboxItem>
                  </MenuGroup>
                </div>
              </Menu>
            </Menubar>

            <hr
              aria-orientation="vertical"
              className="mx-1 h-6 w-px shrink-0 border-0 bg-line"
            />

            <Tooltip label="Auswahl-Werkzeug">
              <Button
                id="selecttool"
                aria-label="Auswahl-Werkzeug"
                aria-pressed={overlayTool === 'select'}
                className={`size-8 p-0! ${
                  overlayTool === 'select' ? 'border-accent! text-accent!' : ''
                }`}
                disabled={!report || exporting}
                onClick={() =>
                  setOverlayTool(overlayTool === 'select' ? 'none' : 'select')
                }
              >
                <BoxDashed size={16} aria-hidden="true" />
              </Button>
            </Tooltip>
            <Tooltip label="Zonen-Werkzeug">
              <Button
                id="zonetool"
                aria-label="Zonen-Werkzeug"
                aria-pressed={overlayTool === 'zone'}
                className={`size-8 p-0! ${
                  overlayTool === 'zone' ? 'border-accent! text-accent!' : ''
                }`}
                disabled={!report || exporting}
                onClick={() =>
                  setOverlayTool(overlayTool === 'zone' ? 'none' : 'zone')
                }
              >
                <CircleDashed size={16} aria-hidden="true" />
              </Button>
            </Tooltip>
            <Tooltip label="Pin-Werkzeug">
              <Button
                id="pintool"
                aria-label="Pin-Werkzeug"
                aria-pressed={overlayTool === 'pin'}
                className={`size-8 p-0! ${
                  overlayTool === 'pin' ? 'border-accent! text-accent!' : ''
                }`}
                disabled={!report || exporting}
                onClick={() =>
                  setOverlayTool(overlayTool === 'pin' ? 'none' : 'pin')
                }
              >
                <MapPin size={16} aria-hidden="true" />
              </Button>
            </Tooltip>
            <Tooltip label="Gebiete-Werkzeug">
              <Button
                id="areatool"
                aria-label="Gebiete-Werkzeug"
                aria-pressed={overlayTool === 'area'}
                className={`size-8 p-0! ${
                  overlayTool === 'area' ? 'border-accent! text-accent!' : ''
                }`}
                disabled={!report || exporting}
                onClick={() => {
                  if (overlayTool !== 'area')
                    updateSetting('territories', true);
                  setOverlayTool(overlayTool === 'area' ? 'none' : 'area');
                }}
              >
                <Flag size={16} aria-hidden="true" />
              </Button>
            </Tooltip>
            <Tooltip label="Ganze Ebene einpassen">
              <Button
                aria-label="Karte einpassen"
                className="size-8 p-0!"
                disabled={!report}
                onClick={() => {
                  const view = mapViewRef.current;
                  if (!view) return;
                  view.fit();
                  setViewport(view.viewport);
                }}
              >
                <Fullscreen size={16} aria-hidden="true" />
              </Button>
            </Tooltip>
          </div>
          <Tooltip
            label={
              settings.sidebarOpen ? 'Sidebar ausblenden' : 'Sidebar einblenden'
            }
          >
            <Button
              aria-label={
                settings.sidebarOpen
                  ? 'Sidebar ausblenden'
                  : 'Sidebar einblenden'
              }
              className="ml-auto size-8 p-0!"
              onClick={() =>
                setSettings((current) => ({
                  ...current,
                  sidebarOpen: !current.sidebarOpen,
                }))
              }
            >
              {settings.sidebarOpen ? (
                <PanelRightClose size={16} aria-hidden="true" />
              ) : (
                <PanelRightOpen size={16} aria-hidden="true" />
              )}
            </Button>
          </Tooltip>
        </header>

        {/* ! wichtig: das unlayerte Legacy-main-CSS würde sonst die
            Tailwind-Spalten überstimmen und die Sidebar-Spalte reservieren. */}
        <main
          className={`min-h-0 flex-1 ${
            settings.sidebarOpen
              ? 'grid-cols-[minmax(0,1fr)_280px]!'
              : 'grid-cols-1!'
          }`}
        >
          <MapCanvas
            viewRef={mapViewRef}
            onFile={loadFile}
            pendingSelectRef={pendingSelectRef}
            onStatus={showPromptStatus}
          >
            <CalculatorPanel
              ref={calculatorRef}
              action={promptAction}
              onSessionChange={() =>
                setPromptRevision((current) => current + 1)
              }
              onGotoPlace={gotoPlace}
            />
            <ZonePanel />
            <PinPanel />
            <SelectionPanel />
            <TerritoryPanel />
          </MapCanvas>
          {settings.sidebarOpen && (
            <aside
              id="side"
              aria-label="Karteninformationen"
              className="min-h-0 overflow-y-auto border-l border-line bg-panel p-3"
            >
              <div className="space-y-4">
                <MinimapPanel />
                <ReportPanel />
                <RegionDetails viewRef={mapViewRef} />
                <IslandEditor viewRef={mapViewRef} />
                <TerrainLegend viewRef={mapViewRef} />
              </div>
            </aside>
          )}
        </main>

        <footer className="border-t border-line bg-panel px-3 py-1.5 text-muted">
          <div
            ref={statusRef}
            id="status"
            role="status"
            className="truncate"
            title={status}
          />
        </footer>
        <input
          ref={fileInputRef}
          type="file"
          accept=".cr,text/plain"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void loadFile(file);
            event.target.value = '';
          }}
        />
        <PngExportDialog viewRef={mapViewRef} />
        <NotesDialog />
      </div>
    </TooltipProvider>
  );
}
