import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canPack, packReport, unpackReport } from '../src/cr/persist.ts';

const CR = [
  'VERSION',
  '\tcharset:"UTF-8"',
  'REGION -1 0 0',
  '\t"Ozean";Terrain',
  'REGION 0 0 0',
  '\t"Ebene";Terrain',
  '\t"Feldberg";Name',
  '\t"Bergland";Insel',
  'REGION 1 0 0',
  '\t"Berge";Terrain',
  '',
].join('\r\n');

describe('the opened report as a string', () => {
  it('deflates in this runtime', () => {
    expect(canPack).toBe(true);
  });

  it('comes back byte for byte', async () => {
    const bytes = new TextEncoder().encode(CR).buffer.slice(0);
    const packed = await packReport(new Uint8Array(bytes));
    const back = await unpackReport(packed);
    expect(new TextDecoder().decode(back)).toBe(CR);
  });

  it('keeps bytes that are not text', async () => {
    const raw = new Uint8Array(1024);
    for (let i = 0; i < raw.length; i++) raw[i] = i % 256; // every byte value, lone \r included
    const back = await unpackReport(await packReport(raw));
    expect(back).toEqual(raw);
  });

  it('is smaller than the report it stores', async () => {
    const big = new TextEncoder().encode(CR.repeat(4000)).buffer.slice(0);
    const packed = await packReport(new Uint8Array(big));
    expect(packed.length).toBeLessThan(big.byteLength / 2);
  });

  it('round-trips a real report through the same path the app uses', async () => {
    const file = readFileSync(
      new URL('../test/fixtures/tiny.cr', import.meta.url),
    );
    const bytes = new Uint8Array(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
    );
    const back = await unpackReport(await packReport(bytes));
    expect(back).toEqual(bytes);
  });

  it('throws instead of returning junk for data that was not packed', async () => {
    await expect(unpackReport('not deflated')).rejects.toThrow();
    await expect(unpackReport('')).rejects.toThrow();
  });
});
