import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeCr } from '../src/cr/decode.ts';
import { parseCr } from '../src/cr/parse.ts';

const fixture = (name: string): string =>
  readFileSync(
    fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)),
    'utf8',
  );

describe('parseCr', () => {
  const summary = parseCr(fixture('tiny.cr'), 'utf-8');

  it('reads report meta from the VERSION block', () => {
    expect(summary.game).toBe('Testspiel');
    expect(summary.turn).toBe(42);
  });

  it('keeps every region with coordinates and plane', () => {
    expect(summary.regions).toHaveLength(7);
    expect(summary.planes).toEqual([0, 1, 7]);

    const deep = summary.regions.find((r) => r.name === 'Tiefenweg');
    expect(deep).toMatchObject({ x: 2, y: 2, plane: 7, terrain: 'floor' });
  });

  it('maps German terrain names', () => {
    const terrains = summary.regions.map((r) => r.terrain);
    expect(terrains).toContain('plains');
    expect(terrains).toContain('ocean');
    expect(terrains).toContain('desert'); // Wüste with a real umlaut
    expect(terrains).toContain('iceberg');
  });

  it('keeps unknown terrain verbatim instead of guessing', () => {
    const odd = summary.regions.find((r) => r.terrain === 'unknown');
    expect(odd?.terrainRaw).toBe('Dungeon');
    expect(summary.regionsWithoutTerrain).toBe(1);
  });

  it('ignores comments and non-region blocks', () => {
    expect(summary.blockCounts['UNIT']).toBe(1);
    expect(summary.blockCounts['REGENT']).toBeUndefined();
    expect(summary.regions.every((r) => r.name !== 'Soldat')).toBe(true);
  });

  it('tolerates CRLF line endings', () => {
    const crlf = parseCr(fixture('tiny.cr').replace(/\n/g, '\r\n'), 'utf-8');
    expect(crlf.regions.map((r) => r.terrain)).toEqual(
      summary.regions.map((r) => r.terrain),
    );
    expect(crlf.turn).toBe(42);
  });

  it('handles the minimal region block a map report has', () => {
    const bare = parseCr('REGION -3 -9\n"Ozean";Terrain\n');
    expect(bare.regions[0]).toEqual({
      x: -3,
      y: -9,
      plane: 0,
      terrain: 'ocean',
    });
  });

  it('truncates a header line at a comment marker', () => {
    const withComment = parseCr('REGION 3 7 ; note\n"Wald";Terrain\n');
    expect(withComment.regions[0]).toMatchObject({
      x: 3,
      y: 7,
      terrain: 'forest',
    });
  });
});

describe('decodeCr', () => {
  const ab = (bytes: Uint8Array): ArrayBuffer =>
    bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;
  const bytes = (s: string): ArrayBuffer => ab(new TextEncoder().encode(s));

  it('detects a UTF-8 BOM', () => {
    const bom = new Uint8Array([
      0xef,
      0xbb,
      0xbf,
      ...new TextEncoder().encode('REGION 0 0\n"Wüste";Terrain\n'),
    ]);
    const decoded = decodeCr(ab(bom));
    expect(decoded.charset).toBe('utf-8');
    expect(decoded.text.startsWith('\ufeff')).toBe(false);
    expect(decoded.text).toContain('Wüste');
  });

  it('detects the charset tag in the VERSION block', () => {
    const decoded = decodeCr(
      bytes('VERSION 1\n"UTF-8";charset\nREGION 0 0\n"Wüste";Terrain\n'),
    );
    expect(decoded.charset).toBe('utf-8');
    expect(parseCr(decoded.text, decoded.charset).regions[0]?.terrain).toBe(
      'desert',
    );
  });

  it('falls back to ISO-8859-15 so umlauts still map', () => {
    const latin1 = new Uint8Array([
      ...new TextEncoder().encode('VERSION 1\nREGION 0 0\n"W'),
      0xfc, // ü in ISO-8859-15
      ...new TextEncoder().encode('ste";Terrain\n'),
    ]);
    const decoded = decodeCr(ab(latin1));
    expect(decoded.charset).toBe('iso-8859-15');
    expect(parseCr(decoded.text, decoded.charset).regions[0]?.terrain).toBe(
      'desert',
    );
  });
});

describe('terrain name coverage', () => {
  it('knows the terrain names real reports actually use', () => {
    const names = [
      'Ozean',
      'Ebene',
      'Sumpf',
      'Wald',
      'Hochland',
      'Berge',
      'Wüste',
      'Gletscher',
      'Vulkan',
      'Aktiver Vulkan',
      'Rauchender Vulkan',
      'Wand',
      'Gang',
      'Feuerwand',
      'Mahlstrom',
      'Eisberg',
      'Packeis',
      'Eisscholle',
      'Halle',
      'Nebel',
      'Dichter Nebel',
      'Unbekannt',
    ];
    const text = names
      .map((n, i) => `REGION ${i} 0\n"${n}";Terrain`)
      .join('\n');
    const summary = parseCr(text, 'utf-8');
    const unmapped = summary.regions
      .map((r) => r.terrainRaw)
      .filter((v): v is string => !!v);
    expect(unmapped).toEqual([]);
  });
});

/**
 * Real reports, deliberately not in git (they are other people's game data).
 * Put any .cr files into test/fixtures/real/ and they are checked here.
 */
describe('real reports in test/fixtures/real', () => {
  const dir = fileURLToPath(new URL('./fixtures/real/', import.meta.url));
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.cr'))
        .sort((a, b) => a.localeCompare(b))
    : [];

  it.skipIf(files.length === 0)(
    'parses each one, with every terrain known',
    () => {
      for (const file of files) {
        const buffer = readFileSync(join(dir, file));
        const decoded = decodeCr(
          buffer.buffer.slice(
            buffer.byteOffset,
            buffer.byteOffset + buffer.byteLength,
          ) as ArrayBuffer,
        );
        const summary = parseCr(decoded.text, decoded.charset);
        const unmapped = [
          ...new Set(
            summary.regions
              .map((r) => r.terrainRaw)
              .filter((v): v is string => !!v),
          ),
        ];

        console.info(
          `${file}: ${summary.regions.length} regions, turn ${summary.turn}, ` +
            `${decoded.charset}, ${unmapped.length} unmapped terrain`,
        );

        expect(file).toMatch(/\.cr$/);
        expect(summary.charset).toMatch(/utf-8|iso-8859-15/);
        expect(summary.turn).toBeTypeOf('number');
        expect(summary.regions.length).toBeGreaterThan(0);
        expect(
          summary.regions.every(
            (r) => Number.isInteger(r.x) && Number.isInteger(r.y),
          ),
        ).toBe(true);
        // Tripwire: a terrain name we do not know would silently render gray.
        expect(unmapped, `unknown terrain names in ${file}`).toEqual([]);
      }
    },
  );
});
