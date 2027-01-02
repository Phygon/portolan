import { type Region, TERRAIN_COLORS, type Terrain } from '../model.ts';
import type { HexPos, RouteMode } from '../route/astar.ts';
import type { Route } from '../route/route.ts';
import { bannerSize, drawBanner, placeBanner } from './banner.ts';
import {
  CHART_PAD,
  drawBeach,
  drawChartCell,
  drawChartMotion,
  drawChartPaper,
  drawFireWalls,
} from './chart.ts';
import { drawSign } from './chart-signs.ts';
import { drawRuler, SCREEN_MARGIN } from './frame.ts';
import {
  type Bounds,
  boundsOf,
  CELL_W,
  cellCenter,
  cellToPixel,
  HEX_H,
  HEX_VERTICES,
  HEX_W,
  NEIGHBOUR_EDGES,
  pixelToCell,
  ROW_STEP_Y,
} from './hex.ts';
import {
  drawFilledIcon,
  drawIcon,
  monsterIcons,
  shippingIcons,
} from './icons.ts';
import {
  cellId,
  type IslandLabel,
  type IslandMap,
  type IslandRenames,
  type Landmass,
  landmassEdges,
  resolveIslands,
} from './islands.ts';
import {
  flatColor,
  type MapStyle,
  type OceanShade,
  type StyleTheme,
  styleTheme,
  UI_FONT,
} from './map-style.ts';
import { monsterKind } from './monsters.ts';
import { clampPinLabel, type UserPin } from './pins.ts';
import {
  drawRegionLabels,
  LABEL_SCALE,
  labelSize,
  MAX_LABELS,
  type RegionLabel,
} from './region-labels.ts';
import {
  drawRoute as drawCalculatorRoute,
  drawPin as drawRoutePin,
  strokePath as strokeRoutePath,
} from './route-draw.ts';
import { paintCell, selectionCells, selectionKey } from './selection.ts';
import {
  isCompleteHarbor,
  isLandingSpot,
  lighthouseZone,
  representativeShip,
  shipIcon,
  shoreEdges,
  touchesOcean,
} from './shipping.ts';
import {
  type FlipbookOverlay,
  pickBucket,
  type TerrainSprites,
} from './sprites.ts';
import {
  addGroup,
  emptyTerritories,
  groupColors,
  IMPASSABLE,
  lassoTerritory,
  paintHex,
  regionsInside,
  type TerritoryState,
  territoryCells,
  toggleIsland,
} from './territory.ts';
import {
  drawLegend,
  drawTerritories,
  type TerritoryLayer,
  territoryArea,
} from './territory-draw.ts';
import {
  clampZoneLabel,
  clampZoneRadius,
  diskCells,
  hexDistance,
  newId,
  shapeCells,
  type UserZone,
  type ZoneColorId,
  type ZoneOutlineEdge,
  zoneCenter,
  zoneColor,
  zoneOutline,
  zoneRgba,
} from './zones.ts';
import { wheelScale } from './zoom.ts';

/** The overlay tool the map is in: none, the zone tool (§11), the pin tool (§12), or the selection tool (§14). */
export type OverlayTool =
  | 'none'
  | 'zone'
  | 'pin'
  | 'select'
  | 'area'
  | 'island'
  | 'route';

/** Selection wash and outline (DESIGN.md §14): the app accent, like the
 *  active tool buttons wear it. */
const SELECTION_HEX = '#22d3ee';
const SELECTION_WASH_ALPHA = 0.3;
const SELECTION_OUTLINE_ALPHA = 0.9;
/**
 * User-zone wash and outline (DESIGN.md §11, decision 2026-12-10): the same
 * recipe as the lighthouse zone in the palette colour, a touch stronger —
 * 0.35 wash, 0.6 outline. Overlapping user zones stay visible overlaps;
 * only lighthouse zones merge into one wash.
 */
const USER_ZONE_WASH_ALPHA = 0.35;
const USER_ZONE_OUTLINE_ALPHA = 0.6;

// A whole Eressea map is roughly 525 x 650 cells (~54,000 x 31,000 world px),
// so fitting it into a laptop window needs a scale around 0.02.
const MIN_SCALE = 0.01;
// Shipping icons only appear once a hex is wide enough on screen to hold one.
// Icons are 24/26 px (screen-constant), so the hex must be ≥ 44 px wide or an
// icon would fill almost the whole hex (csmapfx hides its symbols below 30).
const SHIPPING_MIN_HEX_PX = 44;
// Icon sizes and slot offsets in screen px (DESIGN.md §10): harbor top-left,
// lighthouse top-right, ships bottom-centre with the ×N badge to their right.
// Icon sizes are screen px (constant at any zoom); the slots are world px
// anchored to the hex (bottom vertex +32, top vertex −32), so an icon stays
// glued to its edge of the hex while zooming instead of drifting over the
// centred label — DESIGN.md §10: ships at the bottom edge, buildings up top.
const BUILDING_ICON_PX = 24;
const SHIP_ICON_PX = 26;
const SLOT_BUILDING_X = 13;
const SLOT_BUILDING_Y = -19;
const SLOT_SHIP_Y = 20;
const MONSTER_ICON_PX = 24;
/** half the distance between monster and ship sign in one hex, screen px */
const SHARED_SLOT_PX = 13;
const MONSTER_LOOK = {
  dragon: { color: '#ff7a45', ink: '#b23a24' },
  seaserpent: { color: '#6ee7a8', ink: '#1f5c46' },
  undead: { color: '#c9b6ff', ink: '#3a2410' },
} as const;
/** Sway of the ship and monster signs: screen px up/down, tilt in radians. */
const SWAY = {
  ship: { lift: 1.2, tilt: 0.09, ms: 3_600 },
  seaserpent: { lift: 3, tilt: 0.05, ms: 5_200 },
  dragon: { lift: 2.5, tilt: 0, ms: 4_400 },
} as const;
const MAX_SCALE = 8;
// Below this a hex is a dozen device pixels wide: terrain tiles would be an
// unreadable smear and a landmass outline costs a 37k-edge stroke nobody sees.
const DETAIL_MIN_PX = 12;
/** Below this on-screen hex size the tiles are baked into chunks instead of drawn per hex. */
const CHUNK_MAX_PX = 64;
const CHUNK_CACHE_LIMIT = 24;
const CHUNK_MAX_AREA = 600_000;
// The animated Mahlstrom flipbook: one 120° loop per this long (the same
// surface speed as the old rigid rotation), frames stepped from the clock and
// the whole view redrawn at ~30 fps while a whirl is on screen.
const WHIRL_LOOP_MS = 4_000;
const VOLCANO_LOOP_MS = 6_000;
const WHIRL_MIN_FRAME_MS = 33;
// Overview paint: one coarse bake of the whole plane, blitted instead of
// re-painting 148k hexes. 2048 px on the long side is ~17 MB and about 4 px per
// hex on a whole Eressea map, which is what a fitted map needs.
const BASE_MAX_PX = 2048; // longest side of the overview bake
const BASE_MAX_AREA = 4_000_000; // and its total pixels (about 16 MB)
const BASE_UPSCALE = 2.5; // how much the overview bake may be scaled up before hexes are re-baked per chunk

// No closePath(): `fill` closes each subpath itself, and Chromium's closePath
// costs time linear in the Path2D's length — minutes for a selection of 150k
// hexes. A caller that strokes the outline closes it.
function hexOutline(path: Path2D, px: number, py: number): Path2D {
  const [first, ...rest] = HEX_VERTICES;
  path.moveTo(px + first![0], py + first![1]);
  for (const [dx, dy] of rest) path.lineTo(px + dx, py + dy);
  return path;
}

/** Regions grouped into hex rows, screen top first, each row ordered by x. */
/** Terrain that shows its coordinates on screen only when pointed at. */
const hidesCoords = (region: Region): boolean =>
  region.terrain === 'ocean' || region.terrain === 'firewall';

export function buildRows(
  regions: Region[],
): { y: number; baseX: number; py: number; cells: Region[] }[] {
  const rows = new Map<number, Region[]>();
  for (const region of regions) {
    const row = rows.get(region.y);
    if (row) row.push(region);
    else rows.set(region.y, [region]);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([y, cells]) => {
      cells.sort((a, b) => a.x - b.x);
      const { px, py } = cellToPixel(0, y);
      return { y, baseX: px, py, cells };
    });
}

const MAX_ISLAND_LABELS = 400;
/** Pin captions stop drawing past this many on screen; the pins stay. */
const MAX_PIN_LABELS = 60;
const HIGHLIGHT_CACHE = 64;

/** Screen-px grab radius of a selected disk zone's resize handle. */
const ZONE_RESIZE_HIT_PX = 12;

/**
 * Hex rows and columns baked into one chunk canvas. Chunks stay around 512x256
 * device pixels: small enough to bake cheaply, big enough that a screen is a
 * couple of dozen blits.
 */
export function visibleRowBounds(
  viewMinY: number,
  viewMaxY: number,
  pad = 0,
): { top: number; bottom: number } {
  return {
    top: Math.floor((CELL_W + pad - viewMinY) / ROW_STEP_Y),
    bottom: Math.ceil((-pad - viewMaxY) / ROW_STEP_Y),
  };
}

export function chunkShape(tilePx: number): { rows: number; cols: number } {
  const k = tilePx / CELL_W; // world px -> device px
  // A chunk is a block of hexes, not a fixed number of canvas pixels: at whole-map
  // scale a screenful must be a handful of chunks, or the cache thrashes and every
  // frame re-bakes the map. Shrink the block only to stay inside the memory budget.
  // Shrink the block until the canvas it bakes to fits the memory budget, using
  // the same extent bakeChunk measures, so a block is never rejected there and
  // falls back to drawing every hex on its own.
  const extent = (rows: number, cols: number): number =>
    (CELL_W * cols + (CELL_W / 2) * rows + CELL_W) *
    k *
    (ROW_STEP_Y * rows + CELL_W) *
    k;
  let rows = 48;
  let cols = 96;
  while (rows > 4 && cols > 4 && extent(rows, cols) > CHUNK_MAX_AREA) {
    rows = Math.max(4, Math.floor(rows * 0.9));
    cols = Math.max(4, Math.floor(cols * 0.9));
  }
  return { rows, cols };
}

/** Whole-plane overview bake, in world px of its own coarse scale k. */
export interface Base {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  k: number;
  minWx: number;
  minWy: number;
  maxWx: number;
  maxWy: number;
}

interface Chunk {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  minPx: number;
  minPy: number;
  maxPx: number;
  maxPy: number;
}

export function createCanvas(
  width: number,
  height: number,
): OffscreenCanvas | HTMLCanvasElement | undefined {
  if (typeof OffscreenCanvas !== 'undefined')
    return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export type HoverListener = (
  region: Region | null,
  // null = the pointer left the canvas (no real cell); pointerleave sends null
  cell: { x: number; y: number } | null,
) => void;
export type SelectListener = (region: Region | null) => void;
/** where the map is looking: which plane, how far in, and what part of it is on screen */
export type Viewport = {
  plane: number;
  scale: number;
  offsetX: number;
  offsetY: number;
};

/** Canvas renderer for the terrain-only hex map, with pan/zoom and hit testing. */
export class MapView {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private regions: Region[] = [];
  private byCell = new Map<string, Region>();
  private plane = 0;
  private bounds: Bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  private dragging = false;
  private dragged = false;
  private contextMenuPending = false;
  private contextMenuReleaseHandled = false;
  private lastX = 0;
  private lastY = 0;

  onHover: HoverListener | null = null;
  onSelect: SelectListener | null = null;

  /**
   * Fired after a user zone was added, moved, recoloured or deleted, with the
   * full list — ZonePinPanel.tsx answers by persisting it (DESIGN.md §11).
   */
  onZonesChange: ((zones: UserZone[]) => void) | null = null;

  /**
   * Fired when the zone selection changes, with the selected zone or null —
   * ZonePinPanel.tsx answers by putting the caption field up for editing, the pin
   * way (DESIGN.md §11, decision 2026-12-14).
   */
  onZoneSelect: ((zone: UserZone | null) => void) | null = null;

  /**
   * Fired after a user pin was added, moved, relabelled or deleted, with the
   * full list — ZonePinPanel.tsx answers by persisting it (DESIGN.md §12).
   */
  onPinsChange: ((pins: UserPin[]) => void) | null = null;

  /**
   * Fired when the pin selection changes, with the selected pin or null —
   * ZonePinPanel.tsx answers by putting the caption field up for editing.
   */
  onPinSelect: ((pin: UserPin | null) => void) | null = null;

  /**
   * Shift+click commits a route from the selection to the clicked region
   * **without moving the selection** — the calculator UI answers with the route.
   */
  onShiftCommit: ((to: Region) => boolean) | null = null;
  /** a plain click while the route tool is on: the next target of the line */
  onRouteClick: ((region: Region) => void) | null = null;
  /** off hides the calculator route, its preview and the failure marker */
  showRoute = true;
  private routeStart: HexPos | null = null;

  /** the mark on the hex the route starts from */
  setRouteStart(cell: HexPos | null): void {
    if (cell?.x === this.routeStart?.x && cell?.y === this.routeStart?.y)
      return;
    this.routeStart = cell ? { x: cell.x, y: cell.y } : null;
    this.draw();
  }

  private drawRouteStart(): void {
    if (!this.routeStart) return;
    const { ctx, scale } = this;
    const { px, py } = cellCenter(this.routeStart.x, this.routeStart.y);
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, 6 / scale, 0, 2 * Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = '#8c2f1f';
    ctx.stroke();
    ctx.restore();
  }
  /**
   * Right-click on a region: the app opens its copy menu at the cursor
   * (csmapfx's popup, `map.cpp`). Fires only when a region was picked — an
   * empty hex leaves the browser's own context menu alone, as csmapfx does.
   */
  /** a right click that did not pan, while a tool is active: leave the tool */
  onToolExit: (() => void) | null = null;
  onContextPick:
    | ((region: Region, clientX: number, clientY: number) => void)
    | null = null;
  /** fired when the user pans, zooms or fits, so the app can remember the view */
  onView: ((viewport: Viewport) => void) | null = null;

  /** Fired when the region selection changes, with its hex count — SelectionPanel.tsx
   *  answers by refreshing the panel count, the legend and the PNG scope
   *  (DESIGN.md §14). */
  onSelectionChange: ((count: number) => void) | null = null;
  /** island tool: the land hexes one press-and-drag crossed (§19) */
  onIslandStroke: ((regions: Region[], shift: boolean) => void) | null = null;
  private islandStroke: Map<string, Region> | null = null;

  /** csmapfx shows island names at any zoom (Shift-F5 there); this is its switch. */
  showIslands = true;

  /** Off turns the hover/click island marking off; names and the status line stay. */
  showHighlight = true;

  /** csmapfx region graphics per terrain; null keeps the flat terrain colours. */
  sprites: TerrainSprites | null = null;

  private style: MapStyle = 'classic';
  private theme: StyleTheme = styleTheme('classic');

  /** The look of the map (DESIGN.md §15). Baked paint depends on it. */
  get mapStyle(): MapStyle {
    return this.style;
  }

  set mapStyle(style: MapStyle) {
    this.style = style;
    this.theme = styleTheme(style);
    this.chunks.clear();
    this.base = null;
  }

  private whirlsOn = true;

  /** Off shows the static tiles instead of the animations; baked paint depends on it. */
  get showWhirls(): boolean {
    return this.whirlsOn;
  }

  set showWhirls(on: boolean) {
    if (on === this.whirlsOn) return;
    this.whirlsOn = on;
    this.chunks.clear();
  }

  /** the region name line of the on-screen label layer (above LABEL_SCALE) */
  showRegionNames = true;

  /** the coordinate line of the on-screen label layer (above LABEL_SCALE) */
  showCoords = true;

  /** harbor and lighthouse icons on regions (BURG blocks), DESIGN.md §10 */
  showHarbors = true;
  /** ship icons with the ×N convoy badge (SCHIFF blocks) */
  showShips = true;
  /** dragon, sea serpent and undead signs (EINHEIT blocks), DESIGN.md §17 */
  showMonsters = true;
  /** landing rings on shore hexes with plains/forest or a finished harbor */
  showLanding = true;
  /** coordinate ruler along the edges of the screen (DESIGN.md §15) */
  showRuler = false;
  /** the six hex directions on the chart's compass rose (§15) */
  hexRose = true;
  /** lighthouse protection zone: grey wash + outline on protected hexes */
  showLighthouseRadius = true;
  /** the user-drawn zones on the map, on every plane (DESIGN.md §11); off
   *  hides them and takes them out of the hit-testing, like the eye toggle */
  showUserZones = true;
  /** the user-set pins on the map, on every plane (DESIGN.md §12); off hides
   *  them and takes them out of the hit-testing, like the eye toggle */
  showUserPins = true;

  /** the territories and their legend on the map (DESIGN.md §16) */
  showTerritories = true;
  onTerritoriesChange:
    | ((state: TerritoryState, group: string | null) => void)
    | null = null;
  private territories: TerritoryState = emptyTerritories();
  private territoryGroup: string | null = null;
  /** built on first draw, dropped when the state or the plane changes */
  private territoryCache: TerritoryLayer | null = null;
  /** the running brush on the sea: the group it sets and the last hex */
  private territoryDrag: { group: string; last: string } | null = null;
  /** the outline a Shift drag of the territory tool is drawing, in world px */
  private lasso: {
    points: { px: number; py: number }[];
    group: string;
    remove: boolean;
  } | null = null;

  /** states this view reported itself: they come back late and outdated */
  private readonly ownTerritories = new WeakSet<TerritoryState>();

  setTerritories(state: TerritoryState, group: string | null): void {
    if (state === this.territories && group === this.territoryGroup) return;
    // the echo of an earlier brush step must not undo the later ones
    if (state !== this.territories && this.ownTerritories.has(state)) return;
    this.territories = state;
    this.territoryGroup = group;
    this.territoryCache = null;
    this.draw();
  }

  /**
   * What to paint, `undefined` when hidden or empty. The PNG export asks too,
   * with its own choice of whether they show.
   */
  /** Fit a territory of this plane into the window; false if it has none here. */
  flyToTerritory(group: string): boolean {
    const cells = territoryCells(
      this.territories,
      this.regions,
      this.islands,
      this.plane,
    ).get(group);
    if (!cells) return false;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [x, y] of cells) {
      const { px, py } = cellToPixel(x, y);
      minX = Math.min(minX, px);
      minY = Math.min(minY, py);
      maxX = Math.max(maxX, px + CELL_W);
      maxY = Math.max(maxY, py + CELL_W);
    }
    this.flyToBounds(minX, minY, maxX, maxY);
    return true;
  }

  territoryLayer(show = this.showTerritories): TerritoryLayer | undefined {
    if (!show) return undefined;
    if (!this.territoryCache) {
      const cells = territoryCells(
        this.territories,
        this.regions,
        this.islands,
        this.plane,
      );
      this.territoryCache = {
        mode: this.territories.mode,
        areas: this.territories.groups.flatMap((group) => {
          const own = cells.get(group.id);
          const colors = groupColors(group, this.territories.groups);
          return own ? [territoryArea(group, own, colors)] : [];
        }),
      };
    }
    return this.territoryCache.areas.length ? this.territoryCache : undefined;
  }

  private drawTerritoryLegend(dpr: number): void {
    const layer = this.territoryLayer();
    if (!layer) return;
    this.ctx.save();
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // below the coordinate ruler, if there is one
    const inset = this.showRuler ? 34 : 12;
    drawLegend(this.ctx, layer.areas, inset, inset);
    this.ctx.restore();
  }

  private changeTerritories(state: TerritoryState): void {
    this.territories = state;
    this.territoryCache = null;
    this.ownTerritories.add(state);
    this.draw();
    this.onTerritoriesChange?.(state, this.territoryGroup);
  }

  /**
   * A press with the territory tool: land assigns the whole island, sea starts
   * a brush that adds or, on a hex the group already has, takes away.
   */
  private pressTerritory(x: number, y: number): void {
    if (!this.isMarkable(x, y)) return;
    const { state, group } = this.territoryTarget();
    if (this.islands.landmassOf.has(cellId(x, y))) {
      this.changeTerritories(
        toggleIsland(state, this.islands, this.plane, x, y, group),
      );
      return;
    }
    const own = this.inTerritory(state, group, x, y);
    this.territoryDrag = { group: own ? '' : group, last: `${x},${y}` };
    this.changeTerritories(
      paintHex(state, this.plane, x, y, this.territoryDrag.group),
    );
  }

  private isMarkable(x: number, y: number): boolean {
    const region = this.byCell.get(this.keyOf(x, y));
    return region !== undefined && !IMPASSABLE.has(region.terrain);
  }

  /** The chosen group, a new one if there is none yet. */
  private territoryTarget(): { state: TerritoryState; group: string } {
    let state = this.territories;
    let group = this.territoryGroup;
    if (!state.groups.some((g) => g.id === group)) {
      group = state.groups[0]?.id ?? null;
      if (!group) {
        group = `g${Date.now().toString(36)}`;
        state = addGroup(state, group);
      }
      this.territoryGroup = group;
    }
    this.showTerritories = true;
    return { state, group: group! };
  }

  private inTerritory(
    state: TerritoryState,
    group: string,
    x: number,
    y: number,
  ): boolean {
    const cells = territoryCells(state, this.regions, this.islands, this.plane);
    return cells.get(group)?.some(([cx, cy]) => cx === x && cy === y) ?? false;
  }

  /** Shift press: starting inside the chosen territory takes away. */
  private startLasso(clientX: number, clientY: number): void {
    const { x, y } = this.worldCell(clientX, clientY);
    const group = this.territoryGroup ?? this.territories.groups[0]?.id ?? '';
    this.lasso = {
      points: [this.toWorld(clientX, clientY)],
      group,
      remove: this.inTerritory(this.territories, group, x, y),
    };
  }

  private commitLasso(): void {
    const lasso = this.lasso;
    this.lasso = null;
    if (!lasso) return;
    const inside = regionsInside(this.regions, lasso.points);
    if (inside.length > 0) {
      const { state, group } = this.territoryTarget();
      this.changeTerritories(
        lassoTerritory(
          state,
          this.regions,
          this.islands,
          this.plane,
          inside,
          group,
          lasso.remove,
        ),
      );
    } else this.draw();
  }

  private drawLasso(): void {
    if (!this.lasso) return;
    const { ctx, scale } = this;
    const path = new Path2D();
    for (const p of this.lasso.points) path.lineTo(p.px, p.py);
    path.closePath();
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fill(path, 'evenodd');
    ctx.setLineDash([6 / scale, 4 / scale]);
    ctx.lineWidth = 3 / scale;
    ctx.strokeStyle = '#12161c';
    ctx.stroke(path);
    ctx.lineWidth = 1.5 / scale;
    ctx.strokeStyle = '#f5f7fa';
    ctx.stroke(path);
    ctx.restore();
  }

  private dragTerritory(x: number, y: number): void {
    const drag = this.territoryDrag;
    if (!drag || drag.last === `${x},${y}`) return;
    drag.last = `${x},${y}`;
    if (!this.isMarkable(x, y) || this.islands.landmassOf.has(cellId(x, y)))
      return;
    this.changeTerritories(
      paintHex(this.territories, this.plane, x, y, drag.group),
    );
  }

  private deepOn = true;

  /**
   * Off keeps deep sea (ocean without land neighbours) in the normal ocean
   * colour. Baked paint depends on the choice, so toggling drops the caches.
   */
  get showDeep(): boolean {
    return this.deepOn;
  }

  set showDeep(on: boolean) {
    this.deepOn = on;
    this.chunks.clear();
    this.base = null;
  }

  private coastalOn = false;

  /**
   * On gives coastal waters (ocean with land neighbours) their own cooler,
   * lighter tone. Baked paint depends on the choice, so toggling drops the
   * caches — like `showDeep`.
   */
  get showCoastal(): boolean {
    return this.coastalOn;
  }

  set showCoastal(on: boolean) {
    this.coastalOn = on;
    this.chunks.clear();
    this.base = null;
  }

  /**
   * Which ocean treatment a cell gets: `deep` (darkened), `coast` (teal
   * tone) or `null` (normal). The two are exclusive by construction — deep
   * sea is ocean without land neighbours, coast is ocean with them.
   */
  private oceanShade(region: Region): OceanShade {
    if (region.terrain !== 'ocean') return null;
    const isCoast = this.islands.coastal.has(cellId(region.x, region.y));
    if (this.deepOn && !isCoast) return 'deep';
    if (this.coastalOn && isCoast) return 'coast';
    return null;
  }

  private cellColor(region: Region): string {
    return flatColor(this.style, region.terrain, this.oceanShade(region));
  }

  private drawChartCell(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    region: Region,
    x: number,
    y: number,
    size: number,
    tilePx: number,
  ): void {
    drawChartCell(
      ctx,
      region,
      this.oceanShade(region),
      (cx, cy) => this.islands.landmassOf.has(cellId(cx, cy)),
      (cx, cy) => this.terrainAt(cx, cy),
      x,
      y,
      size,
      tilePx,
      this.showWhirls,
    );
  }

  private whirl: FlipbookOverlay | null = null;
  private volcano: FlipbookOverlay | null = null;

  /**
   * The animated Mahlstrom layer. With it loaded a `Mahlstrom` hex draws the
   * plain ocean tile plus the whirl flipbook; without it the static mahlstrom
   * tile carries the whole effect. Baked chunks depend on that choice, so
   * swapping the overlay drops them.
   */
  set whirlOverlay(overlay: FlipbookOverlay | null) {
    this.whirl = overlay;
    this.chunks.clear();
  }

  /**
   * The animated active-volcano layer. With it loaded a `volcanoActive` hex
   * draws the dormant `volcano` tile plus a glow/smoke flipbook over the lava
   * rifts; without it the static active-volcano tile carries the effect.
   */
  set volcanoOverlay(overlay: FlipbookOverlay | null) {
    this.volcano = overlay;
    this.chunks.clear();
  }

  /** names typed in the sidebar, keyed by `islandKey()`; they outrank the report's tags */
  renames: IslandRenames = new Map();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d context unavailable');
    this.ctx = ctx;

    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
  }

  /** Listener und Animationen abnehmen; das Canvas gehört danach dem
   * Nachfolger (Effekt-Neustart, z. B. durch HMR). */
  dispose(): void {
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.stopAnim();
    this.ensureOverlayAnim(false);
  }

  private onPointerLeave = (): void => {
    this.hoverId = undefined;
    this.hoverSea = null;
    this.draw();
    if (this.onHover) this.onHover(null, null);
  };

  setData(regions: Region[], plane: number): void {
    this.stopAnim();
    this.ensureOverlayAnim(false);
    this.plane = plane;
    this.history = [];
    this.regions = regions.filter((r) => r.plane === plane);
    this.byCell = new Map();
    for (const r of this.regions)
      this.byCell.set(`${r.x},${r.y},${r.plane}`, r);
    this.bounds = boundsOf(this.regions);
    this.rows = buildRows(this.regions);
    this.rowIndex = new Map(this.rows.map((row) => [row.y, row.cells]));
    this.islands = resolveIslands(this.regions, this.renames);
    this.territoryCache = null;
    this.territoryDrag = null;
    this.lasso = null;
    // Baked paint belongs to a plane: drop it when the plane changes.
    this.chunks.clear();
    this.base = null;
    this.highlights.clear();
    this.hoverId = undefined;
    this.route = null; // a route belongs to the plane and selection it was typed on
    this.selectedZoneId = null; // a zone selection belongs to the plane too
    this.selectedPinId = null; // and a pin selection with it
    this.selectedRegion = null; // else the next click there would only lift it
    this.selection.clear(); // a region selection belongs to the plane too (§14)
    this.selectionDrag = null;
    this.fit();
  }

  /**
   * Rows of the current plane, top of the screen first. Terrain tiles are 64 px
   * tall on a 48 px row step, so each tile reaches into the row below it: drawing
   * in this order is what makes the nearer row overpaint the farther one, like in
   * csmapfx.
   */
  private rows: { y: number; baseX: number; py: number; cells: Region[] }[] =
    [];
  private rowIndex = new Map<number, Region[]>();
  private chunks = new Map<string, Chunk>();
  private base: Base | null = null;

  /** landmass this cell belongs to (sea and firewall cells have none) */
  islandAt(region: Region | null): Landmass | undefined {
    return region ? this.islands.islandAt(region.x, region.y) : undefined;
  }

  /** name of the island this cell belongs to, after the `Insel` flood */
  islandNameAt(region: Region | null): string | undefined {
    return this.islandAt(region)?.name;
  }

  /**
   * Swap in typed-in island names without re-indexing the plane. Names can join
   * and split islands (§19), so whatever is cached per landmass goes.
   */
  setIslandNames(renames: IslandRenames): void {
    this.renames = renames;
    this.islands = resolveIslands(this.regions, renames);
    this.highlights.clear();
    this.territoryCache = null;
    this.draw();
  }

  get viewport(): Viewport {
    return {
      plane: this.plane,
      scale: this.scale,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
    };
  }

  /** Der sichtbare Weltrechteck-Ausschnitt der Haupt-Canvas (Viewport-Rahmen der Minimap). */
  viewportWorld(): { x: number; y: number; w: number; h: number } {
    return {
      x: -this.offsetX / this.scale,
      y: -this.offsetY / this.scale,
      w: this.canvas.clientWidth / this.scale,
      h: this.canvas.clientHeight / this.scale,
    };
  }

  /** Zentriert den Weltpunkt in der Haupt-Canvas (Klick/Drag auf der Minimap). */
  /** where the view was before the last jumps; panning and wheel do not count */
  private history: { scale: number; offsetX: number; offsetY: number }[] = [];

  get canGoBack(): boolean {
    return this.history.length > 0;
  }

  /** Keep the current view to come back to; call before a jump. */
  remember(): void {
    const { scale, offsetX, offsetY } = this;
    const last = this.history.at(-1);
    if (
      last &&
      last.scale === scale &&
      last.offsetX === offsetX &&
      last.offsetY === offsetY
    )
      return;
    this.history.push({ scale, offsetX, offsetY });
    if (this.history.length > 20) this.history.shift();
  }

  back(): void {
    const view = this.history.pop();
    if (view) this.animateTo(view.scale, view.offsetX, view.offsetY);
  }

  centerOn(wx: number, wy: number): void {
    this.stopAnim();
    this.offsetX = this.canvas.clientWidth / 2 - wx * this.scale;
    this.offsetY = this.canvas.clientHeight / 2 - wy * this.scale;
    this.draw();
    this.notifyView();
  }

  /** Der Whole-Plane-Overview-Bake (für die Minimap); lazy erzeugt, null ohne Daten. */
  overview(): Base | null {
    return this.ensureBase();
  }

  /** the regions of the plane that is on screen, and the landmasses of that plane */
  get currentPlane(): number {
    return this.plane;
  }

  get currentRegions(): Region[] {
    return this.regions;
  }

  get currentBounds(): Bounds {
    return this.bounds;
  }

  get islandMap(): IslandMap {
    return this.islands;
  }

  /** the landmass of the region the sidebar is showing, `undefined` if nothing is selected */
  get selectedLandmass(): Landmass | undefined {
    return this.islandAt(this.selectedRegion);
  }

  // -------------------------------------------------------------------------
  // Region selection (DESIGN.md §14)
  // -------------------------------------------------------------------------

  /** how many hexes of the current plane are selected */
  get selectionCount(): number {
    return this.selection.size;
  }

  /** the selected hexes as regions, in the plane's own order */
  selectionRegions(): Region[] {
    return this.regions.filter((r) =>
      this.selection.has(selectionKey(r.x, r.y, r.plane)),
    );
  }

  /** Replace the selection (panel operations) and redraw. */
  setSelection(next: ReadonlySet<string>): void {
    this.selection = new Set(next);
    this.draw();
    this.notifySelection();
  }

  /** Empty the selection and redraw. */
  clearSelection(): void {
    if (this.selection.size === 0) return;
    this.selection.clear();
    this.draw();
    this.notifySelection();
  }

  private notifySelection(): void {
    if (this.onSelectionChange) this.onSelectionChange(this.selection.size);
  }

  /** The selection wash and outline, under the shipping icons (§14). */
  private drawSelection(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
    marked: ReadonlySet<string> = this.selection,
  ): void {
    if (marked.size === 0) return;
    const { ctx } = this;
    const s = this.scale;
    const cells = selectionCells(marked, this.plane);
    const inView = (px: number, py: number): boolean =>
      !(
        px + CELL_W < viewMinX ||
        px > viewMaxX ||
        py + CELL_W < viewMinY ||
        py > viewMaxY
      );
    const wash = new Path2D();
    for (const { x, y } of cells) {
      const { px, py } = cellToPixel(x, y);
      if (inView(px, py)) hexOutline(wash, px, py);
    }
    ctx.fillStyle = zoneRgba(SELECTION_HEX, SELECTION_WASH_ALPHA);
    ctx.fill(wash);
    const path = new Path2D();
    for (const { x, y, edge } of zoneOutline(
      cells.map((c) => [c.x, c.y] as [number, number]),
    )) {
      const { px, py } = cellToPixel(x, y);
      if (!inView(px, py)) continue;
      const [a, b] = NEIGHBOUR_EDGES[edge]!;
      const va = HEX_VERTICES[a]!;
      const vb = HEX_VERTICES[b]!;
      path.moveTo(px + va[0], py + va[1]);
      path.lineTo(px + vb[0], py + vb[1]);
    }
    ctx.strokeStyle = zoneRgba(SELECTION_HEX, SELECTION_OUTLINE_ALPHA);
    ctx.lineWidth = 2 / s;
    ctx.stroke(path);
  }

  /**
   * The pixels of exactly what is on screen, at the canvas's own device
   * pixels. The PNG export streams them through `PngEncoder` like every other
   * export, so even the screenshot gets the metadata chunks the browser's own
   * `toBlob` could never write.
   */
  capturePixels(): ImageData | undefined {
    const { width, height } = this.canvas;
    if (width <= 0 || height <= 0) return undefined;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return undefined;
    return ctx.getImageData(0, 0, width, height);
  }

  /** the canvas's own size in device pixels, which is what `captureView` writes out */
  get viewSize(): { width: number; height: number } {
    return { width: this.canvas.width, height: this.canvas.height };
  }

  /**
   * Put the view back where it was: the same zoom, the same part of the plane.
   * Values come from storage, so the scale goes through the same clamp the wheel
   * is under and anything unusable is ignored.
   */
  setView(view: { scale: number; offsetX: number; offsetY: number }): void {
    this.stopAnim();
    if (!Number.isFinite(view.scale) || view.scale <= 0) return;
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale));
    if (Number.isFinite(view.offsetX)) this.offsetX = view.offsetX;
    if (Number.isFinite(view.offsetY)) this.offsetY = view.offsetY;
    this.draw();
  }

  private notifyView(): void {
    if (this.onView) this.onView(this.viewport);
  }

  /**
   * Select a region without a click — the sidebar search jumps to a result
   * this way. Same path as a pointer click: the selection is set, the outline
   * paints, and `onSelect` fires so the sidebar follows.
   */
  selectRegion(region: Region | null): void {
    this.selectedRegion = region;
    this.draw();
    if (this.onSelect) this.onSelect(region);
  }

  private animFrame: number | null = null;

  private stopAnim(): void {
    if (this.animFrame !== null) {
      cancelAnimationFrame(this.animFrame);
      this.animFrame = null;
    }
  }

  /** Ease the viewport to its target over a few frames; anything the user does cancels it. */
  private animateTo(
    scale: number,
    offsetX: number,
    offsetY: number,
    ms = 320,
  ): void {
    this.stopAnim();
    const s0 = this.scale;
    const x0 = this.offsetX;
    const y0 = this.offsetY;
    const start = performance.now();
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / ms);
      const k = t * t * (3 - 2 * t); // smoothstep: slow in, slow out
      this.scale = s0 * (scale / s0) ** k; // zoom interpolates geometrically, not linearly
      this.offsetX = x0 + (offsetX - x0) * k;
      this.offsetY = y0 + (offsetY - y0) * k;
      this.draw();
      this.animFrame = t < 1 ? requestAnimationFrame(step) : null;
      if (t >= 1) this.notifyView();
    };
    this.animFrame = requestAnimationFrame(step);
  }

  /** Centre a hex and zoom in to at least `minScale` — never zoom out to get there. */
  flyToCell(x: number, y: number, minScale = 1): void {
    const { px, py } = cellCenter(x, y);
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    const s = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, Math.max(this.scale, minScale)),
    );
    this.remember();
    this.animateTo(s, cw / 2 - px * s, ch / 2 - py * s);
  }

  /** Fit a world-pixel box (an island's bounding box) into the canvas, with margin. */
  flyToBounds(
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    pad = 0.85,
  ): void {
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    const s = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, Math.min(cw / w, ch / h) * pad),
    );
    this.remember();
    this.animateTo(
      s,
      cw / 2 - ((minX + maxX) / 2) * s,
      ch / 2 - ((minY + maxY) / 2) * s,
    );
  }

  /**
   * Fit what is marked into the window: the selection (§14), else the drawn
   * route, else the selected region's island.
   */
  fitMarked(): void {
    const selection = this.selectionRegions();
    const route = this.hasRoute ? this.route : null;
    const cells = selection.length
      ? selection
      : route
        ? [route.start, ...route.steps, route.end]
        : this.selectedLandmass?.cells;
    if (!cells) return;
    const { minX, minY, maxX, maxY } = boundsOf(cells);
    // a hex or two should not fill the whole window
    const x = Math.max(0, CELL_W * 8 - (maxX - minX)) / 2;
    const y = Math.max(0, CELL_W * 6 - (maxY - minY)) / 2;
    this.flyToBounds(minX - x, minY - y, maxX + x, maxY + y);
  }

  /** Zoom to `scale` without ending up in the void. */
  flyToScale(scale: number): void {
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    const { px, py } = this.zoomAnchor(cw, ch);
    this.remember();
    this.animateTo(scale, cw / 2 - px * scale, ch / 2 - py * scale);
  }

  /**
   * What comes into the middle: the selected region if it is in the window,
   * else the middle itself or, over empty map, the region nearest to it.
   */
  private zoomAnchor(cw: number, ch: number): { px: number; py: number } {
    const marked = this.selectedRegion;
    if (marked && marked.plane === this.plane) {
      const c = cellCenter(marked.x, marked.y);
      const sx = c.px * this.scale + this.offsetX;
      const sy = c.py * this.scale + this.offsetY;
      if (sx >= 0 && sx <= cw && sy >= 0 && sy <= ch) return c;
    }
    const middle = {
      px: (cw / 2 - this.offsetX) / this.scale,
      py: (ch / 2 - this.offsetY) / this.scale,
    };
    const { x, y } = pixelToCell(middle.px, middle.py);
    if (this.byCell.has(this.keyOf(x, y))) return middle;
    let nearest = middle;
    let best = Infinity;
    for (const r of this.regions) {
      const c = cellCenter(r.x, r.y);
      const d = (c.px - middle.px) ** 2 + (c.py - middle.py) ** 2;
      if (d < best) {
        best = d;
        nearest = c;
      }
    }
    return nearest;
  }

  fit(): void {
    this.stopAnim();
    const { minX, minY, maxX, maxY } = this.bounds;
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const cw = this.canvas.clientWidth || 1;
    const ch = this.canvas.clientHeight || 1;
    this.scale = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, Math.min(cw / w, ch / h) * 0.97),
    );
    this.offsetX = (cw - (minX + maxX) * this.scale) / 2;
    this.offsetY = (ch - (minY + maxY) * this.scale) / 2;
    this.draw();
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.canvas.width = Math.max(1, Math.round(cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.round(cssHeight * dpr));
    this.draw();
  }

  private keyOf(x: number, y: number): string {
    return `${x},${y},${this.plane}`;
  }

  private toWorld(
    clientX: number,
    clientY: number,
  ): { px: number; py: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      px: (clientX - rect.left - this.offsetX) / this.scale,
      py: (clientY - rect.top - this.offsetY) / this.scale,
    };
  }

  pick(clientX: number, clientY: number): Region | null {
    const { px, py } = this.toWorld(clientX, clientY);
    const { x, y } = pixelToCell(px, py);
    return this.byCell.get(this.keyOf(x, y)) ?? null;
  }

  draw(): void {
    const { ctx, canvas } = this;
    const dpr = canvas.width / Math.max(1, canvas.clientWidth);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#12161c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (this.style === 'chart')
      drawChartPaper(
        ctx,
        this.regions,
        this.scale * dpr,
        this.offsetX * dpr,
        this.offsetY * dpr,
        dpr,
        this.hexRose,
      );

    const viewMinX = -this.offsetX / this.scale;
    const viewMinY = -this.offsetY / this.scale;
    const viewMaxX = viewMinX + canvas.clientWidth / this.scale;
    const viewMaxY = viewMinY + canvas.clientHeight / this.scale;

    const tilePx = CELL_W * this.scale * dpr;
    const detailed = tilePx >= DETAIL_MIN_PX;
    const sprites = this.style === 'classic' ? this.sprites : null;
    const base = tilePx < DETAIL_MIN_PX ? this.ensureBase() : null;

    if (base && this.scale * dpr <= base.k * BASE_UPSCALE)
      this.drawBase(base, dpr, viewMinX, viewMinY, viewMaxX, viewMaxY);
    else
      this.drawSprites(
        sprites,
        dpr,
        tilePx,
        detailed,
        viewMinX,
        viewMinY,
        viewMaxX,
        viewMaxY,
      );

    if (this.style === 'chart' && detailed) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // flames reach above their hex, so keep a margin around the screen
      drawFireWalls(
        ctx,
        this.regions,
        (x, y) => this.terrainAt(x, y),
        (region) => {
          const { px, py } = cellToPixel(region.x, region.y);
          return px + 2 * CELL_W < viewMinX ||
            px - CELL_W > viewMaxX ||
            py + 2 * CELL_W < viewMinY ||
            py - CELL_W > viewMaxY
            ? null
            : [this.offsetX + px * this.scale, this.offsetY + py * this.scale];
        },
        tilePx / dpr,
        tilePx,
      );
    }

    // The flipbooks run their own frame loop while one is on screen. Both
    // layers must draw — no `a || b` short-circuit here.
    const drewWhirl = this.drawFlipbook(
      this.whirl,
      'mahlstrom',
      WHIRL_LOOP_MS,
      dpr,
      tilePx,
      viewMinX,
      viewMinY,
      viewMaxX,
      viewMaxY,
    );
    const drewVolcano = this.drawFlipbook(
      this.volcano,
      'volcanoActive',
      VOLCANO_LOOP_MS,
      dpr,
      tilePx,
      viewMinX,
      viewMinY,
      viewMaxX,
      viewMaxY,
    );
    const drewInk =
      detailed &&
      this.drawInkMotion(dpr, tilePx, viewMinX, viewMinY, viewMaxX, viewMaxY);
    this.ensureOverlayAnim(drewWhirl || drewVolcano || drewInk);

    ctx.setTransform(
      dpr * this.scale,
      0,
      0,
      dpr * this.scale,
      dpr * this.offsetX,
      dpr * this.offsetY,
    );

    const territory = this.territoryLayer();
    if (territory) drawTerritories(ctx, territory, this.scale);

    // Island marking is only the coastline, and only where it can be seen.
    if (this.showHighlight || this.activeOverlay === 'island')
      this.drawHighlight();

    this.drawShipping(viewMinX, viewMinY, viewMaxX, viewMaxY);
    this.drawPins(viewMinX, viewMinY, viewMaxX, viewMaxY);

    if (this.scale >= LABEL_SCALE && (this.showRegionNames || this.showCoords))
      this.drawRegionNames(viewMinX, viewMinY, viewMaxX, viewMaxY);

    const marked = this.selectedRegion;
    if (marked) {
      const { px, py } = cellToPixel(marked.x, marked.y);
      const path = hexOutline(new Path2D(), px, py);
      path.closePath();
      ctx.lineWidth = 3 / this.scale;
      ctx.strokeStyle = '#f5f7fa';
      ctx.stroke(path);
    }

    this.drawIslandNames(dpr);
    this.drawOverlayLabels(dpr);
    this.drawTerritoryLegend(dpr);
    // on top of everything: the arrows are the active thing
    if (this.showRoute) {
      this.drawRoute();
      this.drawRouteStart();
      this.drawPath();
      this.drawPreview();
      this.drawGhost();
    }
    this.drawLasso();
    if (this.showRuler) this.drawScreenRuler(dpr);
  }

  private drawScreenRuler(dpr: number): void {
    const { ctx, canvas } = this;
    const m = SCREEN_MARGIN;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRuler(
      ctx,
      this.theme.frame,
      { k: this.scale, ox: this.offsetX, oy: this.offsetY },
      {
        x: m,
        y: m,
        width: canvas.clientWidth - 2 * m,
        height: canvas.clientHeight - 2 * m,
      },
      m,
    );
  }

  /**
   * Names and coordinates of the visible regions. Sea and walls of fire keep
   * quiet: their coordinates only show under the pointer and on the selected
   * region.
   */
  private drawRegionNames(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const labels: RegionLabel[] = [];
    for (const region of this.regions) {
      const { px, py } = cellToPixel(region.x, region.y);
      if (
        px + 64 < viewMinX ||
        px > viewMaxX ||
        py + 64 < viewMinY ||
        py > viewMaxY
      )
        continue;
      const name = this.showRegionNames ? region.name : undefined;
      const coords =
        this.showCoords &&
        (!hidesCoords(region) ||
          region === this.hoverSea ||
          region === this.selectedRegion)
          ? `${region.x}:${region.y}`
          : undefined;
      if (!name && !coords) continue;
      labels.push({ x: px + 32, y: py + 32, name, coords });
      if (labels.length >= MAX_LABELS) break;
    }
    drawRegionLabels(
      this.ctx,
      labels,
      labelSize(this.scale) / this.scale,
      this.theme.region,
    );
  }

  /**
   * The Taschenrechner route: one arrow per step from hex centre to hex centre
   * and a pin at the end. Sized in world units divided by the scale, so the
   * strokes stay a constant width and size on screen at any zoom.
   */
  private drawRoute(): void {
    if (this.route)
      drawCalculatorRoute(
        this.ctx,
        this.scale,
        this.route,
        (x, y) => this.terrainAt(x, y),
        this.style === 'chart' ? 'chart' : 'standard',
      );
  }

  /**
   * The shipping overlays (DESIGN.md §10): lighthouse zones under everything,
   * then landing rings, then harbor/lighthouse and ship icons. The zones draw
   * at every zoom level — they are washes, not icons, and stay readable on
   * small hexes. Rings and icons are screen-constant (drawIcon) and only
   * exist above SHIPPING_MIN_HEX_PX, where a hex can hold one.
   */
  private drawShipping(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    // zones first, at every zoom level — a wash, not an icon
    if (this.showLighthouseRadius)
      this.drawLighthouseZones(viewMinX, viewMinY, viewMaxX, viewMaxY);
    // user zones join the wash layer, under the shipping icons
    this.drawUserZones(viewMinX, viewMinY, viewMaxX, viewMaxY);
    // the region selection is a wash too, under the icons (§14)
    this.drawSelection(viewMinX, viewMinY, viewMaxX, viewMaxY);
    if (this.islandStroke) {
      const stroke = new Set(
        [...this.islandStroke.values()].map((r) =>
          selectionKey(r.x, r.y, r.plane),
        ),
      );
      this.drawSelection(viewMinX, viewMinY, viewMaxX, viewMaxY, stroke);
    }
    if (CELL_W * this.scale < SHIPPING_MIN_HEX_PX) return;
    if (
      !(
        this.showHarbors ||
        this.showShips ||
        this.showLanding ||
        this.showMonsters
      )
    )
      return;
    if (this.showLanding)
      this.drawLanding(viewMinX, viewMinY, viewMaxX, viewMaxY);
    this.drawShippingIcons(viewMinX, viewMinY, viewMaxX, viewMaxY);
  }

  /**
   * The lighthouse protection zone: a grey wash under rings and icons over
   * the protected water hexes (land regions excluded, drift is water-only),
   * outlined on the zone border. The zone is the union of all towers' radii,
   * so overlapping zones merge into one wash (each hex filled once) instead
   * of stacking alpha.
   */
  private drawLighthouseZones(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    const s = this.scale;
    const zone = lighthouseZone(this.regions);

    const fill = new Path2D();
    for (const [x, y] of zone.cells) {
      const { px, py } = cellToPixel(x, y);
      if (
        px + CELL_W < viewMinX ||
        px > viewMaxX ||
        py + CELL_W < viewMinY ||
        py > viewMaxY
      )
        continue;
      hexOutline(fill, px, py);
    }
    const theme = this.theme.lighthouse;
    ctx.fillStyle = theme.fill;
    ctx.fill(fill);

    const border = new Path2D();
    for (const { x, y, edge } of zone.outline) {
      const { px, py } = cellToPixel(x, y);
      if (
        px + CELL_W < viewMinX ||
        px > viewMaxX ||
        py + CELL_W < viewMinY ||
        py > viewMaxY
      )
        continue;
      const [a, b] = NEIGHBOUR_EDGES[edge]!;
      const va = HEX_VERTICES[a]!;
      const vb = HEX_VERTICES[b]!;
      border.moveTo(px + va[0], py + va[1]);
      border.lineTo(px + vb[0], py + vb[1]);
    }
    ctx.strokeStyle = theme.line;
    ctx.lineWidth = theme.width / s;
    ctx.setLineDash(theme.dash.map((d) => d / s));
    ctx.stroke(border);
    ctx.setLineDash([]);
  }

  // -------------------------------------------------------------------------
  // User zones (DESIGN.md §11)
  // -------------------------------------------------------------------------

  /** The user-drawn zones of every plane; only the current plane's draw. */
  private userZones: UserZone[] = [];
  /** per-zone cell set and border, recomputed only when a zone changes */
  private zoneGeometry = new Map<
    string,
    {
      cells: [number, number][];
      cellSet: Set<string>;
      outline: ZoneOutlineEdge[];
    }
  >();
  private activeOverlay: OverlayTool = 'none';
  /** the region selection of the current plane (§14); ephemeral, never persisted */
  private selection = new Set<string>();
  /** the running paint drag: its direction (decided by the first hex the
   *  drag touches — `null` while it is still on empty map) and the last hex
   *  painted, so a move only paints when the hex changes */
  private selectionDrag: {
    add: boolean | null;
    lastKey: string;
  } | null = null;
  private zoneColorId: ZoneColorId = 'red';
  private selectedZoneId: string | null = null;
  /** the live disk while a draw drag runs (centre set, radius grows) */
  private zoneDraw: {
    center: { x: number; y: number };
    radius: number;
  } | null = null;
  /** whether the running draw started on a zone body: its click that never
   *  grew a radius stays a selection instead of dropping a hex on the zone */
  private zoneDrawOnZone = false;
  /** the live candidate radius while a resize drag runs (id + radius); the
   *  zone's shape only changes on release */
  private zoneResize: { id: string; radius: number } | null = null;
  /** the live offset of the zone being moved */
  private zoneMove: { id: string; dx: number; dy: number } | null = null;
  /** the pressed cell a zone gesture started from */
  private zoneAnchor: { x: number; y: number } | null = null;

  /** Replace the zone list (report open); the selection drops with it. */
  setUserZones(zones: readonly UserZone[]): void {
    this.userZones = zones.map((z) => ({ ...z }));
    this.selectedZoneId = null;
    this.zoneDraw = null;
    this.zoneDrawOnZone = false;
    this.zoneResize = null;
    this.zoneMove = null;
    this.invalidateZoneGeometry();
    this.draw();
  }

  /** Switch the overlay tool; leaving a mode drops its live gestures. */
  setOverlayTool(tool: OverlayTool): void {
    if (this.activeOverlay === tool) return;
    this.activeOverlay = tool;
    this.zoneDraw = null;
    this.zoneDrawOnZone = false;
    this.zoneResize = null;
    this.zoneMove = null;
    this.zoneAnchor = null;
    this.pinMove = null;
    this.pinAnchor = null;
    this.selectionDrag = null; // the selection itself survives the tool switch
    this.territoryDrag = null;
    this.lasso = null;
    this.islandStroke = null;
    if (tool !== 'zone') this.selectedZoneId = null;
    if (tool !== 'pin') this.selectedPinId = null;
    // the overlay cursors (grab/grabbing) do not survive the mode change;
    // the next pointermove derives the new state
    this.canvas.style.cursor = '';
    this.draw();
  }

  get overlayTool(): OverlayTool {
    return this.activeOverlay;
  }

  /**
   * The palette colour new zones get; with a zone selected it recolours that
   * zone instead — the strip doubles as the selection's paint.
   */
  setZoneColor(id: ZoneColorId): void {
    this.zoneColorId = id;
    if (this.selectedZoneId === null) return;
    const selected = this.selectedZoneId;
    this.userZones = this.userZones.map((z) =>
      z.id === selected ? { ...z, color: id } : z,
    );
    this.notifyZones();
    this.draw();
  }

  /** The topmost visible zone covering a cell of the current plane; null
   *  while the zones are hidden globally (`showUserZones`). */
  zoneAtCell(x: number, y: number): UserZone | null {
    if (!this.showUserZones) return null;
    const key = `${x},${y}`;
    for (let i = this.userZones.length - 1; i >= 0; i--) {
      const zone = this.userZones[i]!;
      if (zone.plane !== this.plane || zone.hidden) continue;
      if (this.zoneGeometryOf(zone).cellSet.has(key)) return zone;
    }
    return null;
  }

  /** The topmost visible zone whose centre cell (its Kern-Hex, decision
   *  2026-12-15) sits under a cell; null while the zones are hidden globally.
   *  The centre cell is the zone's move handle: a drag there moves, a drag
   *  anywhere else on the zone draws a new one over it. */
  zoneCenterAtCell(x: number, y: number): UserZone | null {
    if (!this.showUserZones) return null;
    for (let i = this.userZones.length - 1; i >= 0; i--) {
      const zone = this.userZones[i]!;
      if (zone.plane !== this.plane || zone.hidden) continue;
      const c = zoneCenter(zone);
      if (c.x === x && c.y === y) return zone;
    }
    return null;
  }

  /** World position of the selected disk zone's resize handle: the middle of
   *  the flat east edge of its rim cell, on the drawn outline (decision
   *  2026-12-15). It follows the candidate radius while a resize runs. */
  private resizeHandleWorld(
    center: { x: number; y: number },
    radius: number,
  ): { px: number; py: number } {
    const hp = cellCenter(center.x + radius, center.y);
    return { px: hp.px + CELL_W / 2, py: hp.py };
  }

  /** The id of the selected disk zone whose resize handle sits under the
   *  pointer, or null. Screen-space: the handle is a screen-constant dot. */
  private zoneResizeHandleHit(clientX: number, clientY: number): string | null {
    const zone = this.userZones.find((z) => z.id === this.selectedZoneId);
    if (zone === undefined || zone.shape.kind !== 'disk') return null;
    if (zone.plane !== this.plane || zone.hidden || !this.showUserZones)
      return null;
    const hp = this.resizeHandleWorld(zone.shape.center, zone.shape.radius);
    const { px, py } = this.toWorld(clientX, clientY);
    const dist = Math.hypot(px - hp.px, py - hp.py);
    return dist <= ZONE_RESIZE_HIT_PX / this.scale ? zone.id : null;
  }

  /** Commit a finished resize: the zone keeps its centre, its radius becomes
   *  the dragged one. A no-op when the radius did not change. */
  private commitZoneResize(id: string, radius: number): void {
    const zone = this.userZones.find((z) => z.id === id);
    if (
      zone === undefined ||
      zone.shape.kind !== 'disk' ||
      zone.shape.radius === radius
    )
      return;
    const center = zone.shape.center;
    this.userZones = this.userZones.map((z) =>
      z.id === id ? { ...z, shape: { kind: 'disk', center, radius } } : z,
    );
    this.invalidateZoneGeometry();
    this.notifyZones();
  }

  /** The zones as they stand, for the panel's list. */
  get userZoneList(): readonly UserZone[] {
    return this.userZones;
  }

  /** The id of the zone the tool has selected, null when none is. */
  get selectedZone(): string | null {
    return this.selectedZoneId;
  }

  /** Select a zone by id (null clears); the panel's rows do this on click. */
  selectZone(id: string | null): void {
    this.selectedZoneId = id;
    const zone =
      id === null ? null : (this.userZones.find((z) => z.id === id) ?? null);
    if (this.onZoneSelect) this.onZoneSelect(zone);
    this.draw();
  }

  /** Set one zone's caption (clamped); the live text follows while typing. */
  setZoneLabel(id: string, label: string): void {
    const clamped = clampZoneLabel(label);
    if (!this.userZones.some((z) => z.id === id && z.label !== clamped)) return;
    this.userZones = this.userZones.map((z) =>
      z.id === id ? { ...z, label: clamped } : z,
    );
    this.notifyZones();
    this.draw();
  }

  /** Hide or show one zone — the list's eye toggle; hidden zones stay listed. */
  setZoneHidden(id: string, hidden: boolean): void {
    this.userZones = this.userZones.map((z) => {
      if (z.id !== id) return z;
      const copy = { ...z };
      if (hidden) copy.hidden = true;
      else delete copy.hidden;
      return copy;
    });
    this.notifyZones();
    this.draw();
  }

  /** Delete one zone by id; false when no zone carries it. */
  deleteZone(id: string): boolean {
    if (!this.userZones.some((z) => z.id === id)) return false;
    this.userZones = this.userZones.filter((z) => z.id !== id);
    const wasSelected = this.selectedZoneId === id;
    if (wasSelected) this.selectedZoneId = null;
    this.invalidateZoneGeometry();
    this.notifyZones();
    if (wasSelected && this.onZoneSelect) this.onZoneSelect(null);
    this.draw();
    return true;
  }

  /** Delete the selected zone; false when nothing is selected. */
  deleteSelectedZone(): boolean {
    return this.selectedZoneId !== null && this.deleteZone(this.selectedZoneId);
  }

  private notifyZones(): void {
    if (this.onZonesChange) this.onZonesChange(this.userZones);
  }

  // -------------------------------------------------------------------------
  // User pins (DESIGN.md §12)
  // -------------------------------------------------------------------------

  /** The user-set pins of every plane; only the current plane's draw. */
  private pins: UserPin[] = [];
  private pinColorId: ZoneColorId = 'red';
  private selectedPinId: string | null = null;
  /** the live offset of the pin being moved */
  private pinMove: { id: string; dx: number; dy: number } | null = null;
  /** the pressed cell a pin gesture started from */
  private pinAnchor: { x: number; y: number } | null = null;

  /** Replace the pin list (report open); the selection drops with it. */
  setPins(pins: readonly UserPin[]): void {
    this.pins = pins.map((p) => ({ ...p }));
    this.selectedPinId = null;
    this.pinMove = null;
    this.draw();
  }

  /**
   * The palette colour new pins get; with a pin selected it recolours that
   * pin instead — the strip doubles as the selection's paint.
   */
  setPinColor(id: ZoneColorId): void {
    this.pinColorId = id;
    if (this.selectedPinId === null) return;
    const selected = this.selectedPinId;
    this.pins = this.pins.map((p) =>
      p.id === selected ? { ...p, color: id } : p,
    );
    this.notifyPins();
    this.draw();
  }

  /** The topmost visible pin sitting on a cell of the current plane; null
   *  while the pins are hidden globally (`showUserPins`). */
  pinAtCell(x: number, y: number): UserPin | null {
    if (!this.showUserPins) return null;
    const key = `${x},${y}`;
    for (let i = this.pins.length - 1; i >= 0; i--) {
      const pin = this.pins[i]!;
      if (pin.plane !== this.plane || pin.hidden) continue;
      if (`${pin.x},${pin.y}` === key) return pin;
    }
    return null;
  }

  /** The pins as they stand, for the panel's list. */
  get pinList(): readonly UserPin[] {
    return this.pins;
  }

  /** The id of the pin the tool has selected, null when none is. */
  get selectedPin(): string | null {
    return this.selectedPinId;
  }

  /** Select a pin by id (null clears); the panel's rows do this on click. */
  selectPin(id: string | null): void {
    this.selectedPinId = id;
    const pin =
      id === null ? null : (this.pins.find((p) => p.id === id) ?? null);
    if (this.onPinSelect) this.onPinSelect(pin);
    this.draw();
  }

  /** Hide or show one pin — the list's eye toggle; hidden pins stay listed. */
  setPinHidden(id: string, hidden: boolean): void {
    this.pins = this.pins.map((p) => {
      if (p.id !== id) return p;
      const copy = { ...p };
      if (hidden) copy.hidden = true;
      else delete copy.hidden;
      return copy;
    });
    this.notifyPins();
    this.draw();
  }

  /** Set one pin's caption (clamped); the live text follows while typing. */
  setPinLabel(id: string, label: string): void {
    const clamped = clampPinLabel(label);
    if (!this.pins.some((p) => p.id === id && p.label !== clamped)) return;
    this.pins = this.pins.map((p) =>
      p.id === id ? { ...p, label: clamped } : p,
    );
    this.notifyPins();
    this.draw();
  }

  /** Delete one pin by id; false when no pin carries it. */
  deletePin(id: string): boolean {
    if (!this.pins.some((p) => p.id === id)) return false;
    this.pins = this.pins.filter((p) => p.id !== id);
    const wasSelected = this.selectedPinId === id;
    if (wasSelected) this.selectedPinId = null;
    this.notifyPins();
    if (wasSelected && this.onPinSelect) this.onPinSelect(null);
    this.draw();
    return true;
  }

  /** Delete the selected pin; false when nothing is selected. */
  deleteSelectedPin(): boolean {
    return this.selectedPinId !== null && this.deletePin(this.selectedPinId);
  }

  private notifyPins(): void {
    if (this.onPinsChange) this.onPinsChange(this.pins);
  }

  private addPin(x: number, y: number): UserPin {
    const pin: UserPin = {
      id: newId(),
      plane: this.plane,
      color: this.pinColorId,
      x,
      y,
      label: '',
    };
    this.pins = [...this.pins, pin];
    this.selectedPinId = pin.id;
    this.notifyPins();
    if (this.onPinSelect) this.onPinSelect(pin);
    this.draw();
    return pin;
  }

  private commitPinMove(id: string, dx: number, dy: number): void {
    this.pins = this.pins.map((p) =>
      p.id === id ? { ...p, x: p.x + dx, y: p.y + dy } : p,
    );
    this.notifyPins();
  }

  /**
   * The user pins: the route-pin silhouette in the palette colour, over the
   * shipping overlays. The selected pin gets a white ring around its head;
   * a move drag previews the pin at its offset. The captions draw in the
   * screen-space pass below (`drawPinLabels`).
   */
  private drawPins(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    if (!this.showUserPins) return;
    const { ctx } = this;
    for (const pin of this.pins) {
      if (pin.plane !== this.plane || pin.hidden) continue;
      const move = this.pinMove;
      const shift = move !== null && move.id === pin.id ? move : null;
      const x = pin.x + (shift?.dx ?? 0);
      const y = pin.y + (shift?.dy ?? 0);
      const { px, py } = cellCenter(x, y);
      if (
        px + CELL_W < viewMinX ||
        px > viewMaxX ||
        py + CELL_W < viewMinY ||
        py > viewMaxY
      )
        continue;
      this.drawPin({ x, y }, zoneColor(pin.color).hex);
      if (pin.id === this.selectedPinId) {
        // the ring circles the pin's head: the silhouette's hole sits 13 px
        // above the tip and the head is ~14 px wide, both screen-constant —
        // so the offset and radius divide by the scale like the glyph does
        ctx.beginPath();
        ctx.arc(px, py - 13 / this.scale, 9 / this.scale, 0, Math.PI * 2);
        ctx.lineWidth = 2 / this.scale;
        ctx.strokeStyle = '#f5f7fa';
        ctx.stroke();
      }
    }
  }

  /**
   * The user-overlay captions — pin captions beside the pin head, zone
   * captions over the zone's centre mark (decision 2026-12-14) — drawn in
   * screen space so their size is independent of zoom: the island-name
   * recipe (halo stroke, fill). Greedy declutter, one shared pool: a caption
   * whose screen box collides with one already drawn is skipped, its pin or
   * zone still shows.
   */
  private drawOverlayLabels(dpr: number): void {
    if (this.pins.length === 0 && this.userZones.length === 0) return;
    const { ctx, canvas } = this;
    const cw = canvas.clientWidth || 1;
    const ch = canvas.clientHeight || 1;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const size = 12;
    ctx.font = `600 ${size}px ${UI_FONT}`;
    const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const collides = (box: {
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    }) =>
      placed.some(
        (p) =>
          !(box.x1 < p.x0 || box.x0 > p.x1 || box.y1 < p.y0 || box.y0 > p.y1),
      );
    const caption = (text: string, tx: number, ty: number) => {
      ctx.lineWidth = Math.max(2, size / 5);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(12,14,18,0.8)';
      ctx.strokeText(text, tx, ty);
      ctx.fillStyle = '#f4ead6';
      ctx.fillText(text, tx, ty);
    };

    let drawn = 0;
    for (const pin of this.pins) {
      if (
        pin.plane !== this.plane ||
        pin.hidden ||
        !this.showUserPins ||
        pin.label === ''
      )
        continue;
      const move = this.pinMove;
      const shift = move !== null && move.id === pin.id ? move : null;
      const { px, py } = cellCenter(
        pin.x + (shift?.dx ?? 0),
        pin.y + (shift?.dy ?? 0),
      );
      const sx = this.offsetX + px * this.scale;
      const sy = this.offsetY + py * this.scale;
      if (sx < -80 || sx > cw + 80 || sy < -40 || sy > ch + 40) continue;
      // beside the head, clear of the silhouette (the head is ~14 px wide)
      const tx = sx + 11;
      const ty = sy - 13;
      const w = ctx.measureText(pin.label).width;
      const box = { x0: tx, y0: ty - size, x1: tx + w, y1: ty + size };
      if (collides(box)) continue;
      placed.push(box);
      caption(pin.label, tx, ty);
      if (++drawn >= MAX_PIN_LABELS) break;
    }

    // Zone captions: centred over the centre mark, one line clear of it, so
    // the mark stays visible as the anchor. Zones are user-drawn and few, so
    // they share the pool and the pass without a cap of their own.
    ctx.textAlign = 'center';
    for (const zone of this.userZones) {
      if (
        zone.plane !== this.plane ||
        zone.hidden ||
        !this.showUserZones ||
        zone.label === ''
      )
        continue;
      if (zone.shape.kind === 'free' && zone.shape.cells.length === 0) continue;
      const move = this.zoneMove;
      const shift = move !== null && move.id === zone.id ? move : null;
      const c = zoneCenter(zone);
      const { px, py } = cellCenter(
        c.x + (shift?.dx ?? 0),
        c.y + (shift?.dy ?? 0),
      );
      const sx = this.offsetX + px * this.scale;
      const sy = this.offsetY + py * this.scale;
      if (sx < -80 || sx > cw + 80 || sy < -40 || sy > ch + 40) continue;
      const tx = sx;
      const ty = sy - 12;
      const w = ctx.measureText(zone.label).width;
      const box = {
        x0: tx - w / 2,
        y0: ty - size,
        x1: tx + w / 2,
        y1: ty + size,
      };
      if (collides(box)) continue;
      placed.push(box);
      caption(zone.label, tx, ty);
    }
    ctx.restore();
  }

  private invalidateZoneGeometry(): void {
    this.zoneGeometry.clear();
  }

  private zoneGeometryOf(zone: UserZone): {
    cells: [number, number][];
    cellSet: Set<string>;
    outline: ZoneOutlineEdge[];
  } {
    let geo = this.zoneGeometry.get(zone.id);
    if (!geo) {
      const cells = shapeCells(zone.shape);
      geo = {
        cells,
        cellSet: new Set(cells.map(([x, y]) => `${x},${y}`)),
        outline: zoneOutline(cells),
      };
      this.zoneGeometry.set(zone.id, geo);
    }
    return geo;
  }

  /**
   * Create a free-form zone from a cell list — the selection conversion
   * (§14) builds one from the marked hexes; the brush does not exist yet.
   * Same shape as `addZone`: current colour, empty caption, selected and
   * announced, so the zone panel takes over the caption field.
   */
  addFreeZone(cells: [number, number][]): void {
    if (cells.length === 0) return;
    const zone: UserZone = {
      id: newId(),
      plane: this.plane,
      color: this.zoneColorId,
      shape: { kind: 'free', cells },
      label: '',
    };
    this.userZones = [...this.userZones, zone];
    this.selectedZoneId = zone.id;
    this.invalidateZoneGeometry();
    this.notifyZones();
    if (this.onZoneSelect) this.onZoneSelect(zone);
    this.draw();
  }

  private addZone(center: { x: number; y: number }, radius: number): void {
    const zone: UserZone = {
      id: newId(),
      plane: this.plane,
      color: this.zoneColorId,
      shape: { kind: 'disk', center, radius: clampZoneRadius(radius) },
      label: '',
    };
    this.userZones = [...this.userZones, zone];
    this.selectedZoneId = zone.id;
    this.invalidateZoneGeometry();
    this.notifyZones();
    if (this.onZoneSelect) this.onZoneSelect(zone);
    this.draw();
  }

  private commitZoneMove(id: string, dx: number, dy: number): void {
    this.userZones = this.userZones.map((z) => {
      if (z.id !== id) return z;
      if (z.shape.kind === 'disk')
        return {
          ...z,
          shape: {
            kind: 'disk',
            center: {
              x: z.shape.center.x + dx,
              y: z.shape.center.y + dy,
            },
            radius: z.shape.radius,
          },
        };
      return {
        ...z,
        shape: {
          kind: 'free',
          cells: z.shape.cells.map(
            ([x, y]) => [x + dx, y + dy] as [number, number],
          ),
        },
      };
    });
    this.invalidateZoneGeometry();
    this.notifyZones();
  }

  /**
   * The user-drawn zones: the lighthouse-zone recipe (wash over the cell hexes,
   * outline on the border edges) in the palette colour, under the shipping
   * icons. The selected zone gets a brighter, thicker outline; the draw drag
   * shows a live disk in the current colour; a move drag previews the zone at
   * its offset centre.
   */
  private drawUserZones(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    if (!this.showUserZones) return;
    const { ctx } = this;
    const s = this.scale;

    const wash = (cells: [number, number][], hex: string, alpha: number) => {
      const path = new Path2D();
      for (const [x, y] of cells) {
        const { px, py } = cellToPixel(x, y);
        if (
          px + CELL_W < viewMinX ||
          px > viewMaxX ||
          py + CELL_W < viewMinY ||
          py > viewMaxY
        )
          continue;
        hexOutline(path, px, py);
      }
      ctx.fillStyle = zoneRgba(hex, alpha);
      ctx.fill(path);
    };
    const stroke = (
      outline: ZoneOutlineEdge[],
      hex: string,
      alpha: number,
      width: number,
    ) => {
      const path = new Path2D();
      for (const { x, y, edge } of outline) {
        const { px, py } = cellToPixel(x, y);
        if (
          px + CELL_W < viewMinX ||
          px > viewMaxX ||
          py + CELL_W < viewMinY ||
          py > viewMaxY
        )
          continue;
        const [a, b] = NEIGHBOUR_EDGES[edge]!;
        const va = HEX_VERTICES[a]!;
        const vb = HEX_VERTICES[b]!;
        path.moveTo(px + va[0], py + va[1]);
        path.lineTo(px + vb[0], py + vb[1]);
      }
      ctx.strokeStyle = zoneRgba(hex, alpha);
      ctx.lineWidth = width / s;
      ctx.stroke(path);
    };
    // screen-konstanter Punkt mit dunkler Casing — markiert die Mitte
    const dot = (px: number, py: number, hex: string) => {
      const r = 3 / s;
      ctx.fillStyle = '#12161c';
      ctx.beginPath();
      ctx.arc(px, py, r + 1.5 / s, 0, 2 * Math.PI);
      ctx.fill();
      ctx.fillStyle = hex;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, 2 * Math.PI);
      ctx.fill();
    };

    for (const zone of this.userZones) {
      if (zone.plane !== this.plane || zone.hidden) continue;
      const geo = this.zoneGeometryOf(zone);
      let cells = geo.cells;
      let outline = geo.outline;
      const move = this.zoneMove;
      const shift = move !== null && move.id === zone.id ? move : null;
      if (shift !== null && (shift.dx !== 0 || shift.dy !== 0)) {
        cells = cells.map(
          ([x, y]) => [x + shift.dx, y + shift.dy] as [number, number],
        );
        outline = zoneOutline(cells);
      }
      const resize = this.zoneResize;
      const resizing =
        resize !== null && resize.id === zone.id && zone.shape.kind === 'disk';
      if (resizing && zone.shape.kind === 'disk') {
        cells = diskCells(zone.shape.center, resize.radius);
        outline = zoneOutline(cells);
      }
      const color = zoneColor(zone.color);
      wash(cells, color.hex, USER_ZONE_WASH_ALPHA);
      const selected = zone.id === this.selectedZoneId;
      const lineAlpha = selected ? 1 : USER_ZONE_OUTLINE_ALPHA;
      const lineWidth = selected ? 3 : 2;
      stroke(outline, color.hex, lineAlpha, lineWidth);
      // Mittelpunkt: Punkt und Umriss des Kern-Hexes — immer das
      // Verschiebe-Hex (`zoneCenter`: Disk-Zentrum, sonst der gerundete
      // Schwerpunkt), damit Markierung, Griff und Name auf demselben Hex
      // liegen. Folgt dem Verschiebe-Preview.
      if (zone.shape.kind === 'free' && cells.length === 0) continue;
      const c = zoneCenter(zone);
      const p = cellCenter(c.x + (shift?.dx ?? 0), c.y + (shift?.dy ?? 0));
      const cx = p.px;
      const cy = p.py;
      dot(cx, cy, color.hex);
      const core = hexOutline(new Path2D(), cx - HEX_W / 2, cy - HEX_H / 2);
      ctx.strokeStyle = zoneRgba(color.hex, lineAlpha);
      ctx.lineWidth = lineWidth / s;
      ctx.stroke(core);
      // resize handle: the selected disk zone's grab dot on its east rim
      if (selected && zone.shape.kind === 'disk') {
        const hr =
          resizing && zone.shape.kind === 'disk'
            ? resize.radius
            : zone.shape.radius;
        const hp = this.resizeHandleWorld(zone.shape.center, hr);
        dot(hp.px, hp.py, color.hex);
      }
    }

    if (this.zoneDraw) {
      const cells = diskCells(this.zoneDraw.center, this.zoneDraw.radius);
      const color = zoneColor(this.zoneColorId);
      wash(cells, color.hex, USER_ZONE_WASH_ALPHA);
      stroke(zoneOutline(cells), color.hex, USER_ZONE_OUTLINE_ALPHA, 2);
      const { px, py } = cellCenter(
        this.zoneDraw.center.x,
        this.zoneDraw.center.y,
      );
      dot(px, py, color.hex);
      const core = hexOutline(new Path2D(), px - HEX_W / 2, py - HEX_H / 2);
      ctx.strokeStyle = zoneRgba(color.hex, USER_ZONE_OUTLINE_ALPHA);
      ctx.lineWidth = 2 / s;
      ctx.stroke(core);
    }
  }

  /**
   * Shores a ship over a Boot can land on (plains, forest, or a finished harbor —
   * DESIGN.md §10 decision 2), marked in the water in front of them: the land hex
   * is already full of name and icons. „Seekarte" draws a sandy beach instead.
   */
  private drawLanding(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    const { landing } = this.theme;
    const terrainAt = this.terrainAt.bind(this);
    ctx.save();
    for (const region of this.regions) {
      const { px, py } = cellToPixel(region.x, region.y);
      if (
        px + 2 * CELL_W < viewMinX ||
        px - CELL_W > viewMaxX ||
        py + 2 * CELL_W < viewMinY ||
        py - CELL_W > viewMaxY
      )
        continue;
      if (!isLandingSpot(region, touchesOcean(region, terrainAt))) continue;
      if (landing.kind === 'beach') {
        drawBeach(ctx, region, terrainAt, landing.sand);
        continue;
      }
      ctx.setLineDash([6 / this.scale, 8 / this.scale]);
      ctx.lineWidth = landing.width / this.scale;
      ctx.strokeStyle = landing.color;
      for (const [ax, ay, bx, by] of shoreEdges(region, terrainAt, 0.13)) {
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /**
   * Landing rings, harbor/lighthouse and ship icons — the screen-constant
   * icon layer, only drawn where a hex is wide enough to hold one.
   */
  private drawShippingIcons(
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    const s = this.scale;
    const icons = shippingIcons();
    const monsters = monsterIcons();
    const { badge, signs } = this.theme;
    const inkSigns = signs === 'ink';
    const animate = this.showWhirls && CELL_W * s >= DETAIL_MIN_PX;
    const now = performance.now();
    let moved = false;
    /** Draws the sign at `(x, y)`, swaying around that point. */
    const sway = (
      kind: keyof typeof SWAY | null,
      region: Region,
      x: number,
      y: number,
      paint: () => void,
    ): void => {
      if (!animate || kind === null) {
        paint();
        return;
      }
      const { lift, tilt, ms } = SWAY[kind];
      // per-hex offset so a fleet does not move in lockstep
      const offset =
        (((region.x * 73856093) ^ (region.y * 19349663)) >>> 0) % 97;
      const a = (now / ms + offset / 97) * 2 * Math.PI;
      ctx.save();
      ctx.translate(x, y + (Math.sin(a) * lift) / s);
      ctx.rotate(Math.cos(a) * tilt);
      ctx.translate(-x, -y);
      paint();
      ctx.restore();
      moved = true;
    };

    for (const region of this.regions) {
      const { px, py } = cellToPixel(region.x, region.y);
      if (
        px + 64 < viewMinX ||
        px > viewMaxX ||
        py + 64 < viewMinY ||
        py > viewMaxY
      )
        continue;
      const c = cellCenter(region.x, region.y);

      // harbor: anchor top-left, dimmed while it is still a foundation
      if (this.showHarbors && region.harbor !== undefined) {
        ctx.save();
        if (!isCompleteHarbor(region.harbor.size)) ctx.globalAlpha = 0.45;
        const x = c.px - SLOT_BUILDING_X;
        const y = c.py + SLOT_BUILDING_Y;
        if (inkSigns) drawSign(ctx, 'anchor', x, y, s);
        else drawIcon(ctx, icons.anchor, x, y, s, BUILDING_ICON_PX, '#2563eb');
        ctx.restore();
      }

      // lighthouse: top-right, warm amber — the tower itself, effective or not
      if (
        this.showHarbors &&
        region.lighthouses !== undefined &&
        region.lighthouses.length > 0
      ) {
        const x = c.px + SLOT_BUILDING_X;
        const y = c.py + SLOT_BUILDING_Y;
        if (inkSigns) drawSign(ctx, 'lighthouse', x, y, s);
        else
          drawIcon(ctx, icons.lighthouse, x, y, s, BUILDING_ICON_PX, '#ffd166');
      }

      // monsters: bottom-left; next to a ship the two share the bottom edge,
      // apart by a screen distance so they never cover each other
      const kind = this.showMonsters ? monsterKind(region) : null;
      const shipShown = this.showShips && (region.ships?.length ?? 0) > 0;
      const apart = kind && shipShown ? SHARED_SLOT_PX / s : 0;
      if (kind) {
        const look = MONSTER_LOOK[kind];
        const x = c.px - (apart || SLOT_BUILDING_X);
        const y = c.py + SLOT_SHIP_Y;
        sway(kind === 'undead' ? null : kind, region, x, y, () =>
          drawFilledIcon(
            ctx,
            monsters[kind],
            x,
            y,
            s,
            MONSTER_ICON_PX,
            inkSigns ? look.ink : look.color,
            inkSigns ? '#f3e8cb' : undefined,
          ),
        );
      }

      // ships: the largest convoy represents the region; the badge shows its
      // count — a region can hold several convoys, the hover text lists all
      if (
        this.showShips &&
        region.ships !== undefined &&
        region.ships.length > 0
      ) {
        const ship = representativeShip(region);
        if (ship) {
          const y = c.py + SLOT_SHIP_Y;
          const x = c.px + apart;
          const hull = shipIcon(ship.typ);
          // on water, coastal or open; in a land region it lies still
          const afloat = region.terrain === 'ocean';
          sway(afloat ? 'ship' : null, region, x, y, () => {
            if (inkSigns) drawSign(ctx, hull, x, y, s);
            else
              drawFilledIcon(
                ctx,
                icons[hull],
                x,
                y,
                s,
                SHIP_ICON_PX,
                '#eef4f8',
              );
          });
          if (ship.anzahl > 1) {
            // badge right of the ship icon, in screen space at the icon's slot
            ctx.save();
            ctx.translate(x, y);
            ctx.scale(1 / s, 1 / s);
            ctx.font = badge.font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = badge.halo;
            const badgeX = SHIP_ICON_PX / 2 + 4;
            ctx.strokeText(`×${ship.anzahl}`, badgeX, 0);
            ctx.fillStyle = badge.ink;
            ctx.fillText(`×${ship.anzahl}`, badgeX, 0);
            ctx.restore();
          }
        }
      }
    }
    if (moved) this.ensureOverlayAnim(true);
  }

  /**
   * Map-pin teardrop at a destination: tip on the hex centre, drawn in a
   * 24x24 icon space scaled by 1/s so it stays constant on screen at any zoom.
   */
  private drawPin(end: HexPos, color?: string): void {
    drawRoutePin(this.ctx, this.scale, end, color);
  }

  /**
   * The auto-navigation path (a search hit's Shift+Enter, or the hover
   * preview): one connected line through the hex centres — collinear middles
   * dropped, so only the turn points are stroked — a small arrow at every
   * direction change pointing the way out, and the destination pin. Same
   * drawing kit as the route: world px over the scale, so line and arrows
   * stay constant on screen at any zoom. The preview draws the same line
   * thinner, dashed and without the pin: a sketch, not yet a decision.
   */
  private strokePath(
    path: HexPos[],
    mode: RouteMode,
    preview: boolean,
    blocked: HexPos | null = null,
  ): void {
    strokeRoutePath(
      this.ctx,
      this.scale,
      path,
      mode,
      preview,
      blocked,
      (x, y) => this.terrainAt(x, y),
      this.style === 'chart' ? 'chart' : 'standard',
    );
  }

  private drawPath(): void {
    const path = this.path;
    if (path && path.length > 0) this.strokePath(path, this.pathMode, false);
  }

  private drawPreview(): void {
    const p = this.preview;
    if (p && p.cells.length > 0)
      this.strokePath(p.cells, p.mode, true, p.blocked);
  }

  private drawGhost(): void {
    const g = this.ghost;
    if (g && g.cells.length > 0)
      this.strokePath(g.cells, g.mode, true, g.blocked);
  }

  /**
   * Whole-plane overview bake: every hex filled and outlined once into one small
   * offscreen canvas, then shown as a single scaled blit. Panning and zooming at
   * whole-map scale is a transform change with no per-hex work at all.
   *
   * Grouped paths are not an option here: Chrome builds Path2D quadratically,
   * 8000 hexes take 0.6 s and 148k hexes never finish. One path per hex is
   * linear (~3.5 us), so a whole map costs about half a second, once.
   */
  private ensureBase(): Base | null {
    if (this.base) return this.base;
    const { bounds, regions } = this;
    if (regions.length === 0) return null;

    // boundsOf already returns world pixel bounds including the hex extent.
    const { minWx, minWy, maxWx, maxWy } = {
      minWx: bounds.minX,
      minWy: bounds.minY,
      maxWx: bounds.maxX,
      maxWy: bounds.maxY,
    };
    const spanX = maxWx - minWx;
    const spanY = maxWy - minWy;
    // Bake about one pixel per world pixel capped by what a screen and the memory
    // budget hold. A fixed "8 px per hex" cap used to bake a small map at a tenth
    // of the screen size, and the blit then upscaled it: blurry hexagons with dark
    // seams, which read as regions that are not hex cells.
    const k = Math.min(
      1,
      BASE_MAX_PX / Math.max(spanX, spanY),
      Math.sqrt(BASE_MAX_AREA / (spanX * spanY)),
    );

    const canvas = createCanvas(
      Math.ceil((maxWx - minWx) * k),
      Math.ceil((maxWy - minWy) * k),
    );
    const bctx = canvas?.getContext('2d');
    if (!canvas || !bctx) return null;

    const hex = (region: Region): void => {
      const { px, py } = cellToPixel(region.x, region.y);
      const ox = (px - minWx) * k;
      const oy = (py - minWy) * k;
      bctx.beginPath();
      const [first, ...rest] = HEX_VERTICES;
      bctx.moveTo(ox + first![0] * k, oy + first![1] * k);
      for (const [dx, dy] of rest) bctx.lineTo(ox + dx * k, oy + dy * k);
      bctx.closePath();
    };

    bctx.setTransform(1, 0, 0, 1, 0, 0);
    bctx.lineWidth = Math.max(0.4, k);
    bctx.strokeStyle = this.theme.overviewGrid;
    // Fill and stroke on the same path: building each hex path costs more than
    // the paint, and a neighbour strokes the shared edge anyway.
    for (const terrain of Object.keys(TERRAIN_COLORS)) {
      for (const region of regions) {
        if (region.terrain !== terrain) continue;
        bctx.fillStyle = this.cellColor(region);
        hex(region);
        bctx.fill();
        bctx.stroke();
      }
    }

    this.base = { canvas, k, minWx, minWy, maxWx, maxWy };
    return this.base;
  }

  private drawBase(
    base: Base,
    dpr: number,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    const srcX = Math.max(0, (viewMinX - base.minWx) * base.k);
    const srcY = Math.max(0, (viewMinY - base.minWy) * base.k);
    const srcR = Math.min(base.canvas.width, (viewMaxX - base.minWx) * base.k);
    const srcB = Math.min(base.canvas.height, (viewMaxY - base.minWy) * base.k);
    if (srcR <= srcX || srcB <= srcY) return;

    // Destination in CSS px under the dpr transform: the canvas is dpr times
    // bigger in device px, so a blit placed at raw CSS numbers would land in the
    // top-left corner at half the size.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(
      base.canvas,
      srcX,
      srcY,
      srcR - srcX,
      srcB - srcY,
      this.offsetX + (srcX / base.k + base.minWx) * this.scale,
      this.offsetY + (srcY / base.k + base.minWy) * this.scale,
      ((srcR - srcX) / base.k) * this.scale,
      ((srcB - srcY) / base.k) * this.scale,
    );
  }

  /**
   * csmapfx region graphics: the 64x64 tile of the terrain, drawn into the same
   * box the hexagon fills. Only visible cells.
   *
   * Measured on a 148k-hex report (1976x1438 device px): one drawImage per hex
   * costs ~7 us, so ~4800 tiles at 27 px take 30-45 ms, whether the source is a
   * scaled bitmap or a pre-scaled one -- the cost is the number of calls. The
   * same screen baked into 512x256 chunk canvases and blitted is 0.1 ms, so
   * small tiles go through the chunk cache and only large ones are drawn per
   * hex, where few of them are on screen.
   */
  private drawSprites(
    sprites: TerrainSprites | null,
    dpr: number,
    tilePx: number,
    detailed: boolean,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    if (tilePx < CHUNK_MAX_PX) {
      this.drawChunks(
        sprites,
        dpr,
        tilePx,
        detailed,
        viewMinX,
        viewMinY,
        viewMaxX,
        viewMaxY,
      );
      return;
    }
    if (!sprites && this.style !== 'chart') {
      this.drawFlatHexes(tilePx, dpr, viewMinX, viewMinY, viewMaxX, viewMaxY);
      return;
    }

    const { ctx } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const row of this.rows) {
      if (row.py > viewMaxY) break; // rows come in screen order, so this is the end
      if (row.py + CELL_W < viewMinY) continue;
      for (const region of row.cells) {
        const px = row.baseX + region.x * CELL_W;
        if (px + CELL_W < viewMinX) continue;
        if (px > viewMaxX) break; // x increases within a row
        this.drawCell(sprites, region, px, row.py, tilePx, dpr);
      }
    }
  }

  /**
   * Whether an animated overlay is on for its terrain: loaded, terrain
   * graphics on, and the „Animationen“ toggle on. Mahlstrom bakes to the
   * ocean base and plays its flipbook over it; the volcano flipbook plays
   * directly over the active tile. Without the overlay the static tile
   * carries the whole picture.
   */
  private overlayActive(overlay: FlipbookOverlay | null): boolean {
    return overlay !== null && this.style === 'classic' && this.showWhirls;
  }

  private tileTerrain(terrain: Terrain): Terrain {
    if (terrain === 'mahlstrom' && this.overlayActive(this.whirl))
      return 'ocean';
    return terrain;
  }

  /**
   * One flipbook layer: the frame drawn over each visible hex of `terrain`,
   * with a per-hex frame offset so a field does not pulse in lockstep.
   * Returns whether anything is on screen, which is what keeps the frame
   * loop alive.
   */
  private drawFlipbook(
    overlay: FlipbookOverlay | null,
    terrain: Terrain,
    loopMs: number,
    dpr: number,
    tilePx: number,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): boolean {
    if (!this.overlayActive(overlay) || tilePx < DETAIL_MIN_PX) return false;

    const { ctx } = this;
    const size = tilePx / dpr; // the tile box in CSS px, like drawCell
    const frames = overlay!.frames;
    const step = Math.floor(((performance.now() % loopMs) / loopMs) * frames);
    let drawn = 0;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const row of this.rows) {
      if (row.py > viewMaxY) break; // rows come in screen order
      if (row.py + CELL_W < viewMinY) continue;
      for (const region of row.cells) {
        const px = row.baseX + region.x * CELL_W;
        if (px + CELL_W < viewMinX) continue;
        if (px > viewMaxX) break;
        if (region.terrain !== terrain) continue;
        // Per-hex frame offset so a field does not pulse in lockstep.
        const phase =
          (((region.x * 73856093) ^ (region.y * 19349663)) >>> 0) % frames;
        const sprite = overlay!.bitmap(tilePx, (step + phase) % frames);
        ctx.drawImage(
          sprite,
          this.offsetX + px * this.scale,
          this.offsetY + row.py * this.scale,
          size,
          size,
        );
        drawn++;
      }
    }
    return drawn > 0;
  }

  /** The chart's animations, drawn as ink strokes; true while any is on screen. */
  private drawInkMotion(
    dpr: number,
    tilePx: number,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): boolean {
    if (this.style !== 'chart' || !this.showWhirls) return false;
    const { ctx } = this;
    const now = performance.now();
    let drawn = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const row of this.rows) {
      if (row.py > viewMaxY) break; // rows come in screen order
      if (row.py + CELL_W < viewMinY) continue;
      for (const region of row.cells) {
        const px = row.baseX + region.x * CELL_W;
        if (px + CELL_W < viewMinX) continue;
        if (px > viewMaxX) break;
        const { terrain } = region;
        if (terrain !== 'mahlstrom' && terrain !== 'volcanoActive') continue;
        const loop = terrain === 'mahlstrom' ? WHIRL_LOOP_MS : VOLCANO_LOOP_MS;
        // per-hex offset so a field does not move in lockstep
        const offset =
          (((region.x * 73856093) ^ (region.y * 19349663)) >>> 0) % 97;
        drawChartMotion(
          ctx,
          terrain,
          this.offsetX + px * this.scale,
          this.offsetY + row.py * this.scale,
          tilePx / dpr,
          (now / (1.5 * loop) + offset / 97) % 1,
        );
        drawn = true;
      }
    }
    return drawn;
  }

  private overlayFrame: number | null = null;
  private lastOverlayDraw = 0;

  /** Runs the ~30 fps redraw while an overlay is visible, stops otherwise. */
  private ensureOverlayAnim(active: boolean): void {
    if (active) {
      if (this.overlayFrame !== null) return;
      const step = (now: number): void => {
        this.overlayFrame = null;
        if (now - this.lastOverlayDraw >= WHIRL_MIN_FRAME_MS) {
          this.lastOverlayDraw = now;
          this.draw(); // re-arms the loop while the overlay is still there
        } else {
          this.overlayFrame = requestAnimationFrame(step);
        }
      };
      this.overlayFrame = requestAnimationFrame(step);
    } else if (this.overlayFrame !== null) {
      cancelAnimationFrame(this.overlayFrame);
      this.overlayFrame = null;
    }
  }

  /** One region tile, in device pixels, over the whole tile box (spill included). */
  private drawCell(
    sprites: TerrainSprites | null,
    region: Region,
    px: number,
    py: number,
    tilePx: number,
    dpr: number,
  ): void {
    const { ctx } = this;
    const size = tilePx / dpr; // the same box in CSS px
    const sx = this.offsetX + px * this.scale;
    const sy = this.offsetY + py * this.scale;
    if (this.style === 'chart') {
      this.drawChartCell(ctx, region, sx, sy, size, tilePx);
      return;
    }
    // Tiefsee dunkel, Küstengewässer im Teal-Ton — siehe oceanShade.
    const shade = this.oceanShade(region);
    let sprite = sprites?.bitmap(this.tileTerrain(region.terrain), tilePx);
    if (shade === 'deep' && sprites)
      sprite = sprites.deepOcean(tilePx) ?? sprite;
    else if (shade === 'coast' && sprites)
      sprite = sprites.coastalOcean(tilePx) ?? sprite;
    if (sprite) {
      ctx.drawImage(sprite, sx, sy, size, size);
      return;
    }
    // No sprite for this terrain: a hexagon in its own box. A square would sit
    // on a 64x48 grid and read as overlapping cubes.
    ctx.fillStyle = this.cellColor(region);
    this.hexPath(sx, sy, size / CELL_W);
    ctx.fill();
  }

  /** Sprites off and zoomed in: hexes straight onto the canvas, one path each. */
  private drawFlatHexes(
    tilePx: number,
    dpr: number,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    // CSS px per world px (tilePx is a device-px hex), drawn under the dpr
    // transform like every other path here.
    const k = tilePx / CELL_W / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 0.6;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = this.theme.grid;
    for (const row of this.rows) {
      if (row.py > viewMaxY) break;
      if (row.py + CELL_W < viewMinY) continue;
      for (const region of row.cells) {
        const px = row.baseX + region.x * CELL_W;
        if (px + CELL_W < viewMinX) continue;
        if (px > viewMaxX) break;
        ctx.fillStyle = this.cellColor(region);
        this.tilePath(
          this.offsetX + px * this.scale,
          this.offsetY + row.py * this.scale,
          k,
        );
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  /**
   * One hexagon in the cell box at (sx, sy), scaled by k. Flat fills use the
   * art hexagon (HEX_VERTICES) like everything else: it tiles the 64x48 grid
   * exactly — neighbours share each edge — so its strokes form one grid, and
   * the coastline (also on the art hexagon) sits on those same edges.
   */
  private tilePath(sx: number, sy: number, k: number): void {
    const { ctx } = this;
    const [first, ...rest] = HEX_VERTICES;
    ctx.beginPath();
    ctx.moveTo(sx + first![0] * k, sy + first![1] * k);
    for (const [dx, dy] of rest) ctx.lineTo(sx + dx * k, sy + dy * k);
    ctx.closePath();
  }

  /** One hexagon at screen position (sx, sy), scaled by k (device px per world px). */
  private hexPath(sx: number, sy: number, k: number): void {
    const { ctx } = this;
    const [first, ...rest] = HEX_VERTICES;
    ctx.beginPath();
    ctx.moveTo(sx + first![0] * k, sy + first![1] * k);
    for (const [dx, dy] of rest) ctx.lineTo(sx + dx * k, sy + dy * k);
    ctx.closePath();
  }

  private drawChunks(
    sprites: TerrainSprites | null,
    dpr: number,
    tilePx: number,
    detailed: boolean,
    viewMinX: number,
    viewMinY: number,
    viewMaxX: number,
    viewMaxY: number,
  ): void {
    const { ctx } = this;
    const bucket = pickBucket(tilePx);
    const shape = chunkShape(bucket);

    // The top of the screen is the largest hex y, so chunk blocks are visited
    // top to bottom and left to right: a chunk lower or further right on the
    // screen overpaints the spill of the chunk above it, which is exactly the
    // order single hexes would have been drawn in.
    const { top: yTop, bottom: yBottom } = visibleRowBounds(
      viewMinY,
      viewMaxY,
      this.style === 'chart' ? CHART_PAD : 0,
    );
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    for (
      let cy = Math.floor(yTop / shape.rows);
      cy >= Math.floor(yBottom / shape.rows);
      cy--
    ) {
      const cells: Region[] = [];
      for (
        let y = cy * shape.rows + shape.rows - 1;
        y >= cy * shape.rows;
        y--
      ) {
        const row = this.rowIndex.get(y);
        if (row) for (const region of row) cells.push(region);
      }
      if (cells.length === 0) continue;

      const columns = new Map<number, Region[]>();
      for (const region of cells) {
        const cx = Math.floor(region.x / shape.cols);
        const column = columns.get(cx);
        if (column) column.push(region);
        else columns.set(cx, [region]);
      }

      const colSpan = shape.cols * CELL_W;
      const bandMinY = cy * shape.rows;
      const bandMaxY = bandMinY + shape.rows - 1;
      for (const cx of [...columns.keys()].sort((a, b) => a - b)) {
        const column = columns.get(cx)!;

        // Cull before baking: the band covers every hex column of these rows, and
        // baking a band that is off screen is what makes a pan re-bake the map.
        const blockMinX = cx * colSpan + bandMinY * (CELL_W / 2);
        const blockMaxX =
          (cx + 1) * colSpan - CELL_W + bandMaxY * (CELL_W / 2) + CELL_W;
        if (blockMaxX < viewMinX || blockMinX > viewMaxX) continue;

        const chunk = this.bakeChunk(column, cx, cy, sprites, detailed, bucket);
        if (!chunk) {
          for (const region of column) {
            this.drawCell(
              sprites,
              region,
              region.x * CELL_W + region.y * (CELL_W / 2),
              -region.y * ROW_STEP_Y,
              tilePx,
              dpr,
            );
          }
          continue;
        }
        if (chunk.maxPx < viewMinX || chunk.minPx > viewMaxX) continue;
        ctx.drawImage(
          chunk.canvas,
          this.offsetX + chunk.minPx * this.scale,
          this.offsetY + chunk.minPy * this.scale,
          (chunk.maxPx - chunk.minPx) * this.scale,
          (chunk.maxPy - chunk.minPy) * this.scale,
        );
      }
    }
  }

  /**
   * Bake one block of hexes into its own canvas at the bucket size, or return
   * the cached one. The canvas covers the tiles including their 16 px spill onto
   * the row below, so showing it is one scaled blit and the overlap order is the
   * same as drawing the hexes one by one. Keyed by bucket, so panning reuses it
   * and only a zoom into another bucket costs a re-bake.
   */
  private bakeChunk(
    cells: Region[],
    cx: number,
    cy: number,
    sprites: TerrainSprites | null,
    detailed: boolean,
    bucket: number,
  ): Chunk | undefined {
    const chart = this.style === 'chart' && detailed;
    const tiles = sprites !== null && detailed;
    // The mahlstrom/volcanoActive bake depends on whether an animated overlay
    // is on (calm base tile vs static tile), so the toggle is part of the key.
    const anim =
      this.overlayActive(this.whirl) || this.overlayActive(this.volcano);
    const key = `${this.plane}:${tiles ? 'tiles' : 'flat'}:${anim ? 'anim' : 'still'}:${bucket}:${cx}:${cy}`;
    const cached = this.chunks.get(key);
    if (cached) return cached;

    let minPx = Infinity;
    let minPy = Infinity;
    let maxPx = -Infinity;
    let maxPy = -Infinity;
    for (const region of cells) {
      const px = region.x * CELL_W + region.y * (CELL_W / 2);
      const py = -region.y * ROW_STEP_Y;
      if (px < minPx) minPx = px;
      if (py < minPy) minPy = py;
      if (px > maxPx) maxPx = px;
      if (py > maxPy) maxPy = py;
    }
    maxPx += CELL_W;
    maxPy += CELL_W;
    if (chart) {
      minPx -= CHART_PAD;
      minPy -= CHART_PAD;
      maxPx += CHART_PAD;
      maxPy += CHART_PAD;
    }

    const k = bucket / CELL_W; // world px -> baked canvas px
    const width = Math.max(1, Math.ceil((maxPx - minPx) * k));
    const height = Math.max(1, Math.ceil((maxPy - minPy) * k));
    if (width * height > CHUNK_MAX_AREA) return undefined;

    const canvas = createCanvas(width, height);
    const bctx = canvas?.getContext('2d');
    if (!canvas || !bctx) return undefined;

    if (chart) {
      for (const region of cells) {
        const px = (region.x * CELL_W + region.y * (CELL_W / 2) - minPx) * k;
        const py = (-region.y * ROW_STEP_Y - minPy) * k;
        this.drawChartCell(bctx, region, px, py, bucket, bucket);
      }
    } else if (tiles && sprites) {
      for (const region of cells) {
        const px = (region.x * CELL_W + region.y * (CELL_W / 2) - minPx) * k;
        const py = (-region.y * ROW_STEP_Y - minPy) * k;
        const shade = this.oceanShade(region);
        let sprite = sprites.bitmap(this.tileTerrain(region.terrain), bucket);
        if (shade === 'deep' && sprites)
          sprite = sprites.deepOcean(bucket) ?? sprite;
        else if (shade === 'coast' && sprites)
          sprite = sprites.coastalOcean(bucket) ?? sprite;
        if (sprite) {
          bctx.drawImage(sprite, px, py, bucket, bucket);
          continue;
        }
        // Terrain without a tile (an unmapped name): a coloured hexagon. A
        // fillRect here would sit on the 64x48 grid as an overlapping square.
        bctx.fillStyle = this.cellColor(region);
        bctx.beginPath();
        bctx.moveTo(px, py);
        for (const [dx, dy] of HEX_VERTICES.slice(1))
          bctx.lineTo(px + dx * k, py + dy * k);
        bctx.closePath();
        bctx.fill();
      }
    } else {
      // Flat bake: one path per hex. Chrome builds paths with many subpaths
      // quadratically, so nothing here is batched into a single path.
      bctx.lineWidth = Math.max(0.6, k);
      bctx.strokeStyle = this.theme.grid;
      for (const region of cells) {
        const px = (region.x * CELL_W + region.y * (CELL_W / 2) - minPx) * k;
        const py = (-region.y * ROW_STEP_Y - minPy) * k;
        bctx.fillStyle = this.cellColor(region);
        bctx.beginPath();
        const [first, ...rest] = HEX_VERTICES;
        bctx.moveTo(px + first![0] * k, py + first![1] * k);
        for (const [dx, dy] of rest) bctx.lineTo(px + dx * k, py + dy * k);
        bctx.closePath();
        bctx.fill();
        bctx.stroke();
      }
    }

    const chunk: Chunk = { canvas, minPx, minPy, maxPx, maxPy };
    if (this.chunks.size >= CHUNK_CACHE_LIMIT) this.chunks.clear();
    this.chunks.set(key, chunk);
    return chunk;
  }

  /**
   * Island names, drawn in screen space so their size is independent of zoom.
   * Unlike csmapfx (one fixed, zoom-scaled font for all islands, map.cpp),
   * portolan sizes each label after its island: 10 px minimum, up to 24 px
   * for large landmasses, +2 px for the island the pointer is on.
   */
  private drawIslandNames(dpr: number): void {
    if (!this.showIslands || this.islands.labels.length === 0) return;
    const { ctx, canvas } = this;
    const cw = canvas.clientWidth || 1;
    const ch = canvas.clientHeight || 1;

    // screen space for constant-size text — and back, so the route that
    // follows still draws in world coordinates
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const highlighted = this.showHighlight ? this.highlightId() : undefined;
    const theme = this.theme.island;
    let drawn = 0;
    // With the region names on the map, an island's name moves beside it.
    const banners = this.showRegionNames && this.scale >= LABEL_SCALE;
    for (const label of this.islands.labels) {
      if (banners) {
        if (this.drawIslandBanner(label) && ++drawn >= MAX_ISLAND_LABELS) break;
        continue;
      }
      const sx = this.offsetX + label.x * this.scale;
      const sy = this.offsetY + label.y * this.scale;
      if (sx < 0 || sx > cw || sy < 0 || sy > ch) continue;

      const w = label.width * this.scale;
      const h = label.height * this.scale;
      const warm = label.landmass === highlighted;
      const size =
        Math.max(10, Math.min(24, Math.min(w, h) / 6)) + (warm ? 2 : 0);
      ctx.font = `${theme.face} ${size * theme.size}px ${theme.font}`;

      ctx.lineWidth = Math.max(2, size / 5);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = theme.halo;
      ctx.strokeText(label.name, sx, sy);
      ctx.fillStyle = warm ? theme.warm : theme.ink;
      ctx.fillText(label.name, sx, sy);
      if (++drawn >= MAX_ISLAND_LABELS) break;
    }
    ctx.restore();
  }

  private drawIslandBanner(label: IslandLabel): boolean {
    const { ctx, canvas, scale } = this;
    const cw = canvas.clientWidth || 1;
    const ch = canvas.clientHeight || 1;
    // nothing to do for an island far off the screen
    const reach = 200;
    const sx = this.offsetX + label.x * scale;
    const sy = this.offsetY + label.y * scale;
    const halfW = (label.width * scale) / 2 + reach;
    const halfH = (label.height * scale) / 2 + reach;
    if (sx + halfW < 0 || sx - halfW > cw) return false;
    if (sy + halfH < 0 || sy - halfH > ch) return false;

    const size = 17;
    const theme = this.theme.island;
    ctx.font = `${theme.face} ${size}px ${theme.font}`;
    const { width, height } = bannerSize(
      ctx.measureText(label.name).width,
      size,
    );
    const { landmassOf, landmasses } = this.islands;
    const spot = placeBanner(
      landmasses[label.landmass]!.cells,
      width / scale,
      height / scale,
      (x, y) => landmassOf.has(cellId(x, y)),
      {
        x: -this.offsetX / scale,
        y: -this.offsetY / scale,
        width: cw / scale,
        height: ch / scale,
      },
    );
    if (!spot) return false;
    drawBanner(
      ctx,
      this.theme.banner,
      label.name,
      this.offsetX + spot.x * scale,
      this.offsetY + spot.y * scale,
      size,
    );
    return true;
  }

  private selectedRegion: Region | null = null;
  private hoverId: number | undefined = undefined;
  /** the ocean region under the pointer: only there does the sea show coordinates */
  private hoverSea: Region | null = null;

  /** the Taschenrechner route drawn over the map; null hides it */
  private route: Route | null = null;

  /** fired with every route change; a route without a step does not count */
  onRouteChange: ((drawn: boolean) => void) | null = null;

  get hasRoute(): boolean {
    return (this.route?.steps.length ?? 0) > 0;
  }

  /** set or clear the route overlay (from the prompt box); repaints at once */
  setRoute(route: Route | null): void {
    this.route = route;
    this.onRouteChange?.(this.hasRoute);
    this.draw();
  }

  /** the auto-navigation path drawn over the map; null hides it */
  private path: HexPos[] | null = null;

  /** which kind of route the current path is — its colour follows */
  private pathMode: RouteMode = 'land';

  /** set or clear the auto-navigation path (from a search hit); repaints */
  setPath(cells: HexPos[] | null, mode: RouteMode = 'land'): void {
    this.path = cells;
    this.pathMode = mode;
    this.draw();
  }

  /**
   * The hover preview (Shift held, pointer over a region): the same line as
   * the committed path but dashed and pin-less, drawn on top of it. Null
   * clears — the committed path is untouched by all of this.
   */
  private preview: {
    cells: HexPos[];
    mode: RouteMode;
    blocked: HexPos | null;
  } | null = null;

  /** `blocked` marks where a partial (no-route) preview ends — a red ✕. */
  setPreview(
    cells: HexPos[] | null,
    mode: RouteMode = 'land',
    blocked: HexPos | null = null,
  ): void {
    this.preview = cells ? { cells, mode, blocked } : null;
    if (cells) this.ghost = null; // a fresh sketch supersedes the pinned failure
    this.draw();
  }

  /**
   * Pinned failure marker: the partial path a Shift+click got as far as when
   * no route exists. Drawn like the dashed preview (red ✕ at its end) but
   * pinned — it survives hover, key state and mouse leave until the next
   * decision or a fresh preview supersedes it.
   */
  private ghost: {
    cells: HexPos[];
    mode: RouteMode;
    blocked: HexPos;
  } | null = null;

  setGhost(cells: HexPos[], mode: RouteMode, blocked: HexPos): void {
    this.ghost = { cells, mode, blocked };
    this.draw();
  }

  clearGhost(): void {
    if (!this.ghost) return;
    this.ghost = null;
    this.draw();
  }

  /**
   * Pointer feedback while the hovered target has no route: the cursor
   * becomes a red ✕ (with the platform's not-allowed as the fallback).
   */
  setBlockedCursor(on: boolean): void {
    this.canvas.style.cursor = on
      ? "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'><path d='M5 5 L15 15 M15 5 L5 15' stroke='%23ff6257' stroke-width='3.5' stroke-linecap='round'/></svg>\") 10 10, not-allowed"
      : '';
  }

  /**
   * Cursor affordance for the overlay tools: hovering a selected disk zone's
   * resize handle shows ew-resize, hovering a zone's centre cell or a pin
   * shows grab, dragging a move shows grabbing, everything else the default —
   * a zone body draws a new zone on drag, it does not grab. A disk draw in
   * progress keeps the default — it draws, it does not grab. Browse mode
   * returns early: its cursor (the route ✕) belongs to setBlockedCursor.
   */
  private updateOverlayCursor(clientX: number, clientY: number): void {
    // the route tool keeps the browse cursors (and their blocked ✕)
    if (this.activeOverlay === 'none' || this.activeOverlay === 'route') return;
    if (this.zoneResize !== null) {
      this.canvas.style.cursor = 'ew-resize';
      return;
    }
    if (this.zoneDraw !== null) return;
    if (this.pinMove !== null || this.zoneMove !== null) {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (
      this.activeOverlay === 'zone' &&
      this.zoneResizeHandleHit(clientX, clientY) !== null
    ) {
      this.canvas.style.cursor = 'ew-resize';
      return;
    }
    const { x, y } = this.worldCell(clientX, clientY);
    const onTarget =
      (this.activeOverlay === 'zone' && this.zoneCenterAtCell(x, y) !== null) ||
      (this.activeOverlay === 'pin' && this.pinAtCell(x, y) !== null);
    this.canvas.style.cursor = onTarget ? 'grab' : '';
  }

  /** add the land under the pointer to the island tool's stroke */
  private strokeIsland({ x, y }: { x: number; y: number }): void {
    const region = this.byCell.get(this.keyOf(x, y));
    const key = this.keyOf(x, y);
    if (!region || this.islandStroke?.has(key)) return;
    if (!this.islands.landmassOf.has(cellId(x, y))) return;
    this.islandStroke?.set(key, region);
    this.draw();
  }

  /** terrain at a cell, or undefined when no region sits there */
  terrainAt(x: number, y: number): Terrain | undefined {
    return this.byCell.get(this.keyOf(x, y))?.terrain;
  }

  /** Hex outlines grouped by terrain, in world coordinates, so pan and zoom are
   * just a transform change instead of a rebuild. */

  /** landmasses and `Insel` labels of the current plane, computed once per plane */
  private islands: IslandMap = resolveIslands([]);

  /** coastline of a highlighted landmass, built on first use */
  private highlights = new Map<number, Path2D>();

  /** the pointer wins; a click keeps its island marked while the pointer is elsewhere */
  private highlightId(): number | undefined {
    // the island tool works on the selected island: keep that one marked
    const keep = this.activeOverlay === 'island' && this.selectedRegion;
    if (!keep && this.hoverId !== undefined) return this.hoverId;
    const selected = this.selectedRegion;
    return selected
      ? this.islands.landmassOf.get(cellId(selected.x, selected.y))
      : undefined;
  }

  private highlightShape(id: number): Path2D | undefined {
    const cached = this.highlights.get(id);
    if (cached) return cached;

    const landmass = this.islands.landmasses[id];
    if (!landmass) return undefined;

    const sameIsland = (x: number, y: number): boolean =>
      this.islands.landmassOf.get(cellId(x, y)) === id;

    const edge = new Path2D();
    for (const [x1, y1, x2, y2] of landmassEdges(landmass.cells, sameIsland)) {
      edge.moveTo(x1, y1);
      edge.lineTo(x2, y2);
    }

    if (this.highlights.size >= HIGHLIGHT_CACHE) this.highlights.clear();
    this.highlights.set(id, edge);
    return edge;
  }

  private drawHighlight(): void {
    const id = this.highlightId();
    if (id === undefined) return;
    const edge = this.highlightShape(id);
    if (!edge) return;

    const { ctx } = this;
    ctx.lineWidth = 2.5 / this.scale;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = this.theme.highlight;
    ctx.stroke(edge);
  }

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.stopAnim();
    const next = Math.min(
      MAX_SCALE,
      Math.max(MIN_SCALE, wheelScale(this.scale, e)),
    );
    const rect = this.canvas.getBoundingClientRect();
    const cx = e.clientX - rect.left;
    const cy = e.clientY - rect.top;
    const wx = (cx - this.offsetX) / this.scale;
    const wy = (cy - this.offsetY) / this.scale;
    this.scale = next;
    this.offsetX = cx - wx * next;
    this.offsetY = cy - wy * next;
    this.draw();
    this.notifyView();
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.stopAnim();
    this.dragging = true;
    this.dragged = false;
    this.contextMenuPending = false;
    this.contextMenuReleaseHandled = false;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.canvas.setPointerCapture(e.pointerId);
    if (e.button === 0 && this.activeOverlay === 'zone') {
      // zone tool: press on the selected disk zone's resize handle (the dot
      // on its east rim) arms a resize; press on a zone's centre cell (its
      // Kern-Hex) selects it and arms a move; press on a zone's body selects
      // it and arms a draw, so a drag lays a new zone over the old one and
      // the click alone stays a selection; press on open map arms a disk draw
      // (centre = pressed cell, radius grows with the drag). Panning stays
      // out of the mode — Esc leaves it.
      const { x, y } = this.worldCell(e.clientX, e.clientY);
      const resizeId = this.zoneResizeHandleHit(e.clientX, e.clientY);
      if (resizeId !== null) {
        // The cancel keeps the caption field focused while the resize runs.
        e.preventDefault();
        const zone = this.userZones.find((z) => z.id === resizeId);
        if (zone !== undefined && zone.shape.kind === 'disk') {
          this.zoneResize = { id: resizeId, radius: zone.shape.radius };
        }
        this.updateOverlayCursor(e.clientX, e.clientY);
        this.draw();
        return;
      }
      const hit = this.zoneAtCell(x, y);
      if (hit) {
        // The cancel keeps the browser's mousedown focus shift from blurring
        // the caption field the selection focuses (ZonePinPanel.tsx onZoneSelect), the
        // pin branch's trick for the same reason.
        e.preventDefault();
        // selectZone fires onZoneSelect, so the panel's row and the caption
        // field follow the click, not just the map's outline
        this.selectZone(hit.id);
        const c = zoneCenter(hit);
        if (c.x === x && c.y === y) {
          this.zoneMove = { id: hit.id, dx: 0, dy: 0 };
        } else {
          this.zoneDraw = { center: { x, y }, radius: 0 };
          this.zoneDrawOnZone = true;
        }
      } else {
        this.zoneDraw = { center: { x, y }, radius: 0 };
        this.zoneDrawOnZone = false;
      }
      this.zoneAnchor = { x, y };
      this.updateOverlayCursor(e.clientX, e.clientY);
      this.draw();
    } else if (e.button === 0 && this.activeOverlay === 'pin') {
      // pin tool: press on a pin selects it and arms a move; press on open
      // map places a pin on the pressed cell and arms a move on it, so a
      // drag right after the click adjusts the spot. Panning stays out of
      // the mode. Esc leaves it.
      // The cancel keeps the browser's mousedown focus shift from blurring
      // the caption field a fresh pin focuses (ZonePinPanel.tsx onPinSelect).
      e.preventDefault();
      const { x, y } = this.worldCell(e.clientX, e.clientY);
      const hit = this.pinAtCell(x, y);
      if (hit) {
        // selectPin fires onPinSelect, so the panel's row and the caption
        // field follow the click, not just the map's ring
        this.selectPin(hit.id);
        this.pinMove = { id: hit.id, dx: 0, dy: 0 };
      } else {
        const placed = this.addPin(x, y); // addPin selects the new pin too
        this.pinMove = { id: placed.id, dx: 0, dy: 0 };
      }
      this.pinAnchor = { x, y };
      this.updateOverlayCursor(e.clientX, e.clientY);
      this.draw();
    } else if (e.button === 0 && this.activeOverlay === 'island') {
      e.preventDefault();
      this.islandStroke = new Map();
      this.strokeIsland(this.worldCell(e.clientX, e.clientY));
    } else if (e.button === 0 && this.activeOverlay === 'area') {
      e.preventDefault();
      const { x, y } = this.worldCell(e.clientX, e.clientY);
      if (e.shiftKey) this.startLasso(e.clientX, e.clientY);
      else this.pressTerritory(x, y);
    } else if (e.button === 0 && this.activeOverlay === 'select') {
      // selection tool (§14): the press toggles the hex; the drag then
      // paints in the direction the first hex decided (selected → erase,
      // unselected → add). The gesture arms even on empty map — the
      // direction is decided by the first region the drag touches.
      e.preventDefault();
      const { x, y } = this.worldCell(e.clientX, e.clientY);
      if (this.byCell.has(this.keyOf(x, y))) {
        const key = selectionKey(x, y, this.plane);
        const add = !this.selection.has(key);
        this.selection = paintCell(this.selection, x, y, this.plane, add);
        this.selectionDrag = { add, lastKey: key };
        this.draw();
        this.notifySelection();
      } else {
        this.selectionDrag = { add: null, lastKey: '' };
      }
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.activeOverlay !== 'none') {
      const { x, y } = this.worldCell(e.clientX, e.clientY);
      this.updateOverlayCursor(e.clientX, e.clientY);
      const resize = this.zoneResize;
      if (resize !== null) {
        const zone = this.userZones.find((z) => z.id === resize.id);
        if (zone !== undefined && zone.shape.kind === 'disk') {
          resize.radius = clampZoneRadius(
            hexDistance([zone.shape.center.x, zone.shape.center.y], [x, y]),
          );
          this.draw();
        }
        return;
      }
      if (this.zoneDraw) {
        this.zoneDraw.radius = clampZoneRadius(
          hexDistance([this.zoneDraw.center.x, this.zoneDraw.center.y], [x, y]),
        );
        this.draw();
        return;
      }
      if (this.zoneMove && this.zoneAnchor) {
        this.zoneMove.dx = x - this.zoneAnchor.x;
        this.zoneMove.dy = y - this.zoneAnchor.y;
        this.draw();
        return;
      }
      if (this.pinMove && this.pinAnchor) {
        this.pinMove.dx = x - this.pinAnchor.x;
        this.pinMove.dy = y - this.pinAnchor.y;
        this.draw();
        return;
      }
      if (this.islandStroke) {
        this.strokeIsland({ x, y });
        return;
      }
      if (this.lasso) {
        this.lasso.points.push(this.toWorld(e.clientX, e.clientY));
        this.draw();
        return;
      }
      if (this.territoryDrag) {
        this.dragTerritory(x, y);
        return;
      }
      if (this.selectionDrag) {
        const key = selectionKey(x, y, this.plane);
        if (
          key !== this.selectionDrag.lastKey &&
          this.byCell.has(this.keyOf(x, y))
        ) {
          this.selectionDrag.lastKey = key;
          // the first region decides the direction, like the press does
          if (this.selectionDrag.add === null)
            this.selectionDrag.add = !this.selection.has(key);
          this.selection = paintCell(
            this.selection,
            x,
            y,
            this.plane,
            this.selectionDrag.add,
          );
          this.draw();
          this.notifySelection();
        }
        return;
      }
    }
    if (this.dragging) {
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      if (Math.abs(dx) + Math.abs(dy) > 2) this.dragged = true;
      // pan feedback: the browse cursor confirms the gesture once the pan has
      // actually started (past the 2 px threshold, not on a plain click).
      // Overlay modes keep their own cursor — their right-drag pan is the
      // secondary gesture there.
      if (this.dragged && this.activeOverlay === 'none')
        this.canvas.style.cursor = 'grabbing';
      this.offsetX += dx;
      this.offsetY += dy;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    }

    const { x, y } = this.worldCell(e.clientX, e.clientY);
    const id = this.islands.landmassOf.get(cellId(x, y));
    const islandChanged = id !== this.hoverId;
    this.hoverId = id;
    const region = this.byCell.get(this.keyOf(x, y)) ?? null;
    if (this.onHover) this.onHover(region, { x, y });
    const sea = region && hidesCoords(region) ? region : null;
    const seaLabelChanged =
      sea !== this.hoverSea && this.showCoords && this.scale >= LABEL_SCALE;
    this.hoverSea = sea;
    // redraw on pan, when the pointer moves onto or off another island, and
    // when the coordinates shown on the sea move with it
    if (
      (islandChanged && this.showHighlight) ||
      seaLabelChanged ||
      this.dragging
    )
      this.draw();
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    const contextMenuPending = this.contextMenuPending;
    this.contextMenuPending = false;
    this.dragging = false;
    this.canvas.releasePointerCapture(e.pointerId);
    this.territoryDrag = null;
    const stroke = this.islandStroke;
    this.islandStroke = null;
    // the route tool pans and picks like browse mode; only its click differs
    if (this.activeOverlay !== 'none' && this.activeOverlay !== 'route') {
      if (contextMenuPending && e.button === 2 && !this.dragged) {
        this.contextMenuReleaseHandled = true;
        this.onToolExit?.();
        return;
      }
      // the overlay tools own the whole gesture: the zone tool commits its
      // resize, draw or move drag, the pin tool its move drag, a right-drag
      // just panned the map
      if (this.lasso) {
        this.commitLasso();
        return;
      }
      const resize = this.zoneResize;
      if (resize !== null) {
        this.zoneResize = null;
        this.commitZoneResize(resize.id, resize.radius);
        this.draw();
      } else if (this.zoneDraw) {
        const { center, radius } = this.zoneDraw;
        const onZone = this.zoneDrawOnZone;
        this.zoneDraw = null;
        this.zoneDrawOnZone = false;
        this.zoneAnchor = null;
        // a draw that grew commits; a draw started on a zone body that never
        // grew stays the selection of the zone it pressed, while a draw from
        // open map commits even at radius 0 (the click that draws one hex)
        if (radius > 0 || !onZone) this.addZone(center, radius);
        else this.draw();
      } else if (this.zoneMove) {
        const move = this.zoneMove;
        this.zoneMove = null;
        this.zoneAnchor = null;
        if (move.dx !== 0 || move.dy !== 0)
          this.commitZoneMove(move.id, move.dx, move.dy);
        this.draw();
      } else if (this.pinMove) {
        const move = this.pinMove;
        this.pinMove = null;
        this.pinAnchor = null;
        if (move.dx !== 0 || move.dy !== 0)
          this.commitPinMove(move.id, move.dx, move.dy);
        this.draw();
      } else if (stroke) {
        if (stroke.size > 0)
          this.onIslandStroke?.([...stroke.values()], e.shiftKey);
        this.draw();
      } else if (this.selectionDrag) {
        this.selectionDrag = null;
      } else {
        this.zoneAnchor = null;
        this.pinAnchor = null;
        // ein Drag ohne Werkzeug-Geste (rechte Maustaste) hat die Karte verschoben
        if (this.dragged) this.notifyView();
      }
      // after the release the cursor follows the hover again: grab when the
      // pointer rests on the zone/pin, default on open map
      this.updateOverlayCursor(e.clientX, e.clientY);
      return;
    }
    if (this.dragged) {
      this.notifyView();
      // the pan is over: the cursor returns to the default; a blocked ✕
      // returns with the next hover preview
      this.canvas.style.cursor = '';
      return;
    }
    if (this.activeOverlay === 'route') {
      if (contextMenuPending && e.button === 2) {
        this.contextMenuReleaseHandled = true;
        this.onToolExit?.();
      }
      if (e.button !== 0) return;
      const target = this.pick(e.clientX, e.clientY);
      if (target && !e.shiftKey) {
        this.onRouteClick?.(target);
        return;
      }
    }
    if (contextMenuPending && e.button === 2) {
      // The contextmenu event can arrive on mousedown, before a drag is
      // known. Open the deferred menu only for an unmoved right click.
      const region = this.pick(e.clientX, e.clientY);
      if (region && this.onContextPick) {
        this.contextMenuReleaseHandled = true;
        this.onContextPick(region, e.clientX, e.clientY);
      }
      return;
    }
    // nur der Linksklick selektiert — Rechtsklick gehört dem Kontextmenü
    // (csmapfx: die rechte Maustaste popuppt, selektiert nie)
    if (e.button !== 0) return;
    const picked = this.pick(e.clientX, e.clientY);
    const current = this.selectedRegion;
    // Shift+click: route from the chain's start to the clicked region — the
    // selection stays where it is, so the detail panel and the route anchor
    // do not move. Clicking the selected region itself is allowed and means
    // "close the loop": the segment back to the selection is appended to the
    // line instead of lifting the selection
    if (e.shiftKey && picked && this.onShiftCommit?.(picked)) return;
    // Klick auf die schon ausgewählte Region hebt die Selektion wieder auf.
    this.selectedRegion =
      picked &&
      current &&
      current.plane === picked.plane &&
      current.x === picked.x &&
      current.y === picked.y
        ? null
        : picked;
    if (this.onSelect) this.onSelect(this.selectedRegion);
    this.draw();
  };

  /**
   * Rechtsklick: die Region unter dem Cursor picken und der App überlassen.
   * Ohne Region bleibt das native Menü (csmapfx: kein Popup, kein Schlucken);
   * mit Region wird es unterdrückt und `onContextPick` gefeuert.
   */
  private readonly onContextMenu = (e: MouseEvent): void => {
    // Ein Rechts-Drag ist Pan, kein Kontextmenü. `dragged` bleibt nach
    // pointerup gesetzt, bis der nächste Pointerdown es zurücksetzt.
    // Der zweite Zustand verhindert ein doppeltes Menü, falls der Browser
    // contextmenu erst nach pointerup auslöst.
    if (this.dragged || (this.contextMenuReleaseHandled && e.button === 2)) {
      e.preventDefault();
      return;
    }
    // Overlay-Modus: kein Kopiermenü — der Rechtsklick verlässt den Modus,
    // der Rechts-Drag verschiebt die Karte und lässt ihn an
    if (this.activeOverlay !== 'none') {
      e.preventDefault();
      if (this.dragging) this.contextMenuPending = true;
      else this.onToolExit?.();
      return;
    }
    if (!this.onContextPick) return;
    const region = this.pick(e.clientX, e.clientY);
    if (!region) return;
    e.preventDefault();
    if (this.dragging) {
      // Auf mancher Plattform kommt contextmenu schon bei mousedown. Dann
      // würde das Menü vor dem Drag sichtbar; erst beim Loslassen entscheiden.
      this.contextMenuPending = true;
      return;
    }
    this.onContextPick(region, e.clientX, e.clientY);
  };

  private worldCell(
    clientX: number,
    clientY: number,
  ): { x: number; y: number } {
    const { px, py } = this.toWorld(clientX, clientY);
    return pixelToCell(px, py);
  }
}
