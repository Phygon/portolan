import { atom } from 'jotai';
import { selectAtom } from 'jotai/utils';

import type { CrSummary } from './cr/parse.ts';
import type { Region } from './model.ts';
import type { IslandRenames } from './render/islands.ts';
import type { MapView, OverlayTool } from './render/map-view.ts';
import type { UserPin } from './render/pins.ts';
import type { TerrainSprites } from './render/sprites.ts';
import { emptyTerritories, type TerritoryState } from './render/territory.ts';
import type { UserZone, ZoneColorId } from './render/zones.ts';
import { DEFAULT_VIEW, readView, type ViewSettings } from './settings.ts';
import type { RouteWay, ShipChoice, ShipState } from './ui/calculator.ts';

export const INITIAL_STATUS =
  'CR-Bericht hier ablegen oder über „Datei“ öffnen.';

export interface LoadedReport {
  name: string;
  /** Originalbytes bleiben für späteres CR-/PNG-Export und Persistenz erhalten. */
  bytes: ArrayBuffer;
  summary: CrSummary;
}

export interface ViewportState {
  plane: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Der aktuell geöffnete Bericht; die Bytes bleiben bewusst im Browser. */
export const reportAtom = atom<LoadedReport | null>(null);
/** Das imperativ erzeugte MapView für Canvas-Panels wie die Minimap. */
export const mapViewAtom = atom<MapView | null>(null);
export const overlayToolAtom = atom<OverlayTool>('none');
/** the route tool's way of travelling, and whether its undo has anything */
export const routeWayAtom = atom<RouteWay>({ base: 'auto', coast: false });
export const routeUndoAtom = atom({ undo: false, clear: false });
export const shipChoiceAtom = atom<ShipChoice>({ coast: null, boat: null });
export const shipStateAtom = atom<ShipState | null>(null);
export const userZonesAtom = atom<UserZone[]>([]);
export const userPinsAtom = atom<UserPin[]>([]);
export const territoriesAtom = atom<TerritoryState>(emptyTerritories());
/** the group a click on the map assigns to */
export const territoryGroupAtom = atom<string | null>(null);
export const selectedZoneAtom = atom<UserZone | null>(null);
export const selectedPinAtom = atom<UserPin | null>(null);
export const zoneColorAtom = atom<ZoneColorId>('red');
export const pinColorAtom = atom<ZoneColorId>('red');
export const selectedRegionAtom = atom<Region | null>(null);
export const markedRegionsAtom = atom<Region[]>([]);
/** ob der Rechner gerade einen Weg auf der Karte zeigt */
export const hasRouteAtom = atom(false);
export const terrainSpritesAtom = atom<TerrainSprites | null>(null);
export const islandRenamesAtom = atom<IslandRenames>(new Map());
export const planeAtom = atom(0);
export const viewportAtom = atom<ViewportState | null>(null);
export const loadingAtom = atom(false);
export const exportingAtom = atom(false);
export const exportProgressAtom = atom<number | null>(null);
export const pngDialogOpenAtom = atom(false);
export const notesDialogAtom = atom<'export' | 'import' | null>(null);
export const restoredViewportAtom = atom<ViewportState | null>(null);
export const storageNoteAtom = atom('');
export const statusAtom = atom(INITIAL_STATUS);

function initialViewSettings(): ViewSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_VIEW };
  try {
    // unter Tailwinds `md` liegt die Sidebar als Overlay über der Karte
    const wide = !window.matchMedia?.('(max-width: 767px)').matches;
    return readView(window.localStorage, wide);
  } catch {
    return { ...DEFAULT_VIEW };
  }
}

/** Sicht- und Sidebar-Einstellungen; die vorhandene localStorage-Form bleibt nutzbar. */
export const viewSettingsAtom = atom<ViewSettings>(initialViewSettings());

/** Die Settings ohne die Auf/Zu-Zustände der Seitenleiste: wer Karten
    zeichnet, soll beim Falten nicht neu rechnen. */
export const mapSettingsAtom = selectAtom(
  viewSettingsAtom,
  ({ regionOpen, terrainOpen, minimapOpen, ...rest }) => rest,
  (a, b) =>
    (Object.keys(a) as (keyof typeof a)[]).every((key) => a[key] === b[key]),
);
