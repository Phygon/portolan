import {
  MONSTER_FACTIONS,
  MONSTER_RACES,
  type Region,
  type Ship,
  type Terrain,
  terrainOf,
} from '../model.ts';

/**
 * Minimal parser for the Eressea computer report (CR) grammar, ported from
 * csmapfx `datakey::parse` / `datablock::parse` (datafile.cpp).
 *
 * A line is either
 *   a block header:  starts (after indentation) with A-Z, contains no quote
 *                    `REGION 3 7`, `UNIT 1234`, `FACTION n`, `;` starts a comment
 *   a tag:           starts with `"`, `-` or a digit, `"value";Key` or `123;Key`
 *
 * The report is a flat block sequence: child blocks stand between two
 * `REGION` headers and belong to the region before them (verified against
 * `test/fixtures/real/Report_1474.cr`; global `MESSAGE` blocks come before
 * the first region). `SCHIFF`, `BURG` and `DURCHSCHIFFUNG` children are
 * attributed to that region; everything else is counted but dropped.
 */

export interface CrTag {
  key: string;
  value: string;
  numeric: boolean;
}

export interface CrBlock {
  type: string;
  x: number;
  y: number;
  plane: number;
  /** trailing non-numeric tokens on the header line (older CR dialects) */
  headerExtra?: string;
  tags: CrTag[];
}

export interface CrSummary {
  charset: 'utf-8' | 'iso-8859-15';
  game?: string;
  turn?: number;
  regions: Region[];
  planes: number[];
  blockCounts: Record<string, number>;
  regionsWithoutTerrain: number;
}

export function trimStart(line: string): string {
  let i = 0;
  while (i < line.length && (line[i] === ' ' || line[i] === '\t')) i++;
  return line.slice(i);
}

/** A tag line carries its value: `"Ekofisk";Insel`, `1634833622;id`. */
export function isTagLine(s: string): boolean {
  const c = s[0];
  if (!c) return false;
  return c === '"' || c === '-' || (c >= '0' && c <= '9');
}

/** `"value";Key` -> { key, value, numeric:false }; `1234;id` -> numeric:true */
export function parseTag(line: string): CrTag {
  let semi = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (c === ';') semi = i;
    else if (c === '"') semi = -1; // a quote after ';' means the ';' belongs to the value
  }

  const key = semi >= 0 ? line.slice(semi + 1).trim() : '';
  let value = semi >= 0 ? line.slice(0, semi) : line;

  let numeric = true;
  if (value.startsWith('"')) {
    numeric = false;
    if (value.endsWith('"')) value = value.slice(1, -1);
  }
  return { key, value, numeric };
}

/** `REGION 11 95` -> { type, x, y, plane }, `null` for anything that is not a block header. */
export function parseHeader(line: string): Omit<CrBlock, 'tags'> | null {
  const s = trimStart(line);
  const c = s[0];
  if (!c || c < 'A' || c > 'Z') return null; // block headers start with an uppercase letter

  const semi = s.indexOf(';');
  const body = semi >= 0 ? s.slice(0, semi) : s;

  const space = body.indexOf(' ');
  const type = space < 0 ? body : body.slice(0, space);
  if (type.includes('"')) return null;

  const fields =
    space < 0
      ? []
      : body
          .slice(space + 1)
          .split(/\s+/)
          .filter(Boolean);
  const x = toInt(fields[0]);
  const y = toInt(fields[1]);

  let plane = 0;
  let headerExtra: string | undefined;
  const third = fields[2];
  if (third !== undefined) {
    const p = toInt(third);
    if (p === null || third.trim() !== String(p)) headerExtra = third;
    else plane = p;
  }

  const block: Omit<CrBlock, 'tags'> = { type, x: x ?? 0, y: y ?? 0, plane };
  if (headerExtra !== undefined) block.headerExtra = headerExtra;
  return block;
}

function toInt(text: string | undefined): number | null {
  if (text === undefined) return null;
  const t = text.trim();
  if (!/^-?\d+$/.test(t)) return null;
  return Number.parseInt(t, 10);
}

/**
 * A `SCHIFF` block: `Typ` is required, everything else optional.
 * `Groesse` is the type's construction wood, not a capacity; ids are kept
 * verbatim (base36 in some dialects).
 */
function shipOf(block: CrBlock): Ship | null {
  let typ: string | undefined;
  let anzahl = 1;
  let name: string | undefined;
  let kueste: number | undefined;
  let schaden: number | undefined;
  let groesse: number | undefined;
  let capacity: number | undefined;
  let cargo: number | undefined;
  let speed: number | undefined;
  let kapitaen: string | undefined;
  let partei: string | undefined;

  for (const tag of block.tags) {
    const n = toInt(tag.value);
    switch (tag.key) {
      case 'Typ':
        typ = tag.value;
        break;
      case 'Anzahl':
        if (n !== null) anzahl = n;
        break;
      case 'Name':
        name = tag.value;
        break;
      case 'Kueste':
        if (n !== null) kueste = n;
        break;
      case 'Schaden':
        if (n !== null) schaden = n;
        break;
      case 'Groesse':
        if (n !== null) groesse = n;
        break;
      case 'capacity':
        if (n !== null) capacity = n;
        break;
      case 'cargo':
        if (n !== null) cargo = n;
        break;
      case 'speed':
        if (n !== null) speed = n;
        break;
      case 'Kapitaen':
        kapitaen = tag.value;
        break;
      case 'Partei':
        partei = tag.value;
        break;
      default:
        break;
    }
  }

  if (typ === undefined || typ === '') return null;

  const ship: Ship = { typ, anzahl };
  if (name !== undefined && name !== '') ship.name = name;
  if (kueste !== undefined) ship.kueste = kueste;
  if (schaden !== undefined) ship.schaden = schaden;
  if (groesse !== undefined) ship.groesse = groesse;
  if (capacity !== undefined) ship.capacity = capacity;
  if (cargo !== undefined) ship.cargo = cargo;
  if (speed !== undefined) ship.speed = speed;
  if (kapitaen !== undefined && kapitaen !== '') ship.kapitaen = kapitaen;
  if (partei !== undefined && partei !== '') ship.partei = partei;
  return ship;
}

/**
 * A `BURG` block: only harbors and lighthouses get their own field. The
 * server writes `Typ` as the *apparent* type (illusion spells) and
 * `wahrerTyp` as the true type — but only for the viewer's own buildings;
 * an enemy's illusion stays an illusion. So `wahrerTyp ?? Typ` is the best
 * knowledge the report carries. `Groesse` is omitted by the server at size 0
 * (foundation), hence the 0 default.
 */
function applyBuilding(region: Region, block: CrBlock): void {
  let apparent: string | undefined;
  let trueType: string | undefined;
  let size = 0;
  for (const tag of block.tags) {
    if (tag.key === 'Typ') apparent = tag.value;
    else if (tag.key === 'wahrerTyp') trueType = tag.value;
    else if (tag.key === 'Groesse') {
      const n = toInt(tag.value);
      if (n !== null) size = n;
    }
  }
  const typ = trueType ?? apparent;
  if (typ === 'Hafen') region.harbor = { size };
  else if (typ === 'Leuchtturm') {
    if (!region.lighthouses) region.lighthouses = [];
    region.lighthouses.push({ size });
  }
}

/** An `EINHEIT` block: only units of the monster parties are kept (§18). */
function applyUnit(region: Region, block: CrBlock): void {
  let typ = '';
  let partei = '';
  let anzahl = 1;
  for (const tag of block.tags) {
    if (tag.key === 'Typ') typ = tag.value;
    else if (tag.key === 'Partei') partei = tag.value;
    else if (tag.key === 'Anzahl') anzahl = toInt(tag.value) ?? anzahl;
  }
  if (!MONSTER_FACTIONS.has(partei) || !MONSTER_RACES.has(typ)) return;
  region.monsters ??= [];
  const known = region.monsters.find((m) => m.typ === typ);
  if (known) known.anzahl += anzahl;
  else region.monsters.push({ typ, anzahl });
}

function regionOf(block: CrBlock): Region {
  let terrain: Terrain = 'unknown';
  let terrainRaw: string | undefined;
  let name = block.headerExtra;
  let island: string | undefined;
  let id: string | undefined;
  let tags: Record<string, number> | undefined;

  for (const tag of block.tags) {
    switch (tag.key) {
      case 'Terrain': {
        const mapped = terrainOf(tag.value);
        terrain = mapped.terrain;
        if (mapped.raw !== undefined) terrainRaw = mapped.raw;
        break;
      }
      case 'Name':
        name = tag.value;
        break;
      case 'Insel':
        island = tag.value;
        break;
      case 'id':
        id = tag.value;
        break;
      default:
        break;
    }
    // numeric tags beyond the modelled fields (`Bauern`, `Silber`, …): the
    // calculator reads them as `REGION.<Attribut>` (DESIGN §6); a duplicate
    // key takes the last value, as the report's own readers do
    if (tag.numeric && tag.key !== '') {
      const n = toInt(tag.value);
      if (n !== null) {
        tags ??= {};
        tags[tag.key] = n;
      }
    }
  }

  const region: Region = {
    x: block.x,
    y: block.y,
    plane: block.plane,
    terrain,
  };
  if (terrainRaw !== undefined) region.terrainRaw = terrainRaw;
  if (name !== undefined && name !== '') region.name = name;
  if (island !== undefined && island !== '') region.island = island;
  if (id !== undefined && id !== '') region.id = id;
  if (tags !== undefined) region.tags = tags;
  return region;
}

export function parseCr(
  text: string,
  charset: 'utf-8' | 'iso-8859-15' = 'utf-8',
): CrSummary {
  const regions: Region[] = [];
  const blockCounts: Record<string, number> = {};
  const blockTypes = new Set<string>();
  const planesSeen = new Set<number>();
  let regionsWithoutTerrain = 0;

  let game: string | undefined;
  let turn: number | undefined;

  let current: CrBlock | null = null;
  let currentIsVersion = false;
  /** the region child blocks between REGION headers belong to */
  let lastRegion: Region | null = null;

  const flush = (): void => {
    if (!current) return;
    if (current.type === 'REGION') {
      const region = regionOf(current);
      regions.push(region);
      planesSeen.add(region.plane);
      if (region.terrain === 'unknown') regionsWithoutTerrain++;
      lastRegion = region;
    } else if (lastRegion !== null) {
      if (current.type === 'SCHIFF') {
        const ship = shipOf(current);
        if (ship) {
          if (!lastRegion.ships) lastRegion.ships = [];
          lastRegion.ships.push(ship);
        }
      } else if (current.type === 'BURG') {
        applyBuilding(lastRegion, current);
      } else if (current.type === 'EINHEIT') {
        applyUnit(lastRegion, current);
      } else if (current.type === 'DURCHSCHIFFUNG') {
        lastRegion.shipTravel = true;
      }
    }
    if (currentIsVersion) {
      for (const tag of current.tags) {
        if (tag.key === 'Spiel') game = tag.value;
        if (tag.key === 'Runde') {
          const n = toInt(tag.value);
          if (n !== null) turn = n;
        }
      }
    }
    current = null;
    currentIsVersion = false;
  };

  // CR files may use CRLF; a trailing \r would corrupt tag values.
  const lines = text.split('\n');

  for (const rawLine of lines) {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (line.length === 0) continue;

    const stripped = trimStart(line);
    if (stripped.startsWith(';')) continue; // comment

    if (isTagLine(stripped)) {
      if (current) current.tags.push(parseTag(stripped));
      continue;
    }

    const header = parseHeader(line);
    if (!header) continue; // free text (normal-report style lines)

    flush();
    blockCounts[header.type] = (blockCounts[header.type] ?? 0) + 1;
    blockTypes.add(header.type);
    current = { ...header, tags: [] };
    currentIsVersion = header.type === 'VERSION';
  }
  flush();

  const summary: CrSummary = {
    charset,
    regions,
    planes: [...planesSeen].sort((a, b) => a - b),
    blockCounts,
    regionsWithoutTerrain,
  };
  if (game !== undefined) summary.game = game;
  if (turn !== undefined) summary.turn = turn;
  return summary;
}
