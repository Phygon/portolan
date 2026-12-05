import { type Region, type Terrain, terrainOf } from '../model.ts';

/**
 * Minimal parser for the Eressea computer report (CR) grammar, ported from
 * csmapfx `datakey::parse` / `datablock::parse` (datafile.cpp).
 *
 * A line is either
 *   a block header:  starts (after indentation) with A-Z, contains no quote
 *                    `REGION 3 7`, `UNIT 1234`, `FACTION n`, `;` starts a comment
 *   a tag:           starts with `"`, `-` or a digit, `"value";Key` or `123;Key`
 *
 * Everything that is not a region is counted but dropped; the MVP only draws terrain.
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

function regionOf(block: CrBlock): Region {
  let terrain: Terrain = 'unknown';
  let terrainRaw: string | undefined;
  let name = block.headerExtra;
  let island: string | undefined;
  let id: string | undefined;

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

  const flush = (): void => {
    if (!current) return;
    if (current.type === 'REGION') {
      const region = regionOf(current);
      regions.push(region);
      planesSeen.add(region.plane);
      if (region.terrain === 'unknown') regionsWithoutTerrain++;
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
