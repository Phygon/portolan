import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import ghostMap from './assets/ghost-map.svg';
import { type CopyEntry, copyEntries } from './copy.ts';
import { browserStore, snapshotId } from './persistence.ts';
import { MapView } from './render/map-view.ts';
import { FlipbookOverlay, TerrainSprites } from './render/sprites.ts';
import {
  readPins,
  readTerritories,
  readUserZones,
  savePins,
  saveTerritories,
  saveUserZones,
} from './settings.ts';
import {
  exportingAtom,
  exportProgressAtom,
  hoveredRegionAtom,
  islandRenamesAtom,
  loadingAtom,
  mapViewAtom,
  markedRegionsAtom,
  overlayToolAtom,
  pinColorAtom,
  planeAtom,
  reportAtom,
  restoredViewportAtom,
  selectedPinAtom,
  selectedRegionAtom,
  selectedZoneAtom,
  statusAtom,
  terrainSpritesAtom,
  territoriesAtom,
  territoryGroupAtom,
  userPinsAtom,
  userZonesAtom,
  viewportAtom,
  viewSettingsAtom,
  zoneColorAtom,
} from './state.ts';

export interface PendingSelect {
  region: import('./model.ts').Region;
  fly: boolean;
  message?: string;
}

interface ContextMenuState {
  entries: CopyEntry[];
  x: number;
  y: number;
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
  const dragDepthRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [view, setView] = useState<MapView | null>(null);
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const settings = useAtomValue(viewSettingsAtom);
  const loading = useAtomValue(loadingAtom);
  const exporting = useAtomValue(exportingAtom);
  const exportProgress = useAtomValue(exportProgressAtom);
  const restoredViewport = useAtomValue(restoredViewportAtom);
  const renames = useAtomValue(islandRenamesAtom);
  const setSelected = useSetAtom(selectedRegionAtom);
  const setHovered = useSetAtom(hoveredRegionAtom);
  const setMapView = useSetAtom(mapViewAtom);
  const overlayTool = useAtomValue(overlayToolAtom);
  const setOverlayTool = useSetAtom(overlayToolAtom);
  const setMarkedRegions = useSetAtom(markedRegionsAtom);
  const setUserZones = useSetAtom(userZonesAtom);
  const [territories, setTerritories] = useAtom(territoriesAtom);
  const [territoryGroup, setTerritoryGroup] = useAtom(territoryGroupAtom);
  const gameRef = useRef('');
  const setUserPins = useSetAtom(userPinsAtom);
  const setSelectedZone = useSetAtom(selectedZoneAtom);
  const setSelectedPin = useSetAtom(selectedPinAtom);
  const setZoneColor = useSetAtom(zoneColorAtom);
  const setPinColor = useSetAtom(pinColorAtom);
  const setStatus = useSetAtom(statusAtom);
  const setTerrainSprites = useSetAtom(terrainSpritesAtom);
  const setViewport = useSetAtom(viewportAtom);
  const setRestoredViewport = useSetAtom(restoredViewportAtom);
  const reportIdRef = useRef<string | null>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dragging, setDragging] = useState(false);

  async function copyContextValue(entry: CopyEntry): Promise<void> {
    try {
      await navigator.clipboard.writeText(entry.value);
      setStatus(`${entry.label} kopiert`);
    } catch {
      setStatus('Kopieren fehlgeschlagen');
    }
  }

  useLayoutEffect(() => {
    const menu = contextMenuRef.current;
    if (!menu || !contextMenu) return;
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(
      4,
      Math.min(contextMenu.x, window.innerWidth - rect.width - 4),
    )}px`;
    menu.style.top = `${Math.max(
      4,
      Math.min(contextMenu.y, window.innerHeight - rect.height - 4),
    )}px`;
  }, [contextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const isInside = (target: EventTarget | null) =>
      target instanceof Node && contextMenuRef.current?.contains(target);
    const onClick = (event: MouseEvent) => {
      if (!isInside(event.target)) setContextMenu(null);
    };
    const onContextMenu = (event: MouseEvent) => {
      if (!isInside(event.target)) setContextMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('contextmenu', onContextMenu, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('contextmenu', onContextMenu, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [contextMenu]);

  // Die globale Drag-Behandlung gehört in die React-Karte.
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      event.dataTransfer?.types.includes('Files') ?? false;
    const endDrag = () => {
      dragDepthRef.current = 0;
      setDragging(false);
    };
    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepthRef.current += 1;
      setDragging(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = () => {
      if (dragDepthRef.current === 0) return;
      dragDepthRef.current -= 1;
      if (dragDepthRef.current === 0) endDrag();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      endDrag();
      if (exporting) return;
      const file = event.dataTransfer?.files[0];
      if (file) onFile(file);
    };

    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      dragDepthRef.current = 0;
      setDragging(false);
    };
  }, [exporting, onFile]);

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
    view.onToolExit = () => setOverlayTool('none');
    view.onZonesChange = (zones) => {
      setUserZones(zones.map((zone) => ({ ...zone })));
      setSelectedZone((current) => {
        if (!current) return null;
        const updated = zones.find((zone) => zone.id === current.id);
        return updated ? { ...updated } : null;
      });
      if (reportIdRef.current) {
        saveUserZones(zones, reportIdRef.current, browserStore());
      }
    };
    view.onZoneSelect = (zone) => {
      if (view.overlayTool !== 'zone') return;
      setSelectedZone(zone ? { ...zone } : null);
      if (zone) setZoneColor(zone.color);
    };
    view.onTerritoriesChange = (state, group) => {
      setTerritories(state);
      setTerritoryGroup(group);
      saveTerritories(state, gameRef.current, browserStore());
    };
    view.onPinsChange = (pins) => {
      setUserPins(pins.map((pin) => ({ ...pin })));
      setSelectedPin((current) => {
        if (!current) return null;
        const updated = pins.find((pin) => pin.id === current.id);
        return updated ? { ...updated } : null;
      });
      if (reportIdRef.current) {
        savePins(pins, reportIdRef.current, browserStore());
      }
    };
    view.onPinSelect = (pin) => {
      if (view.overlayTool !== 'pin') return;
      setSelectedPin(pin ? { ...pin } : null);
      if (pin) setPinColor(pin.color);
    };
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
      view.onSelect = null;
      view.onHover = null;
      view.onView = null;
      view.onSelectionChange = null;
      view.onToolExit = null;
      view.onZonesChange = null;
      view.onZoneSelect = null;
      view.onPinsChange = null;
      view.onTerritoriesChange = null;
      view.onPinSelect = null;
      view.onContextPick = null;
      reportIdRef.current = null;
      setUserZones([]);
      setUserPins([]);
      setSelectedZone(null);
      setSelectedPin(null);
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
    setOverlayTool,
    setTerrainSprites,
    setUserPins,
    setUserZones,
    setTerritories,
    setTerritoryGroup,
    setSelectedPin,
    setSelectedZone,
    setZoneColor,
    setPinColor,
    setViewport,
    viewRef,
  ]);

  useEffect(() => {
    setContextMenu(null);
    if (!view) return;
    view.setOverlayTool(overlayTool);
    if (overlayTool !== 'zone') setSelectedZone(null);
    if (overlayTool !== 'pin') setSelectedPin(null);
  }, [overlayTool, setSelectedPin, setSelectedZone, view]);

  useEffect(() => {
    if (!view) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const tool = view.overlayTool;
      if (tool === 'none') return;
      const target = event.target;
      const inField =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;
      const captionId =
        tool === 'zone' ? 'zonelabel' : tool === 'pin' ? 'pinlabel' : null;
      const deleteEmptyCaption =
        (event.key === 'Delete' || event.key === 'Backspace') &&
        target instanceof HTMLInputElement &&
        target.id === captionId &&
        target.value === '';
      if (inField) {
        if (event.key === 'Escape' && target instanceof HTMLInputElement)
          target.blur();
        if (!deleteEmptyCaption) return;
        event.preventDefault();
      }
      // already handled: Esc cancels a drag in a tool panel
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setOverlayTool('none');
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (tool === 'zone' && view.deleteSelectedZone()) {
          setStatus('Zone gelöscht');
          onStatus?.('Zone gelöscht');
        }
        if (tool === 'pin' && view.deleteSelectedPin()) {
          setStatus('Pin gelöscht');
          onStatus?.('Pin gelöscht');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setOverlayTool, setStatus, view, onStatus]);

  const game = report?.summary.game ?? '';
  useEffect(() => {
    gameRef.current = game;
    setTerritories(readTerritories(game, browserStore()));
    setTerritoryGroup(null);
  }, [game, setTerritories, setTerritoryGroup]);

  useEffect(() => {
    view?.setTerritories(territories, territoryGroup);
  }, [territories, territoryGroup, view]);

  useEffect(() => {
    if (!view) return;
    view.setIslandNames(renames);
  }, [renames, view]);

  useEffect(() => {
    if (!view) return;
    const id = report ? snapshotId(report) : null;
    reportIdRef.current = id;
    const zones = id ? readUserZones(id, browserStore()) : [];
    const pins = id ? readPins(id, browserStore()) : [];
    view.setUserZones(zones);
    view.setPins(pins);
    setUserZones(zones);
    setUserPins(pins);
    setSelectedZone(null);
    setSelectedPin(null);
  }, [
    report,
    setSelectedPin,
    setSelectedZone,
    setUserPins,
    setUserZones,
    view,
  ]);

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
        <div
          ref={contextMenuRef}
          id="ctxmenu"
          role="menu"
          aria-label="Region kopieren"
          className="fixed z-50 min-w-44 max-w-[calc(100vw-8px)] rounded-md border border-line bg-panel p-1 text-sm text-text shadow-xl"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {contextMenu.entries.map((entry) => (
            <button
              key={entry.label}
              type="button"
              role="menuitem"
              className="flex w-full cursor-pointer items-baseline justify-between gap-4 rounded px-2 py-1 text-left hover:bg-control"
              onClick={() => {
                setContextMenu(null);
                void copyContextValue(entry);
              }}
            >
              <span className="shrink-0 text-muted">{entry.label}</span>
              <span className="min-w-0 break-words text-right">
                {entry.value}
              </span>
            </button>
          ))}
        </div>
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
