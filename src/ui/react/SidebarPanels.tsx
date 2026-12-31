import { Select as BaseSelect } from '@base-ui/react/select';
import { useAtomValue, useSetAtom } from 'jotai';
import { Check, ChevronsUpDown, PictureInPicture2 } from 'lucide-react';
import {
  Fragment,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import {
  type Region,
  type Ship,
  TERRAIN_LABELS,
  type Terrain,
} from '../../model.ts';
import { flatColor, type MapStyle } from '../../render/map-style.ts';
import type { MapView } from '../../render/map-view.ts';
import { Minimap } from '../../render/minimap.ts';
import { monsterText } from '../../render/monsters.ts';
import type { TerrainSprites } from '../../render/sprites.ts';
import {
  hoveredRegionAtom,
  islandRenamesAtom,
  mapViewAtom,
  markedRegionsAtom,
  planeAtom,
  reportAtom,
  selectedRegionAtom,
  statusAtom,
  storageNoteAtom,
  terrainSpritesAtom,
  viewportAtom,
  viewSettingsAtom,
} from '../../state.ts';

type FoldSetting =
  | 'reportOpen'
  | 'regionOpen'
  | 'terrainOpen'
  | 'minimapOpen'
  | 'islandOpen';

interface SidebarFoldProps {
  id: 'reportbox' | 'regionbox' | 'legendbox' | 'minimapbox' | 'islandbox';
  title: string;
  setting: FoldSetting;
  action?: ReactNode;
  children: ReactNode;
}

/* Kleine Großbuchstaben-Label mit Dreieck, das beim Aufklappen kippt. Der
   erste Fold der Seitenleiste braucht keinen Top-Margin: das p-3 des <aside>
   ist schon der Abstand. */
const FOLD_SUMMARY =
  "mt-3 mb-1.5 flex cursor-pointer list-none items-center gap-1.5 text-[12px] tracking-[0.08em] text-muted uppercase [&::-webkit-details-marker]:hidden before:size-0 before:border-4 before:border-transparent before:border-l-current before:transition-transform before:duration-[120ms] before:ease-[ease] before:content-[''] [details[open]>&]:before:rotate-90 [#side>div>details:first-of-type>&]:mt-0";

/** Die Legacy-Folds bleiben nativ semantic und speichern ihren Zustand. */
export function SidebarFold({
  id,
  title,
  setting,
  action,
  children,
}: SidebarFoldProps) {
  const settings = useAtomValue(viewSettingsAtom);
  const setSettings = useSetAtom(viewSettingsAtom);
  const open = settings[setting];

  const fold = (
    <details
      id={id}
      open={open}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next === open) return;
        setSettings((current) => ({ ...current, [setting]: next }));
      }}
    >
      <summary
        title={`${title} ein- und ausklappen`}
        className={`${FOLD_SUMMARY} ${action ? 'pr-8' : ''}`}
      >
        {title}
      </summary>
      {children}
    </details>
  );

  if (!action) return fold;

  return (
    <div className="relative">
      {fold}
      <div className="absolute right-0 -top-1">{action}</div>
    </div>
  );
}

function DetailRow({
  label,
  value,
  title,
}: {
  label: string;
  value: string;
  title?: string;
}) {
  return (
    <Fragment>
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 break-words" title={title}>
        {value}
      </dd>
    </Fragment>
  );
}

/** Bericht und Ebenenauswahl als erster, persistenter Sidebar-Fold. */
export function ReportPanel() {
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const viewport = useAtomValue(viewportAtom);
  const storageNote = useAtomValue(storageNoteAtom);
  const setPlane = useSetAtom(planeAtom);
  const setSelected = useSetAtom(selectedRegionAtom);

  return (
    <SidebarFold id="reportbox" title="Bericht" setting="reportOpen">
      {report ? (
        <div className="text-sm">
          <dl
            id="report-detail"
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm"
          >
            <DetailRow label="Name" value={report.name} title={report.name} />
            <DetailRow
              label="Regionen"
              value={String(report.summary.regions.length)}
            />
            <DetailRow
              label="Ebenen"
              value={String(report.summary.planes.length)}
            />
            {report.summary.game && (
              <DetailRow label="Spiel" value={report.summary.game} />
            )}
            {report.summary.turn !== undefined && (
              <DetailRow label="Runde" value={String(report.summary.turn)} />
            )}
            <DetailRow
              label="Zoom"
              value={viewport ? `${Math.round(viewport.scale * 100)} %` : '—'}
            />
          </dl>
          {storageNote && (
            <p className="mt-2 text-xs text-red-400">{storageNote}</p>
          )}
          <div className="mt-2 flex flex-col gap-1">
            <BaseSelect.Root
              items={report.summary.planes.map((number) => ({
                label: `Ebene ${number}`,
                value: number,
              }))}
              value={plane}
              onValueChange={(next) => {
                if (next === null) return;
                setPlane(next);
                setSelected(null);
              }}
              modal={false}
            >
              <BaseSelect.Label className="cursor-default text-sm text-muted">
                Ebene
              </BaseSelect.Label>
              <BaseSelect.Trigger
                id="plane-select"
                className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-line bg-control px-2 text-left text-text outline-none hover:bg-line focus-visible:outline focus-visible:outline-accent focus-visible:outline-offset-2"
              >
                <BaseSelect.Value />
                <BaseSelect.Icon className="text-muted">
                  <ChevronsUpDown size={14} aria-hidden="true" />
                </BaseSelect.Icon>
              </BaseSelect.Trigger>
              <BaseSelect.Portal>
                <BaseSelect.Positioner
                  className="z-50 outline-none"
                  align="start"
                  sideOffset={4}
                  alignItemWithTrigger={false}
                >
                  <BaseSelect.Popup className="min-w-[var(--anchor-width)] rounded-md border border-line bg-panel p-1 text-text shadow-xl outline-none">
                    <BaseSelect.List className="max-h-[var(--available-height)] overflow-y-auto">
                      {report.summary.planes.map((number) => (
                        <BaseSelect.Item
                          key={number}
                          value={number}
                          className="grid cursor-pointer grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded px-2 py-1.5 text-sm outline-none select-none data-[highlighted]:bg-control"
                        >
                          <BaseSelect.ItemIndicator className="col-start-1 text-accent">
                            <Check size={12} aria-hidden="true" />
                          </BaseSelect.ItemIndicator>
                          <BaseSelect.ItemText className="col-start-2">
                            Ebene {number}
                          </BaseSelect.ItemText>
                        </BaseSelect.Item>
                      ))}
                    </BaseSelect.List>
                  </BaseSelect.Popup>
                </BaseSelect.Positioner>
              </BaseSelect.Portal>
            </BaseSelect.Root>
          </div>
        </div>
      ) : (
        <p className="text-sm text-muted">Keine Karte geladen.</p>
      )}
    </SidebarFold>
  );
}

function shipText(ship: Ship): string {
  const parts = [`${ship.typ}${ship.anzahl > 1 ? ` ×${ship.anzahl}` : ''}`];
  if (ship.name) parts.push(`Name: ${ship.name}`);
  if (ship.kueste !== undefined) parts.push(`Küste: ${ship.kueste}`);
  if (ship.schaden !== undefined) parts.push(`Schaden: ${ship.schaden} %`);
  if (ship.groesse !== undefined) parts.push(`Bauholz: ${ship.groesse}`);
  if (ship.capacity !== undefined) parts.push(`Kapazität: ${ship.capacity}`);
  if (ship.cargo !== undefined) parts.push(`Fracht: ${ship.cargo}`);
  if (ship.speed !== undefined) parts.push(`Tempo: ${ship.speed}`);
  if (ship.kapitaen) parts.push(`Kapitän: ${ship.kapitaen}`);
  if (ship.partei) parts.push(`Partei: ${ship.partei}`);
  return parts.join(' · ');
}

interface RegionDetailsProps {
  viewRef: RefObject<MapView | null>;
}

/** Alle im Bericht modellierten Regionenangaben. */
export function RegionDetails({ viewRef }: RegionDetailsProps) {
  const selected = useAtomValue(selectedRegionAtom);
  const hovered = useAtomValue(hoveredRegionAtom);
  const view = viewRef.current;
  const islandName =
    selected && view && selected.plane === view.currentPlane
      ? (view.islandNameAt(selected) ?? selected.island)
      : selected?.island;

  const rows: [string, string][] = selected
    ? [
        ['Name', selected.name ?? '—'],
        [
          'Koordinaten',
          `(${selected.x}, ${selected.y}) · Ebene ${selected.plane}`,
        ],
        ['Terrain', selected.terrainRaw ?? TERRAIN_LABELS[selected.terrain]],
        ['ID', selected.id ?? '—'],
      ]
    : [];

  if (selected && islandName) rows.push(['Insel', islandName]);
  if (selected?.island && islandName !== selected.island)
    rows.push(['Insel (CR)', selected.island]);
  if (selected?.harbor) rows.push(['Hafen', `Größe ${selected.harbor.size}`]);
  if (selected?.lighthouses && selected.lighthouses.length > 0)
    rows.push([
      'Leuchttürme',
      selected.lighthouses
        .map((lighthouse) => `Größe ${lighthouse.size}`)
        .join(', '),
    ]);
  if (selected?.ships && selected.ships.length > 0)
    rows.push(['Schiffe', selected.ships.map(shipText).join('; ')]);
  const monsters = selected && monsterText(selected);
  if (monsters) rows.push(['Monster', monsters]);
  if (selected?.shipTravel) rows.push(['Durchschiffung', 'ja']);

  return (
    <SidebarFold id="regionbox" title="Region" setting="regionOpen">
      <dl
        id="detail"
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-sm"
      >
        {selected ? (
          rows.map(([label, value]) => (
            <DetailRow key={label} label={label} value={value} />
          ))
        ) : (
          <Fragment>
            <dt className="text-muted">—</dt>
            <dd className="break-words">Hex anklicken</dd>
          </Fragment>
        )}
      </dl>
      {hovered && (
        <p className="mt-2 text-xs text-muted">
          Hover: {hovered.x}, {hovered.y}
        </p>
      )}
    </SidebarFold>
  );
}

/** Overview canvas with the same imperative Minimap as the legacy sidebar. */
export function MinimapPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const minimapRef = useRef<Minimap | null>(null);
  const popoutMinimapRef = useRef<Minimap | null>(null);
  const popoutWindowRef = useRef<Window | null>(null);
  const popoutBusyRef = useRef(false);
  const [popoutOpen, setPopoutOpen] = useState(false);
  const [popoutBusy, setPopoutBusy] = useState(false);
  const view = useAtomValue(mapViewAtom);
  const report = useAtomValue(reportAtom);
  const plane = useAtomValue(planeAtom);
  const viewport = useAtomValue(viewportAtom);
  const settings = useAtomValue(viewSettingsAtom);
  const setStatus = useSetAtom(statusAtom);
  const canDetach =
    typeof window.documentPictureInPicture?.requestWindow === 'function';

  const closePopout = useCallback(() => {
    const win = popoutWindowRef.current;
    popoutWindowRef.current = null;
    if (win && !win.closed) win.close();
    popoutMinimapRef.current?.dispose();
    popoutMinimapRef.current = null;
    popoutBusyRef.current = false;
    setPopoutBusy(false);
    setPopoutOpen(false);
  }, []);

  const openPopout = useCallback(async () => {
    const pip = window.documentPictureInPicture;
    if (!pip || !view || popoutWindowRef.current || popoutBusyRef.current)
      return;
    popoutBusyRef.current = true;
    setPopoutBusy(true);
    let win: Window;
    try {
      win = await pip.requestWindow({ width: 360, height: 320 });
    } catch (error) {
      popoutBusyRef.current = false;
      setPopoutBusy(false);
      setStatus(
        `Popout fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }

    let nextMinimap: Minimap | null = null;
    try {
      // A fresh canvas is required: adopting the live sidebar canvas can close
      // the Document PiP window in current Chromium versions.
      for (const node of document.querySelectorAll(
        'style, link[rel="stylesheet"]',
      ))
        win.document.head.appendChild(node.cloneNode(true));
      win.document.title = 'portolan · Übersicht';
      win.document.body.style.cssText =
        'margin: 0; overflow: hidden; background: #000;';
      const pipCanvas = win.document.createElement('canvas');
      pipCanvas.id = 'minimappip';
      pipCanvas.setAttribute(
        'aria-label',
        'Übersichtskarte im schwebenden Fenster',
      );
      pipCanvas.style.cssText =
        'display: block; cursor: pointer; touch-action: none;';
      const fitPipCanvas = () => {
        // PiP does not resolve percentage heights consistently; use its px size.
        pipCanvas.style.width = `${win.innerWidth}px`;
        pipCanvas.style.height = `${win.innerHeight}px`;
      };
      fitPipCanvas();
      win.document.body.appendChild(pipCanvas);
      nextMinimap = new Minimap(pipCanvas, view, { fill: true });
      popoutWindowRef.current = win;
      popoutMinimapRef.current = nextMinimap;
      win.addEventListener('resize', () => {
        fitPipCanvas();
        nextMinimap?.refresh();
      });
      win.addEventListener('pagehide', closePopout);
      setPopoutOpen(true);
      nextMinimap.refresh();
    } catch (error) {
      nextMinimap?.dispose();
      popoutMinimapRef.current = null;
      popoutWindowRef.current = null;
      if (!win.closed) win.close();
      setStatus(
        `Popout fehlgeschlagen: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      popoutBusyRef.current = false;
      setPopoutBusy(false);
    }
  }, [closePopout, setStatus, view]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view) return;
    const minimap = new Minimap(canvas, view);
    minimapRef.current = minimap;
    minimap.refresh();
    return () => {
      minimap.dispose();
      minimapRef.current = null;
      closePopout();
    };
  }, [view, closePopout]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Die Atome sind die Refresh-Trigger für das imperative Canvas.
  useEffect(() => {
    minimapRef.current?.refresh();
    popoutMinimapRef.current?.refresh();
  }, [report, plane, viewport, settings, popoutOpen, view]);

  return (
    <SidebarFold
      id="minimapbox"
      title="Übersicht"
      setting="minimapOpen"
      action={
        <button
          id="minimappop"
          type="button"
          className="inline-flex cursor-pointer items-center rounded border border-line bg-control p-1 text-muted hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
          title="Als schwebendes Fenster öffnen (Document Picture-in-Picture)"
          aria-label="Minimap ausklappern"
          hidden={!canDetach || popoutOpen}
          disabled={!view || popoutBusy}
          onClick={() => void openPopout()}
        >
          <PictureInPicture2 size={13} aria-hidden="true" />
        </button>
      }
    >
      <canvas
        ref={canvasRef}
        id="minimap"
        aria-label="Übersichtskarte"
        title="Klick oder Drag zentriert die Hauptkarte"
        className="mt-1.5 block w-full cursor-pointer rounded border border-line"
        style={{ touchAction: 'none' }}
        hidden={popoutOpen}
      />
      <div
        id="minimappipped"
        className="mt-1.5 text-[11px] text-muted"
        hidden={!popoutOpen}
      >
        Die Minimap ist im schwebenden Fenster geöffnet — das Fenster schließen
        holt sie zurück.
      </div>
    </SidebarFold>
  );
}

interface TerrainSwatchProps {
  terrain: Terrain;
  style: MapStyle;
  sprites: TerrainSprites | null;
}

/** Hexagonal swatch with the same tile and flat colour as the map. */
function TerrainSwatch({ terrain, style, sprites }: TerrainSwatchProps) {
  const tile = style === 'classic' ? sprites?.urlFor(terrain) : undefined;
  return (
    <span className="ic swatch size-4 shrink-0" aria-hidden="true">
      <span className="rim" />
      <span
        className="fill"
        data-terrain={terrain}
        style={{
          backgroundColor: flatColor(style, terrain),
          backgroundImage: tile ? `url("${tile}")` : 'none',
          backgroundSize: 'contain',
          backgroundRepeat: 'no-repeat',
        }}
      />
    </span>
  );
}

interface TerrainLegendProps {
  viewRef: RefObject<MapView | null>;
}

/** Terrain counts follow the legacy working context: selection, island, report. */
export function TerrainLegend({ viewRef }: TerrainLegendProps) {
  const report = useAtomValue(reportAtom);
  const selected = useAtomValue(selectedRegionAtom);
  const settings = useAtomValue(viewSettingsAtom);
  const sprites = useAtomValue(terrainSpritesAtom);
  const marked = useAtomValue(markedRegionsAtom);
  // Renames must refresh the island name in the fold title as well.
  useAtomValue(islandRenamesAtom);

  const view = viewRef.current;
  const land =
    marked.length === 0 &&
    selected &&
    view &&
    selected.plane === view.currentPlane
      ? view.islandAt(selected)
      : undefined;
  const cells: Region[] =
    marked.length > 0
      ? marked
      : land
        ? land.cells
        : (report?.summary.regions ?? []);

  const counts = new Map<Terrain, number>();
  for (const region of cells)
    counts.set(region.terrain, (counts.get(region.terrain) ?? 0) + 1);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const rawTerrains = [
    ...new Set(
      cells
        .map((region) => region.terrainRaw)
        .filter((value): value is string => Boolean(value)),
    ),
  ].slice(0, 4);

  const title =
    marked.length > 0
      ? `Terrain · Auswahl (${marked.length} Hex)`
      : land
        ? `Terrain · ${land.name ?? `unbenannte Insel (${land.cells.length} Hex)`}`
        : 'Terrain';

  return (
    <SidebarFold id="legendbox" title={title} setting="terrainOpen">
      {!report && <p className="text-sm text-muted">Keine Karte geladen.</p>}
      <ul id="legend" className="grid gap-1">
        {rows.map(([terrain, count]) => (
          <li
            key={terrain}
            data-terrain={terrain}
            className="grid grid-cols-[16px_minmax(0,1fr)_max-content] items-center gap-x-1.5"
          >
            <TerrainSwatch
              terrain={terrain}
              style={settings.style}
              sprites={sprites}
            />
            <span className="min-w-0 break-words">
              {TERRAIN_LABELS[terrain]}
              {terrain === 'unknown' && rawTerrains.length > 0
                ? ` (${rawTerrains.join(', ')})`
                : ''}
            </span>
            <span className="text-right tabular-nums text-muted">{count}</span>
          </li>
        ))}
      </ul>
    </SidebarFold>
  );
}
