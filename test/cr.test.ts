import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeCr } from '../src/cr/decode.ts';
import { parseCr } from '../src/cr/parse.ts';
import { harborIsComplete, lighthouseIsEffective } from '../src/model.ts';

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
    expect(summary.regions).toHaveLength(8);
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

  it('keeps the numeric region tags the calculator reads', () => {
    const heim = summary.regions.find((r) => r.name === 'Testheim');
    expect(heim?.tags).toEqual({ id: 1, Bauern: 6000, Silber: 250 });
    // string tags stay modelled fields, not calculator tags
    const festland = summary.regions.find((r) => r.name === 'Festland');
    expect(festland?.tags).toBeUndefined();
    // a quoted number is a string tag, not a calculator tag
    const quoted = parseCr('REGION 6 6\n"6000";Bauern\n');
    expect(quoted.regions[0]?.tags).toBeUndefined();
  });

  it('takes the last value of a duplicated tag', () => {
    const dup = parseCr('REGION 5 5\n"Ozean";Terrain\n1;Bauern\n2;Bauern\n');
    expect(dup.regions[0]?.tags).toEqual({ Bauern: 2 });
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

describe('shipping overlays (SCHIFF / BURG / DURCHSCHIFFUNG)', () => {
  const cr = [
    'SCHIFF 5',
    '"Vor der ersten Region";Typ',
    'REGION 5 5',
    '"Ebene";Terrain',
    'SCHIFF 1',
    '"Stolz";Name',
    '"Karavelle";Typ',
    '777;Anzahl',
    '250;Groesse',
    '2941;Kapitaen',
    '1;Partei',
    '5;Kueste',
    'SCHIFF 2',
    '"Ruderkiste";Typ',
    'BURG 42',
    '"Hafen";Typ',
    '"Gallisches Dorf";Name',
    '25;Groesse',
    'BURG 43',
    '"Leuchtturm";Typ',
    '10;Groesse',
    'BURG 45',
    '"Leuchtturm";Typ',
    '100;Groesse',
    'DURCHSCHIFFUNG',
    '"Stolz (1)"',
    'REGION 6 5',
    '"Wald";Terrain',
    'SCHIFF 3',
    '"Verloren";Typ',
    'SCHIFF 4',
    '"Ohne Typ"',
    'BURG 44',
    '"Festung";Typ',
    '"Hafen";wahrerTyp',
  ].join('\n');

  const summary = parseCr(cr, 'utf-8');
  const first = summary.regions[0]!;
  const second = summary.regions[1]!;

  it('attributes child blocks to the region before them', () => {
    expect(first.ships).toHaveLength(2);
    expect(second.ships).toHaveLength(1);
    expect(first.shipTravel).toBe(true);
    expect(second.shipTravel).toBeUndefined();
  });

  it('reads ship fields, with anzahl defaulting to 1', () => {
    expect(first.ships?.[0]).toEqual({
      typ: 'Karavelle',
      anzahl: 777,
      name: 'Stolz',
      groesse: 250,
      kapitaen: '2941',
      partei: '1',
      kueste: 5,
    });
    expect(first.ships?.[1]).toEqual({ typ: 'Ruderkiste', anzahl: 1 });
  });

  it('reads harbor and lighthouses with their sizes', () => {
    expect(first.harbor).toEqual({ size: 25 });
    // lighthouses are not unique per region — both entries, in report order
    expect(first.lighthouses).toEqual([{ size: 10 }, { size: 100 }]);
    expect(harborIsComplete(25)).toBe(true);
    expect(harborIsComplete(24)).toBe(false);
    expect(harborIsComplete(0)).toBe(false);
    expect(lighthouseIsEffective(10)).toBe(true);
    expect(lighthouseIsEffective(9)).toBe(false);
  });

  it('defaults a building without Groesse to size 0 (foundation)', () => {
    // BURG 44 is the second region's building: Festung by illusion, harbor
    // by wahrerTyp (own building) — and no Groesse tag.
    expect(second.harbor).toEqual({ size: 0 });
    expect(harborIsComplete(second.harbor!.size)).toBe(false);
  });

  it('drops ships without a type and ships before the first region', () => {
    const total = summary.regions.reduce(
      (n, r) => n + (r.ships?.length ?? 0),
      0,
    );
    expect(total).toBe(3); // Karavelle, Ruderkiste, Verloren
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

  it.skipIf(files.length === 0)(
    'parses shipping overlays with plausible values',
    () => {
      for (const file of files) {
        const buffer = readFileSync(join(dir, file));
        const decoded = decodeCr(
          buffer.buffer.slice(
            buffer.byteOffset,
            buffer.byteLength,
          ) as ArrayBuffer,
        );
        const summary = parseCr(decoded.text, decoded.charset);

        let ships = 0;
        let harbors = 0;
        let lighthouses = 0;
        let shipTravel = 0;
        const violations: string[] = [];

        for (const r of summary.regions) {
          for (const s of r.ships ?? []) {
            ships++;
            if (!Number.isInteger(s.anzahl) || s.anzahl < 1)
              violations.push(`${file}: ${s.typ} anzahl ${s.anzahl}`);
            if (
              s.kueste !== undefined &&
              (!Number.isInteger(s.kueste) || s.kueste < 0 || s.kueste > 5)
            )
              violations.push(`${file}: ${s.typ} kueste ${s.kueste}`);
            if (s.schaden !== undefined && (s.schaden < 0 || s.schaden > 100))
              violations.push(`${file}: ${s.typ} schaden ${s.schaden}`);
          }
          if (r.harbor) {
            harbors++;
            if (!Number.isInteger(r.harbor.size) || r.harbor.size < 0)
              violations.push(`${file}: harbor size ${r.harbor.size}`);
          }
          for (const l of r.lighthouses ?? []) {
            lighthouses++;
            if (!Number.isInteger(l.size) || l.size < 0)
              violations.push(`${file}: lighthouse size ${l.size}`);
          }
          if (r.shipTravel) shipTravel++;
        }

        console.info(
          `${file}: ${ships} ships, ${harbors} harbors, ${lighthouses} ` +
            `lighthouses, ${shipTravel} ship-travel regions`,
        );
        expect(violations, `implausible shipping values in ${file}`).toEqual(
          [],
        );
      }
    },
  );
});
