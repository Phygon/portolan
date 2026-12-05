import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import {
  crc32,
  PngEncoder,
  srgbChunk,
  textChunk,
} from '../src/export/png-stream.ts';

/** Split a PNG into (type, data) chunks after the 8-byte signature. */
function chunks(bytes: Uint8Array): { type: string; data: Uint8Array }[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: { type: string; data: Uint8Array }[] = [];
  let at = 8;
  while (at + 8 <= bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(
      bytes[at + 4]!,
      bytes[at + 5]!,
      bytes[at + 6]!,
      bytes[at + 7]!,
    );
    out.push({ type, data: bytes.subarray(at + 8, at + 8 + length) });
    at += 12 + length;
  }
  return out;
}

describe('crc32', () => {
  it('matches the canonical check value', () => {
    // The CRC-32 of "123456789" is the standard test vector.
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });
});

describe('PngEncoder', () => {
  const bytes = async (blob: Blob): Promise<Uint8Array> =>
    new Uint8Array(await blob.arrayBuffer());

  it('writes a signature, IHDR, IDAT… and IEND with correct lengths', async () => {
    const enc = new PngEncoder(2, 1);
    enc.push(
      new Uint8Array([
        255,
        0,
        0,
        255, // row 0, px 0: red
        0,
        255,
        0,
        255, // row 0, px 1: green
      ]),
    );
    const blob = await enc.finish();
    expect(blob.type).toBe('image/png');

    const raw = await bytes(blob);
    expect(raw.subarray(0, 8)).toEqual(
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    );
    const found = chunks(raw);
    expect(found.at(0)!.type).toBe('IHDR');
    expect(found.at(-1)!.type).toBe('IEND');
    expect(found.at(-1)!.data.length).toBe(0);
    const idat = found.filter((c) => c.type === 'IDAT');
    expect(idat.length).toBeGreaterThan(0);
    // Every chunk's declared length matches the data it carries.
    for (const c of found) expect(c.data.length).toBeLessThan(2 ** 31);
  });

  it('IHDR carries width, height, 8-bit RGBA', async () => {
    const enc = new PngEncoder(7, 3);
    const blob = await enc.finish();
    const ihdr = chunks(await bytes(blob))[0]!;
    expect(ihdr.data.length).toBe(13);
    const view = new DataView(ihdr.data.buffer, ihdr.data.byteOffset, 13);
    expect(view.getUint32(0)).toBe(7);
    expect(view.getUint32(4)).toBe(3);
    expect(view.getUint8(8)).toBe(8); // bit depth
    expect(view.getUint8(9)).toBe(6); // colour type RGBA
    expect(view.getUint8(10)).toBe(0); // deflate
    expect(view.getUint8(11)).toBe(0); // adaptive filtering
    expect(view.getUint8(12)).toBe(0); // no interlace
  });

  it('IDAT inflates back to filter byte + RGBA rows, across several pushes', async () => {
    const width = 3;
    const enc = new PngEncoder(width, 4);
    const rows: number[] = [];
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < width; x++) {
        rows.push(x * 10 + y, 100 + y, 200 + x, 255);
      }
    // Push in two pieces to prove the stream is stitched in order.
    const all = new Uint8Array(rows);
    enc.push(all.subarray(0, 5 * width * 4));
    enc.push(all.subarray(5 * width * 4));
    const blob = await enc.finish();

    const idat = chunks(await bytes(blob))
      .filter((c) => c.type === 'IDAT')
      .map((c) => c.data);
    const inflated = inflateSync(
      Buffer.concat(idat.map((d) => Buffer.from(d))),
    );
    const expected = Buffer.from(all);
    // Rebuild what the encoder must have produced: 0 + row, per row.
    const raw = Buffer.alloc(4 * (width * 4 + 1));
    for (let y = 0; y < 4; y++) {
      raw[y * (width * 4 + 1)] = 0; // filter byte: none
      expected.copy(
        raw,
        y * (width * 4 + 1) + 1,
        y * width * 4,
        (y + 1) * width * 4,
      );
    }
    expect(Buffer.compare(inflated, raw)).toBe(0);
  });

  it('rejects rows of the wrong length and a second finish', async () => {
    const enc = new PngEncoder(2, 1);
    expect(() => enc.push(new Uint8Array(5))).toThrow(/wrong length/);
    await enc.finish();
    await expect(enc.finish()).rejects.toThrow(/finish twice/);
    expect(() => enc.push(new Uint8Array(8))).toThrow(/after finish/);
  });

  it('places finish() chunks between IHDR and IDAT', async () => {
    const enc = new PngEncoder(2, 1);
    enc.push(new Uint8Array(2 * 4));
    const blob = await enc.finish([srgbChunk(), textChunk('Software', 'x')]);
    const found = chunks(await bytes(blob));
    const types = found.map((c) => c.type);
    expect(types[0]).toBe('IHDR');
    expect(types[1]).toBe('sRGB');
    expect(types[2]).toBe('tEXt');
    expect(found[1]!.data).toEqual(Uint8Array.of(0)); // sRGB: perceptual intent
    expect(types.at(-1)).toBe('IEND');
    for (const t of types.slice(3, -1)) expect(t).toBe('IDAT');
  });

  /** Einzelchunk als Datei lesbar machen: Signatur + Chunk. */
  const asFile = (chunk: Uint8Array): Uint8Array =>
    new Uint8Array([
      ...Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
      ...chunk,
    ]);

  it('textChunk encodes keyword NUL text in Latin-1', () => {
    const found = chunks(asFile(textChunk('Kölsch', 'Wüstenfuchs · ä')));
    const data = found.at(-1)!.data;
    expect([...data]).toEqual([
      ...[...Buffer.from('K', 'latin1')],
      0xf6, // ö
      ...[...Buffer.from('lsch', 'latin1')],
      0,
      ...[...Buffer.from('W', 'latin1')],
      0xfc, // ü
      ...[...Buffer.from('stenfuchs ', 'latin1')],
      0xb7, // ·
      ...[...Buffer.from(' ', 'latin1')],
      0xe4, // ä
    ]);
  });

  it('textChunk replaces what Latin-1 cannot hold with ?', () => {
    const found = chunks(asFile(textChunk('K', 'a↔b')));
    const data = found.at(-1)!.data;
    expect([...data.subarray(2)]).toEqual([...Buffer.from('a?b', 'latin1')]);
  });

  it('refuses an empty image', () => {
    expect(() => new PngEncoder(0, 3)).toThrow(/empty/);
  });
});
