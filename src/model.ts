/** Terrain kinds a CR region can have, plus colours for the first renderer. */
export type Terrain =
  | 'ocean'
  | 'swamp'
  | 'plains'
  | 'desert'
  | 'forest'
  | 'highland'
  | 'mountain'
  | 'glacier'
  | 'volcano'
  | 'volcanoActive'
  | 'hall'
  | 'fog'
  | 'fogDense'
  | 'iceberg'
  | 'packice'
  | 'icefloe'
  | 'wall'
  | 'floor'
  | 'firewall'
  | 'mahlstrom'
  | 'unknown';

/**
 * CR terrain names are German and written verbatim in the report.
 * Ported from csmapfx `datablock::parseTerrain` (datafile.cpp).
 */
export const TERRAIN_NAMES: Record<string, Terrain> = {
  Ozean: 'ocean',
  Sumpf: 'swamp',
  Ebene: 'plains',
  Wueste: 'desert',
  Wüste: 'desert',
  Wald: 'forest',
  Hochland: 'highland',
  Berge: 'mountain',
  Gletscher: 'glacier',
  Vulkan: 'volcano',
  'Aktiver Vulkan': 'volcanoActive',
  'Rauchender Vulkan': 'volcanoActive', // E1/E2 spelling of an active volcano
  Halle: 'hall',
  Nebel: 'fog', // csmapfx exports unexplored regions as fog on their own plane
  'Dichter Nebel': 'fogDense',
  Unbekannt: 'unknown',
  Eisberg: 'iceberg',
  Packeis: 'packice',
  Eisscholle: 'icefloe',
  Wand: 'wall',
  Gang: 'floor',
  Feuerwand: 'firewall',
  Mahlstrom: 'mahlstrom',
};

/**
 * Flat fill colors: the average colour of the matching terrain tile, averaged in
 * linear light (that is what the eye does with a textured hex) and converted back
 * to sRGB. `npm run colors` prints this block from public/terrain/*.png, so the
 * map styles „Schlicht" and „Klassisch" stay equally bright.
 */
export const TERRAIN_COLORS: Record<Terrain, string> = {
  ocean: '#687cd9',
  swamp: '#819d50',
  plains: '#ace46f',
  desert: '#dead4d',
  forest: '#8ac46a',
  highland: '#ddc393',
  mountain: '#8f8881',
  glacier: '#d2ceda',
  volcano: '#a8917f',
  volcanoActive: '#bd6e42',
  hall: '#6f716d',
  fog: '#5c5c5c',
  fogDense: '#909090',
  iceberg: '#a3a7d8',
  packice: '#b0b6dd',
  icefloe: '#848fd9',
  wall: '#3f3110',
  floor: '#767874',
  firewall: '#fb811a',
  mahlstrom: '#cfe3f2',
  unknown: '#ece9d8',
};

/**
 * Tiefsee wird abgedunkelt, Küstengewässer (siehe `coastal` in islands.ts)
 * bleiben in normaler Farbe. Der Ton folgt csmapfx, das ungesehene Regionen
 * mit `overlayPixelColor(0.5, FXRGB(0,0,0))` schattet (`map.cpp:573`): 50 %
 * Schwarz über dem Kachel-Pixel. Die Abdunkelung sitzt als vorberechnete
 * Schatten-Kachel auf der Ozean-Kachel (`sprites.deepOcean`), nicht als
 * Overlay-Deckung — so bleibt das 16-px-Spill-Compositing sauber. Der
 * Flat-Farbton ist das Ozean-Kachel-Mittel byte-weise halbiert.
 */
export const DEEP_OCEAN = '#343e6c';

/**
 * Küstengewässer (Ozean mit Land-Nachbarn) in einem leicht aufgehellten
 * Ozean-Blau — dezenter als jede Farbumfärbung: dieselbe Rechnung wie die
 * Tiefsee-Schattierung, nur mit 16 % Weiß über dem Ozean-Mittel (#687cd8)
 * statt 50 % Schwarz; der Flat-Wert ist das Ergebnis dieser Mischung. Die
 * Kachel-Variante backt `sprites.coastalOcean` denselben Ton in die
 * Ozean-Kachel.
 */
export const COASTAL_OCEAN = '#8091de';

export const TERRAIN_LABELS: Record<Terrain, string> = {
  ocean: 'Ozean',
  swamp: 'Sumpf',
  plains: 'Ebene',
  desert: 'Wüste',
  forest: 'Wald',
  highland: 'Hochland',
  mountain: 'Berge',
  glacier: 'Gletscher',
  volcano: 'Vulkan',
  volcanoActive: 'Aktiver Vulkan',
  hall: 'Halle',
  fog: 'Nebel',
  fogDense: 'Dichter Nebel',
  iceberg: 'Eisberg',
  packice: 'Packeis',
  icefloe: 'Eisscholle',
  wall: 'Wand',
  floor: 'Gang',
  firewall: 'Feuerwand',
  mahlstrom: 'Mahlstrom',
  unknown: 'Unbekannt',
};

/**
 * A ship or convoy of identical ships in a region (CR `SCHIFF` block).
 * A convoy (`GIB capt`) is one block with `anzahl` > 1 — same type only.
 */
export interface Ship {
  typ: string;
  /** convoy size (`Anzahl`), 1 for a single ship */
  anzahl: number;
  name?: string;
  /**
   * Coast direction the ship lies at (`Kueste`), only present in land
   * regions: the direction the ship came from (server `direction_t`:
   * 0=NW 1=NO 2=O 3=SO 4=SW 5=W; "Ostküste" = came from the east).
   * Departure is allowed into `kueste` and its two neighbour directions.
   */
  kueste?: number;
  /** damage in percent (`Schaden`); 100 = sunk with all hands */
  schaden?: number;
  /** construction wood of the type (`Groesse`): Boot 5 … Galeone 2000 */
  groesse?: number;
  /** capacity / loaded weight / speed — own faction's ships only */
  capacity?: number;
  cargo?: number;
  speed?: number;
  /** captain unit id, verbatim CR value */
  kapitaen?: string;
  /** faction id, verbatim CR value */
  partei?: string;
}

/** Harbor max size — a harbor works only when fully built (wiki „Andere Gebäude“). */
export const HARBOR_MAX_SIZE = 25;

/** Lighthouse size from which drift protection and ship sightings apply. */
export const LIGHTHOUSE_MIN_SIZE = 10;

export function harborIsComplete(size: number): boolean {
  return size >= HARBOR_MAX_SIZE;
}

export function lighthouseIsEffective(size: number): boolean {
  return size >= LIGHTHOUSE_MIN_SIZE;
}

/** Which sign a monster gets on the map, ordered by priority (DESIGN.md §18). */
export const MONSTER_KINDS = ['dragon', 'seaserpent', 'undead'] as const;
export type MonsterKind = (typeof MONSTER_KINDS)[number];

/** The races (`Typ` of an `EINHEIT`) the map shows; csmapfx's lists. */
export const MONSTER_RACES: ReadonlyMap<string, MonsterKind> = new Map([
  ['Drachen', 'dragon'],
  ['Jungdrachen', 'dragon'],
  ['Wyrme', 'dragon'],
  ['Seeschlangen', 'seaserpent'],
  ['Skelette', 'undead'],
  ['Skelettherren', 'undead'],
  ['Zombies', 'undead'],
  ['Juju-Zombies', 'undead'],
  ['Ghoule', 'undead'],
  ['Ghaste', 'undead'],
]);

/** The monster parties: 0 and 666 („ii“). Player-owned units do not count. */
export const MONSTER_FACTIONS: ReadonlySet<string> = new Set(['0', '666']);

/** All monsters of one race in a region, units summed up. */
export interface Monster {
  typ: string;
  anzahl: number;
}

/** A region as far as the terrain-only map cares about it. */
export interface Region {
  x: number;
  y: number;
  /** plane / layer; 0 is the standard surface plane */
  plane: number;
  terrain: Terrain;
  /** raw CR string when the terrain was not in TERRAIN_NAMES */
  terrainRaw?: string;
  name?: string;
  island?: string;
  id?: string;
  /** harbor building (CR `BURG`); size 0 = foundation, works from 25.
   *  Unique per region — the rules allow exactly one harbor. */
  harbor?: { size: number };
  /** lighthouse buildings (CR `BURG`); effective from size 10 each.
   *  Not unique — one fixture region carries three; take the max size
   *  for the drift-protection radius. */
  lighthouses?: { size: number }[];
  /** ships in the region; a convoy is one entry with `anzahl` > 1 */
  ships?: Ship[];
  /** monsters in the region (CR `EINHEIT` of a monster party), one per race */
  monsters?: Monster[];
  /** numeric CR tags of the REGION block beyond the modelled fields
   *  (`Bauern`, `Silber`, `Unterh`, …), keys as the report spells them.
   *  The calculator reads them as `REGION.<Attribut>` (DESIGN §6); lookups
   *  are case-, umlaut- and space-insensitive like Vorlage's `IsEqual`. */
  tags?: Record<string, number>;
  /** a ship travelled through the region this turn (CR `DURCHSCHIFFUNG`) */
  shipTravel?: boolean;
}

export function terrainOf(raw: string | undefined): {
  terrain: Terrain;
  raw?: string;
} {
  if (!raw) return { terrain: 'unknown' };
  const terrain = TERRAIN_NAMES[raw];
  if (terrain) return { terrain };
  return { terrain: 'unknown', raw };
}
