import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { MapCanvas } from './MapCanvas.tsx';
import { saveSessionSnapshot } from './persistence.ts';
import type { MapView } from './render/map-view.ts';
import type { Place } from './search/search.ts';
import { writeView } from './settings.ts';
import {
  planeAtom,
  reportAtom,
  restoredViewportAtom,
  selectedRegionAtom,
  statusAtom,
  storageNoteAtom,
  viewportAtom,
  viewSettingsAtom,
} from './state.ts';
import {
  type CalculatorHandle,
  CalculatorPanel,
} from './ui/react/CalculatorPanel.tsx';
import { IslandPanel } from './ui/react/IslandPanel.tsx';
import { Tooltip, TooltipProvider } from './ui/react/index.ts';
import { MinimapPanel } from './ui/react/MinimapPanel.tsx';
import { NotesDialog } from './ui/react/NotesDialog.tsx';
import { PngExportDialog } from './ui/react/PngExportDialog.tsx';
import { RegionDetails } from './ui/react/RegionDetails.tsx';
import { RoutePanel } from './ui/react/RoutePanel.tsx';
import { SelectionPanel } from './ui/react/SelectionPanel.tsx';
import { TerrainLegend } from './ui/react/TerrainLegend.tsx';
import { TerritoryPanel } from './ui/react/TerritoryPanel.tsx';
import { ToolBar } from './ui/react/ToolBar.tsx';
import { TopBar } from './ui/react/TopBar.tsx';
import { useReports } from './ui/react/useReports.ts';
import { useShortcuts } from './ui/react/useShortcuts.ts';
import { PinPanel, ZonePanel } from './ui/react/ZonePinPanel.tsx';

export default function App() {
  useShortcuts();
  const report = useAtomValue(reportAtom);
  useEffect(() => {
    const name = report?.name.replace(/\.[^.]+$/, '');
    document.title = `Portolan · ${name || 'Das ultimative Kartentool'}`;
  }, [report]);
  const setPlane = useSetAtom(planeAtom);
  const settings = useAtomValue(viewSettingsAtom);
  const storageNote = useAtomValue(storageNoteAtom);
  // vor dem Malen und vor den Effekten der Kinder (Minimap liest die Tokens)
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset['theme'] = settings.style === 'chart' ? 'chart' : 'slate';
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        getComputedStyle(root).getPropertyValue('--color-bg').trim(),
      );
  }, [settings.style]);
  const selected = useAtomValue(selectedRegionAtom);
  const viewport = useAtomValue(viewportAtom);
  const [status, setStatus] = useAtom(statusAtom);
  const restoredViewport = useAtomValue(restoredViewportAtom);
  const [promptRevision, setPromptRevision] = useState(0);

  const mapViewRef = useRef<MapView | null>(null);
  const calculatorRef = useRef<CalculatorHandle | null>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const reports = useReports();
  const { loadFile, promptAction, pendingSelectRef } = reports;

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
    [pendingSelectRef, setPlane, setStatus],
  );

  const showPromptStatus = useCallback((text: string) => {
    calculatorRef.current?.showStatus(text, false);
  }, []);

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

  return (
    <TooltipProvider>
      <div className="isolate flex h-full min-h-0 flex-col">
        <TopBar reports={reports} />

        <main
          className={`relative grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] ${
            settings.sidebarOpen
              ? 'md:grid-cols-[auto_minmax(0,1fr)_280px]'
              : ''
          }`}
        >
          <ToolBar />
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
            <IslandPanel />
            <RoutePanel
              onUndo={() => calculatorRef.current?.undoRoute()}
              onClear={() => calculatorRef.current?.clearRoute()}
            />
          </MapCanvas>
          {settings.sidebarOpen && (
            <aside
              id="side"
              aria-label="Karteninformationen"
              className="min-h-0 overflow-y-auto border-l border-line bg-panel p-3 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:w-[280px] max-md:max-w-[calc(100%-45px)] max-md:shadow-xl"
            >
              <div className="space-y-4">
                <MinimapPanel />
                <RegionDetails viewRef={mapViewRef} />
                <TerrainLegend viewRef={mapViewRef} />
              </div>
            </aside>
          )}
        </main>

        <footer className="flex gap-3 border-t border-line bg-panel px-3 py-1.5 text-muted">
          <Tooltip label={status}>
            <div
              ref={statusRef}
              id="status"
              role="status"
              // per Tab erreichbar: der Tooltip zeigt den abgeschnittenen Text
              // biome-ignore lint/a11y/noNoninteractiveTabindex: siehe oben
              tabIndex={0}
              className="min-w-0 flex-1 focus-visible:outline focus-visible:outline-accent md:truncate"
            />
          </Tooltip>
          {storageNote && <p className="text-danger">{storageNote}</p>}
        </footer>
        <PngExportDialog viewRef={mapViewRef} />
        <NotesDialog />
      </div>
    </TooltipProvider>
  );
}
