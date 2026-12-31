import { useAtomValue, useSetAtom } from 'jotai';
import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import ghostMap from './assets/ghost-map.svg';
import { copyEntries } from './copy.ts';
import { MapView } from './render/map-view.ts';
import { FlipbookOverlay, TerrainSprites } from './render/sprites.ts';
import {
  exportingAtom,
  exportProgressAtom,
  hasRouteAtom,
  hoveredRegionAtom,
  islandRenamesAtom,
  loadingAtom,
  mapSettingsAtom,
  mapViewAtom,
  markedRegionsAtom,
  overlayToolAtom,
  planeAtom,
  reportAtom,
  restoredViewportAtom,
  selectedPinAtom,
  selectedRegionAtom,
  selectedZoneAtom,
  statusAtom,
  terrainSpritesAtom,
  viewportAtom,
} from './state.ts';
import { ContextMenu, type ContextMenuState } from './ui/react/ContextMenu.tsx';
import { useFileDrop } from './ui/react/useFileDrop.ts';
import { useOverlays } from './ui/react/useOverlays.ts';

export interface PendingSelect {
  region: import('./model.ts').Region;
  fly: boolean;
  message?: string;
}

interface MapCanvasProps {
  /** Imperativer Renderer bleibt an der Canvas gebunden; die Shell steuert ihn per Ref. */
  viewRef: RefObject<MapView | null>;
  onFile: (file: File) => void;
  /** Eine Suche oder eine wiederhergestellte Auswahl nach dem Setzen der Ebene. */
  pendingSelectRef: RefObject<PendingSelect | null>;
  onStatus?: (text: string) => void;
  children?: ReactNode;
}

export function MapCanvas({
  viewRef,
  onFile,
  pendingSelectRef,
  onStatus,
  children,
}: MapCanvasProps) {
  const wrapRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<MapView | null>(null);
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const settings = useAtomValue(mapSettingsAtom);
  const loading = useAtomValue(loadingAtom);
  const exporting = useAtomValue(exportingAtom);
  const exportProgress = useAtomValue(exportProgressAtom);
  const restoredViewport = useAtomValue(restoredViewportAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const setSelected = useSetAtom(selectedRegionAtom);
  const setHovered = useSetAtom(hoveredRegionAtom);
  const setMapView = useSetAtom(mapViewAtom);
  const overlayTool = useAtomValue(overlayToolAtom);
  const setMarkedRegions = useSetAtom(markedRegionsAtom);
  const setHasRoute = useSetAtom(hasRouteAtom);
  const setSelectedZone = useSetAtom(selectedZoneAtom);
  const setSelectedPin = useSetAtom(selectedPinAtom);
  const setStatus = useSetAtom(statusAtom);
  const setTerrainSprites = useSetAtom(terrainSpritesAtom);
  const setViewport = useSetAtom(viewportAtom);
  const setRestoredViewport = useSetAtom(restoredViewportAtom);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  const dragging = useFileDrop(onFile, exporting);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const view = new MapView(canvas);
    setMapView(view);
    viewRef.current = view;
    setView(view);
    view.onSelect = (region) => setSelected(region);
    view.onHover = (region) => setHovered(region);
    view.onView = (viewport) => {
      setContextMenu(null);
      setViewport(viewport);
    };
    view.onContextPick = (region, clientX, clientY) => {
      setContextMenu({
        entries: copyEntries(region, view.islandNameAt(region)),
        x: clientX,
        y: clientY,
      });
    };
    view.onSelectionChange = () => setMarkedRegions(view.selectionRegions());
    view.onRouteChange = setHasRoute;
    setHasRoute(false);
    setMarkedRegions([]);
    setTerrainSprites(null);

    let active = true;
    // Die Bilder sind optional: ohne sie bleibt die flache Kartenansicht nutzbar.
    void TerrainSprites.load()
      .then((sprites) => {
        if (!active) return;
        view.sprites = sprites;
        setTerrainSprites(sprites);
        view.draw();
      })
      .catch(() => {
        if (active) setTerrainSprites(null);
      });
    void FlipbookOverlay.load()
      .then((overlay) => {
        if (!active) return;
        view.whirlOverlay = overlay;
        view.draw();
      })
      .catch(() => {});
    void FlipbookOverlay.load('terrain/volcano-flipbook.png')
      .then((overlay) => {
        if (!active) return;
        view.volcanoOverlay = overlay;
        view.draw();
      })
      .catch(() => {});

    const resize = () => {
      view.resize(
        wrap.clientWidth,
        wrap.clientHeight,
        window.devicePixelRatio || 1,
      );
      setViewport(view.viewport);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();

    return () => {
      active = false;
      observer.disconnect();
      view.dispose();
      view.onSelect = null;
      view.onHover = null;
      view.onView = null;
      view.onSelectionChange = null;
      view.onContextPick = null;
      setMapView(null);
      viewRef.current = null;
      setMarkedRegions([]);
      setTerrainSprites(null);
      setView(null);
    };
  }, [
    setHovered,
    setSelected,
    setMapView,
    setMarkedRegions,
    setHasRoute,
    setTerrainSprites,
    setViewport,
    viewRef,
  ]);

  useOverlays(view, onStatus);

  useEffect(() => {
    if (!view) return;
    view.setIslandNames(renames);
  }, [renames, view]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: ein Werkzeugwechsel schließt das Menü.
  useEffect(() => setContextMenu(null), [overlayTool]);

  useEffect(() => {
    setContextMenu(null);
    if (!view) return;
    setSelected(null);
    setHovered(null);
    setMarkedRegions([]);
    setSelectedZone(null);
    setSelectedPin(null);
    if (!report) {
      view.setData([], 0);
      setViewport(view.viewport);
      return;
    }
    view.setData(report.summary.regions, plane);
    const pending = pendingSelectRef.current;
    pendingSelectRef.current = null;
    if (pending && pending.region.plane === plane) {
      view.selectRegion(pending.region);
      if (pending.fly) view.flyToCell(pending.region.x, pending.region.y);
      if (pending.message) setStatus(pending.message);
    }
    setViewport(view.viewport);
  }, [
    pendingSelectRef,
    plane,
    report,
    setHovered,
    setSelected,
    setMarkedRegions,
    setSelectedPin,
    setSelectedZone,
    setStatus,
    setViewport,
    view,
  ]);

  useEffect(() => {
    if (!view || !report || !restoredViewport) return;
    if (restoredViewport.plane === plane) view.setView(restoredViewport);
    setViewport(view.viewport);
    setRestoredViewport(null);
  }, [plane, report, restoredViewport, setRestoredViewport, setViewport, view]);

  useEffect(() => {
    if (!view) return;
    view.mapStyle = settings.style;
    view.showWhirls = settings.whirls;
    view.showIslands = settings.islands;
    view.showHighlight = settings.highlight;
    view.showDeep = settings.deepOcean;
    view.showCoastal = settings.coastalHighlight;
    view.showRegionNames = settings.regionNames;
    view.showCoords = settings.coords;
    view.showHarbors = settings.harbors;
    view.showShips = settings.ships;
    view.showMonsters = settings.monsters;
    view.showLanding = settings.landing;
    view.showRuler = settings.ruler;
    view.hexRose = settings.hexRose;
    view.showLighthouseRadius = settings.lighthouseRadius;
    view.showUserZones = settings.userZones;
    view.showUserPins = settings.userPins;
    view.showTerritories = settings.territories;
    view.draw();
  }, [settings, view]);

  return (
    <section
      ref={wrapRef}
      id="canvaswrap"
      role="application"
      aria-label="Karte und Drop-Zone"
      className={`relative min-h-0 min-w-0 ${
        dragging
          ? 'dragging outline-2 -outline-offset-10 outline-dashed outline-muted'
          : ''
      }`}
    >
      <canvas ref={canvasRef} id="map" aria-label="Eressea-Karte" />
      {contextMenu && (
        <ContextMenu menu={contextMenu} onClose={closeContextMenu} />
      )}
      {(dragging || (!report && !loading && !exporting)) && (
        /* Während eines Drags rahmt der Outline des Wraps; eine Border hier
           wäre ein zweiter Rahmen. Über einer echten Karte muss der Schleier
           decken, sonst verblasst die Zeile. */
        <div
          id="drop"
          className={`pointer-events-none absolute inset-4 grid place-items-center content-center gap-y-1.5 rounded-lg border-dashed border-muted text-center text-[20px] ${
            dragging ? '' : 'border-2'
          } ${report ? 'on-map bg-[rgb(11_14_19/0.85)]' : 'bg-[rgb(11_14_19/0.42)]'}`}
        >
          {/* Die Ghost-Karte (scripts/build-ghost-map.ts) gehört zur leeren
              Ansicht und läuft zum Rand hin im Nebel aus. */}
          {!report && (
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-contain bg-center bg-no-repeat opacity-45 [mask-image:radial-gradient(ellipse_78%_76%_at_50%_48%,#000_8%,transparent_55%)]"
              style={{ backgroundImage: `url("${ghostMap}")` }}
            />
          )}
          <span className="whitespace-nowrap [text-shadow:0_2px_14px_rgb(0_0_0/0.9)]">
            CR-Bericht hier ablegen
          </span>
          {/* Der Satz spiegelt die Drop-Semantik — bei anderem Verhalten
              anpassen. */}
          {report ? (
            <small className="drop-note text-[13px] text-text">
              Schliesst die aktuelle Karte.
            </small>
          ) : (
            <small className="text-[13px] text-muted">
              Die Datei bleibt im Browser.
            </small>
          )}
        </div>
      )}
      <div
        id="loading"
        role="status"
        aria-live="polite"
        hidden={!loading && !exporting}
        className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[rgb(11_14_19/0.72)]"
      >
        <div
          className="size-8 animate-spinner rounded-full border-3 border-line border-t-[#f6e0a6] motion-reduce:animate-none"
          aria-hidden="true"
        />
        <span id="loadingtext" className="tabular-nums">
          {loading
            ? 'Bericht wird gelesen …'
            : exportProgress === null
              ? 'Export wird verarbeitet …'
              : `Export … ${Math.round(exportProgress * 100)} %`}
        </span>
        {exporting && exportProgress !== null && (
          <div
            id="progressbar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(exportProgress * 100)}
            className="h-1 w-48 overflow-hidden rounded bg-line"
          >
            <div
              id="progressfill"
              className="h-full bg-accent"
              style={{ width: `${Math.round(exportProgress * 100)} %` }}
            />
          </div>
        )}
      </div>
      {children}
    </section>
  );
}
