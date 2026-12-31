import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { CrSummary } from '../../cr/parse.ts';
import type { PendingSelect } from '../../MapCanvas.tsx';
import {
  browserStore,
  clearSavedSession,
  readLastReport,
  readSnapshotRenames,
  restoredBytes,
  restoredSummary,
  saveReportSnapshot,
  snapshotId,
} from '../../persistence.ts';
import {
  deleteReport,
  listReports,
  type MapSession,
  readSession,
  readStoredReport,
  type StoredMapMeta,
  touchReport,
} from '../../settings.ts';
import {
  exportingAtom,
  exportProgressAtom,
  INITIAL_STATUS,
  islandRenamesAtom,
  loadingAtom,
  overlayToolAtom,
  planeAtom,
  pngDialogOpenAtom,
  reportAtom,
  restoredViewportAtom,
  selectedRegionAtom,
  statusAtom,
  storageNoteAtom,
  viewportAtom,
} from '../../state.ts';
import type { PromptAction } from './CalculatorPanel.tsx';
import { errorMessage } from './format.ts';

type ParseResponse =
  | { ok: true; id: number; name: string; summary: CrSummary }
  | { ok: false; id: number; name: string; error: string };

interface PendingRequest {
  buffer: ArrayBuffer;
  name: string;
  restore?: MapSession | undefined;
}

/** Lebenszyklus der Berichte: Parser-Worker, Laden, Wiederherstellen,
 * Kartenbibliothek und Schließen. Nur einmal (in App) aufrufen. */
export function useReports() {
  const [report, setReport] = useAtom(reportAtom);
  const [loading, setLoading] = useAtom(loadingAtom);
  const exporting = useAtomValue(exportingAtom);
  const setStatus = useSetAtom(statusAtom);
  const setPlane = useSetAtom(planeAtom);
  const setSelected = useSetAtom(selectedRegionAtom);
  const setOverlayTool = useSetAtom(overlayToolAtom);
  const setViewport = useSetAtom(viewportAtom);
  const setRenames = useSetAtom(islandRenamesAtom);
  const setRestoredViewport = useSetAtom(restoredViewportAtom);
  const setStorageNote = useSetAtom(storageNoteAtom);
  const setPngOpen = useSetAtom(pngDialogOpenAtom);
  const setExportProgress = useSetAtom(exportProgressAtom);
  const [libraryEntries, setLibraryEntries] = useState<StoredMapMeta[]>([]);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [promptAction, setPromptAction] = useState<PromptAction | null>(null);
  const pendingSelectRef = useRef<PendingSelect | null>(null);
  const currentReportIdRef = useRef<string | null>(null);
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
        ...(restore?.origin !== undefined ? { origin: restore.origin } : {}),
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
      new URL('../../worker/parse-worker.ts', import.meta.url),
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

  useEffect(() => {
    if (libraryOpen) void refreshLibrary();
  }, [libraryOpen, refreshLibrary]);

  return {
    loadFile,
    openStoredReport,
    deleteStoredReport,
    closeCurrentReport,
    libraryEntries,
    libraryOpen,
    setLibraryOpen,
    libraryError,
    libraryBusy,
    promptAction,
    pendingSelectRef,
  };
}

export type Reports = ReturnType<typeof useReports>;
