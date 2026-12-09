/**
 * A compact binary form of a parsed report, so a stored map comes back without
 * re-running the text parser (~350 ms for a whole-world report becomes a few
 * milliseconds of typed-array reads). The CR text stays the source of truth for
 * exports; this is only the fast path back into `CrSummary`.
 *
 * Layout (little-endian), everything length-checked on the way out:
 *
 *   magic 'PORM' · u8 format version · u8 charset (0 utf-8, 1 iso-8859-15)
 *   i32 turn (-1 = none) · u32 game length (0 = none) + game bytes
 *   u32 regionsWithoutTerrain
 *   u16 plane count + i32 planes
 *   u16 block count + per block: u32 key length + key + u32 count
 *   u32 string count + per string: u32 byte length + UTF-8 bytes
 *   u32 region count n, then
 *     n × i16 x · n × i16 y · n × i32 plane · n × u8 terrain index
 *     four bitmaps (name, island, id, terrainRaw), one bit per region
 *     for each set bitmap: the u32 string-table index, in region order
 *
 * Optional fields cost one bit per region plus an index only where set — names
 * and ids are mostly unique per region, so the string table carries them.
 *
 * Planes are i32, not the smaller they usually are: OCR reports carry fog
 * planes like 59034966.
 *
 * `encodeMap` returns `null` when the summary does not fit the layout (a
 * coordinate outside i16, a plane outside i32, a turn outside i32); the caller
 * then stores the report without a binary and the text parser stays the only
 * way in. `decodeMap` returns `null` for anything it cannot read whole: wrong
 * magic, wrong version, truncation, or indices out of range. Bump
 * `BINARY_FORMAT_VERSION` whenever the region semantics change.
 */

import { type Region, TERRAIN_LABELS, type Terrain } from '../model.ts';
import type { CrSummary } from './parse.ts';

export const BINARY_FORMAT_VERSION = 1;

const MAGIC = [0x50, 0x4f, 0x52, 0x4d]; // 'PORM'

/** The terrain enum in a fixed order: the binary stores the index, not the name. */
const TERRAIN_LIST = Object.keys(TERRAIN_LABELS) as Terrain[];
const TERRAIN_INDEX = new Map<string, number>(
  TERRAIN_LIST.map((terrain, index) => [terrain, index]),
);

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

const I16_MIN = -32_768;
const I16_MAX = 32_767;
const I32_MIN = -2_147_483_648;
const I32_MAX = 2_147_483_647;

/** Little-endian writer that doubles its buffer; `result` copies what was written. */
class Put {
  private buffer = new Uint8Array(4096);
  private view = new DataView(this.buffer.buffer);
  private at = 0;

  private ensure(extra: number): void {
    if (this.at + extra <= this.buffer.length) return;
    let capacity = this.buffer.length;
    while (capacity < this.at + extra) capacity *= 2;
    const next = new Uint8Array(capacity);
    next.set(this.buffer.subarray(0, this.at));
    this.buffer = next;
    this.view = new DataView(this.buffer.buffer);
  }

  u8(value: number): void {
    this.ensure(1);
    this.view.setUint8(this.at, value);
    this.at += 1;
  }

  u16(value: number): void {
    this.ensure(2);
    this.view.setUint16(this.at, value, true);
    this.at += 2;
  }

  u32(value: number): void {
    this.ensure(4);
    this.view.setUint32(this.at, value, true);
    this.at += 4;
  }

  i16(value: number): void {
    this.ensure(2);
    this.view.setInt16(this.at, value, true);
    this.at += 2;
  }

  i32(value: number): void {
    this.ensure(4);
    this.view.setInt32(this.at, value, true);
    this.at += 4;
  }

  bytes(value: Uint8Array): void {
    this.ensure(value.length);
    this.buffer.set(value, this.at);
    this.at += value.length;
  }

  string(value: string): void {
    const encoded = encoder.encode(value);
    this.u32(encoded.length);
    this.bytes(encoded);
  }

  result(): Uint8Array<ArrayBuffer> {
    return this.buffer.slice(0, this.at);
  }
}

/** Little-endian reader; every read past the end throws, and `decodeMap` turns that into `null`. */
class Get {
  private readonly buffer: Uint8Array;
  private readonly view: DataView;
  private at = 0;

  constructor(buffer: Uint8Array, view: DataView) {
    this.buffer = buffer;
    this.view = view;
  }

  private need(count: number): void {
    if (this.at + count > this.buffer.length)
      throw new RangeError('binary map ends early');
  }

  magic(): void {
    this.need(4);
    for (const byte of MAGIC) {
      if (this.view.getUint8(this.at++) !== byte)
        throw new RangeError('not a binary map');
    }
  }

  u8(): number {
    this.need(1);
    return this.view.getUint8(this.at++);
  }

  u16(): number {
    this.need(2);
    const value = this.view.getUint16(this.at, true);
    this.at += 2;
    return value;
  }

  u32(): number {
    this.need(4);
    const value = this.view.getUint32(this.at, true);
    this.at += 4;
    return value;
  }

  i16(): number {
    this.need(2);
    const value = this.view.getInt16(this.at, true);
    this.at += 2;
    return value;
  }

  i32(): number {
    this.need(4);
    const value = this.view.getInt32(this.at, true);
    this.at += 4;
    return value;
  }

  array(length: number, read: () => number): number[] {
    // one bounds check for the whole run instead of one per element
    this.need(length * 4);
    const out = new Array<number>(length);
    for (let i = 0; i < length; i++) out[i] = read();
    return out;
  }

  string(): string {
    const length = this.u32();
    this.need(length);
    const value = decoder.decode(
      this.buffer.subarray(this.at, this.at + length),
    );
    this.at += length;
    return value;
  }

  bytes(count: number): Uint8Array {
    this.need(count);
    const value = this.buffer.subarray(this.at, this.at + count);
    this.at += count;
    return value;
  }
}

function bitmapBytes(count: number): number {
  return (count + 7) >> 3;
}

function popcount(bitmap: Uint8Array): number {
  let bits = 0;
  for (const byte of bitmap) {
    let rest = byte;
    while (rest !== 0) {
      bits += rest & 1;
      rest >>= 1;
    }
  }
  return bits;
}

/** `null` when the summary does not fit the layout; see the header comment. */
export function encodeMap(summary: CrSummary): Uint8Array<ArrayBuffer> | null {
  const { regions } = summary;
  const n = regions.length;

  for (const region of regions) {
    if (region.x < I16_MIN || region.x > I16_MAX) return null;
    if (region.y < I16_MIN || region.y > I16_MAX) return null;
    if (region.plane < I32_MIN || region.plane > I32_MAX) return null;
    if (!TERRAIN_INDEX.has(region.terrain)) return null;
  }
  if (
    summary.turn !== undefined &&
    (!Number.isInteger(summary.turn) ||
      summary.turn < 0 ||
      summary.turn > I32_MAX)
  ) {
    return null;
  }

  // strings interned as they are met: region names and ids are near-unique, so
  // the table is the bulk of the file; everything else indexes into it too
  const strings: string[] = [];
  const stringIndex = new Map<string, number>();
  const intern = (value: string): number => {
    const existing = stringIndex.get(value);
    if (existing !== undefined) return existing;
    const index = strings.length;
    strings.push(value);
    stringIndex.set(value, index);
    return index;
  };

  const nameBitmap = new Uint8Array(bitmapBytes(n));
  const islandBitmap = new Uint8Array(bitmapBytes(n));
  const idBitmap = new Uint8Array(bitmapBytes(n));
  const rawBitmap = new Uint8Array(bitmapBytes(n));
  const nameIndices: number[] = [];
  const islandIndices: number[] = [];
  const idIndices: number[] = [];
  const rawIndices: number[] = [];
  const setBit = (bitmap: Uint8Array, i: number): void => {
    const byte = bitmap[i >> 3]!;
    bitmap[i >> 3] = byte | (1 << (i & 7));
  };

  for (let i = 0; i < n; i++) {
    const region = regions[i]!;
    if (region.name !== undefined) {
      setBit(nameBitmap, i);
      nameIndices.push(intern(region.name));
    }
    if (region.island !== undefined) {
      setBit(islandBitmap, i);
      islandIndices.push(intern(region.island));
    }
    if (region.id !== undefined) {
      setBit(idBitmap, i);
      idIndices.push(intern(region.id));
    }
    if (region.terrainRaw !== undefined) {
      setBit(rawBitmap, i);
      rawIndices.push(intern(region.terrainRaw));
    }
  }

  const put = new Put();
  put.bytes(Uint8Array.from(MAGIC));
  put.u8(BINARY_FORMAT_VERSION);
  put.u8(summary.charset === 'iso-8859-15' ? 1 : 0);
  put.i32(summary.turn ?? -1);
  if (summary.game !== undefined) put.string(summary.game);
  else put.u32(0);
  put.u32(summary.regionsWithoutTerrain);

  put.u16(summary.planes.length);
  for (const plane of summary.planes) put.i32(plane);

  const blockTypes = Object.keys(summary.blockCounts);
  put.u16(blockTypes.length);
  for (const type of blockTypes) {
    put.string(type);
    put.u32(summary.blockCounts[type]!);
  }

  put.u32(strings.length);
  for (const value of strings) {
    const encoded = encoder.encode(value);
    put.u32(encoded.length);
    put.bytes(encoded);
  }

  put.u32(n);
  for (const region of regions) put.i16(region.x);
  for (const region of regions) put.i16(region.y);
  for (const region of regions) put.i32(region.plane);
  for (const region of regions) put.u8(TERRAIN_INDEX.get(region.terrain)!);

  put.bytes(nameBitmap);
  put.bytes(islandBitmap);
  put.bytes(idBitmap);
  put.bytes(rawBitmap);
  for (const index of nameIndices) put.u32(index);
  for (const index of islandIndices) put.u32(index);
  for (const index of idIndices) put.u32(index);
  for (const index of rawIndices) put.u32(index);

  return put.result();
}

/** `null` for anything that is not a whole, current binary map of this version. */
export function decodeMap(bytes: Uint8Array): CrSummary | null {
  try {
    return read(bytes);
  } catch {
    return null;
  }
}

function read(bytes: Uint8Array): CrSummary {
  const get = new Get(
    bytes,
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
  );

  get.magic();
  const version = get.u8();
  if (version !== BINARY_FORMAT_VERSION)
    throw new RangeError(`binary map version ${version}`);

  const charsetByte = get.u8();
  if (charsetByte !== 0 && charsetByte !== 1)
    throw new RangeError(`charset ${charsetByte}`);
  const charset: CrSummary['charset'] =
    charsetByte === 1 ? 'iso-8859-15' : 'utf-8';

  const turn = get.i32();
  const gameLength = get.u32(); // the length only: `string` would read a second one
  const game =
    gameLength === 0 ? undefined : decoder.decode(get.bytes(gameLength));
  const regionsWithoutTerrain = get.u32();

  const planeCount = get.u16();
  const planes: number[] = [];
  for (let i = 0; i < planeCount; i++) planes.push(get.i32());

  const blockCount = get.u16();
  const blockCounts: Record<string, number> = {};
  for (let i = 0; i < blockCount; i++) {
    const type = get.string();
    blockCounts[type] = get.u32();
  }

  const stringCount = get.u32();
  const strings: string[] = [];
  for (let i = 0; i < stringCount; i++) strings.push(get.string());

  const n = get.u32();
  const xs = get.array(n, () => get.i16());
  const ys = get.array(n, () => get.i16());
  const planeOf = get.array(n, () => get.i32());
  const terrainOfIndex = get.array(n, () => get.u8());

  const bitmapLength = bitmapBytes(n);
  const nameBitmap = get.bytes(bitmapLength);
  const islandBitmap = get.bytes(bitmapLength);
  const idBitmap = get.bytes(bitmapLength);
  const rawBitmap = get.bytes(bitmapLength);

  const nameIndices = get.array(popcount(nameBitmap), () => get.u32());
  const islandIndices = get.array(popcount(islandBitmap), () => get.u32());
  const idIndices = get.array(popcount(idBitmap), () => get.u32());
  const rawIndices = get.array(popcount(rawBitmap), () => get.u32());

  const regions: Region[] = new Array(n);
  let nameAt = 0;
  let islandAt = 0;
  let idAt = 0;
  let rawAt = 0;
  for (let i = 0; i < n; i++) {
    const terrainIndex = terrainOfIndex[i]!;
    if (terrainIndex >= TERRAIN_LIST.length)
      throw new RangeError(`terrain index ${terrainIndex}`);
    const region: Region = {
      x: xs[i]!,
      y: ys[i]!,
      plane: planeOf[i]!,
      terrain: TERRAIN_LIST[terrainIndex]!,
    };
    if ((nameBitmap[i >> 3]! & (1 << (i & 7))) !== 0) {
      const index = nameIndices[nameAt++];
      if (index === undefined || index >= strings.length)
        throw new RangeError(`name index ${index}`);
      region.name = strings[index]!;
    }
    if ((islandBitmap[i >> 3]! & (1 << (i & 7))) !== 0) {
      const index = islandIndices[islandAt++];
      if (index === undefined || index >= strings.length)
        throw new RangeError(`island index ${index}`);
      region.island = strings[index]!;
    }
    if ((idBitmap[i >> 3]! & (1 << (i & 7))) !== 0) {
      const index = idIndices[idAt++];
      if (index === undefined || index >= strings.length)
        throw new RangeError(`id index ${index}`);
      region.id = strings[index]!;
    }
    if ((rawBitmap[i >> 3]! & (1 << (i & 7))) !== 0) {
      const index = rawIndices[rawAt++];
      if (index === undefined || index >= strings.length)
        throw new RangeError(`terrainRaw index ${index}`);
      region.terrainRaw = strings[index]!;
    }
    regions[i] = region;
  }

  const summary: CrSummary = {
    charset,
    regions,
    planes,
    blockCounts,
    regionsWithoutTerrain,
  };
  if (game !== undefined) summary.game = game;
  if (turn >= 0) summary.turn = turn;
  return summary;
}
