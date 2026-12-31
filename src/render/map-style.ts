import {
  COASTAL_OCEAN,
  DEEP_OCEAN,
  TERRAIN_COLORS,
  type Terrain,
} from '../model.ts';

/**
 * The three looks of the map (DESIGN.md §15), pure data shared by the screen,
 * the PNG export and the legend:
 *  - `plain`   („Schlicht"): one flat colour per terrain
 *  - `classic` („Klassisch"): the csmapfx region graphics
 *  - `chart`   („Seekarte"): drawn after the old portolan charts (`chart.ts`)
 */
export const MAP_STYLES = ['plain', 'classic', 'chart'] as const;
export type MapStyle = (typeof MAP_STYLES)[number];

export function isMapStyle(value: unknown): value is MapStyle {
  return MAP_STYLES.includes(value as MapStyle);
}

/** Deep sea and coastal water get their own tone while their toggle is on. */
export type OceanShade = 'deep' | 'coast' | null;

/** Muted watercolours on paper. */
const CHART_COLORS: Record<Terrain, string> = {
  ocean: '#99b0ab',
  mahlstrom: '#99b0ab',
  plains: '#cbcb92',
  forest: '#a9b27c',
  swamp: '#aaa97f',
  desert: '#e2c58c',
  highland: '#d3b684',
  mountain: '#bda88b',
  glacier: '#e6e5d9',
  volcano: '#b79f88',
  volcanoActive: '#c48f70',
  iceberg: '#dbe1da',
  packice: '#dde2da',
  icefloe: '#ced9d3',
  firewall: '#b9583a',
  hall: '#b3a890',
  floor: '#b8ad94',
  wall: '#6d5a3e',
  fog: '#8f8470',
  fogDense: '#756b59',
  unknown: '#d9caa4',
};
const CHART_DEEP = '#74908f';
const CHART_COAST = '#b3c8c0';

/** The colour of a cell where it is drawn without tile or ink symbols. */
export function flatColor(
  style: MapStyle,
  terrain: Terrain,
  shade: OceanShade = null,
): string {
  const chart = style === 'chart';
  if (shade === 'deep') return chart ? CHART_DEEP : DEEP_OCEAN;
  if (shade === 'coast') return chart ? CHART_COAST : COASTAL_OCEAN;
  return (chart ? CHART_COLORS : TERRAIN_COLORS)[terrain];
}

/** Everything drawn on top of the terrain that has to fit its look. */
export interface StyleTheme {
  /** hex outlines of the flat cells, and of the smaller ones in the overview */
  grid: string;
  overviewGrid: string;
  region: {
    font: string;
    ink: string;
    halo: string;
    coordInk: string;
    coordHalo: string;
  };
  island: {
    /** CSS font style and weight */
    face: string;
    font: string;
    /** factor on the size that follows from the island */
    size: number;
    ink: string;
    /** the island under the pointer */
    warm: string;
    halo: string;
  };
  /** coastline of the marked island */
  highlight: string;
  /** how a shore where big ships can land is marked in the water before it */
  landing:
    | { kind: 'dashed'; color: string; width: number }
    | { kind: 'beach'; sand: string };
  /** coordinate ruler and the cartouche of the PNG */
  frame: { paper: string; ink: string; accent: string; font: string };
  /** the ribbon with an island's name */
  banner: { paper: string; ink: string; accent: string };
  /** harbor, lighthouse and ships: coloured icons or drawn in ink */
  signs: 'icons' | 'ink';
  /** the ×N beside a convoy */
  badge: { font: string; ink: string; halo: string };
  lighthouse: { fill: string; line: string; width: number; dash: number[] };
}

/** The face of the interface and of the modern styles, embedded (fonts.ts). */
export const UI_FONT = 'Roboto, system-ui, sans-serif';

const MODERN: StyleTheme = {
  grid: 'rgba(0,0,0,0.3)',
  overviewGrid: 'rgba(0,0,0,0.35)',
  region: {
    font: UI_FONT,
    ink: '#14161c',
    halo: 'rgba(255,252,240,0.78)',
    coordInk: 'rgba(20,22,28,0.72)',
    coordHalo: 'rgba(255,252,240,0.5)',
  },
  island: {
    face: '600',
    font: UI_FONT,
    size: 1,
    ink: '#f4ead6',
    warm: '#ffe9b8',
    halo: 'rgba(12,14,18,0.8)',
  },
  highlight: '#ffd98a',
  // the route red: shore hexes are where a route may land
  landing: { kind: 'dashed', color: '#ff6257', width: 2.5 },
  frame: {
    paper: '#1b2028',
    ink: '#e6e9ef',
    accent: '#ffd98a',
    font: UI_FONT,
  },
  // light cloth: the dark of the frame looks like a hole in the bright sea
  banner: { paper: '#fbf3df', ink: '#2b2a33', accent: '#d9982f' },
  signs: 'icons',
  badge: {
    font: `700 9px ${UI_FONT}`,
    ink: '#f5f7fa',
    halo: '#12161c',
  },
  // A neutral grey wash and a bright border, after the grey-“landmass”
  // world-map reference.
  lighthouse: {
    fill: 'rgba(158, 162, 168, 0.2)',
    line: 'rgba(255, 255, 255, 0.4)',
    width: 2,
    dash: [],
  },
};

/** The book face of the sea chart, embedded (fonts.ts). */
export const CHART_FONT = 'Alegreya, Georgia, serif';

const CHART: StyleTheme = {
  // black outlines would turn the pale sea into gravel
  grid: 'rgba(74,48,24,0.2)',
  overviewGrid: 'rgba(74,48,24,0.2)',
  region: {
    font: CHART_FONT,
    ink: '#2e1c0c',
    halo: 'rgba(240,228,198,0.85)',
    coordInk: 'rgba(20,22,28,0.72)',
    coordHalo: 'rgba(255,252,240,0.5)',
  },
  island: {
    face: 'italic 600',
    font: CHART_FONT,
    size: 1.2,
    ink: '#3a2410',
    warm: '#8f2f1c',
    halo: 'rgba(240,228,198,0.85)',
  },
  highlight: '#a5402c',
  // the old sign for a sandy shore; everywhere else the coast stays a bare line
  landing: { kind: 'beach', sand: '#ecd9a4' },
  frame: {
    paper: '#eadcb4',
    ink: '#3a2410',
    accent: '#a5402c',
    font: CHART_FONT,
  },
  banner: { paper: '#eadcb4', ink: '#3a2410', accent: '#a5402c' },
  signs: 'ink',
  badge: { font: `700 11px ${CHART_FONT}`, ink: '#3a2410', halo: '#f3e8cb' },
  // Dashed gold: a solid brown line would read as a second coast, and gold
  // shows on the sea as well as on the dark paper beyond it.
  lighthouse: {
    fill: 'rgba(255,244,214,0.12)',
    line: 'rgba(168,122,58,0.9)',
    width: 1.2,
    dash: [5, 4],
  },
};

export function styleTheme(style: MapStyle): StyleTheme {
  return style === 'chart' ? CHART : MODERN;
}
