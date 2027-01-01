import { describe, expect, it } from 'vitest';
import { patchInselNames } from '../src/cr/export-cr.ts';
import { parseCr } from '../src/cr/parse.ts';
import { patchesForRenames } from '../src/export/export.ts';
import type { Region } from '../src/model.ts';
import { cellToPixel, HEX_VERTICES } from '../src/render/hex.ts';
import {
  cellId,
  islandKey,
  islandLabels,
  landmassEdges,
  type Rename,
  resolveIslands,
} from '../src/render/islands.ts';

function regions(text: string) {
  return parseCr(text, 'utf-8').regions;
}

function cr(rows: [number, number, string, string?][]): string {
  return rows
    .map(([x, y, terrain, island]) =>
      [
        `REGION ${x} ${y}`,
        `"${terrain}";Terrain`,
        ...(island ? [`"${island}";Insel`] : []),
      ].join('\n'),
    )
    .join('\n');
}

describe('island labels', () => {
  it('floods an Insel tag over the landmass it sits on', () => {
    const labels = islandLabels(
      regions(
        cr([
          [0, 0, 'Hochland', 'Ritus'],
          [1, 0, 'Ebene'],
          [0, 1, 'Sumpf'],
          [1, 1, 'Ozean'], // sea: part of the plane, but not land
        ]),
      ),
    );

    expect(labels).toHaveLength(1);
    expect(labels[0]!.name).toBe('Ritus');
    expect(labels[0]!.cells).toBe(3);

    // every region of the landmass knows the name, not only the tagged one
    const islands = resolveIslands(
      regions(
        cr([
          [0, 0, 'Hochland', 'Ritus'],
          [1, 0, 'Ebene'],
          [0, 1, 'Sumpf'],
          [1, 1, 'Ozean'],
        ]),
      ),
    );
    expect([
      islands.nameAt(0, 0),
      islands.nameAt(1, 0),
      islands.nameAt(0, 1),
    ]).toEqual(['Ritus', 'Ritus', 'Ritus']);
    expect(islands.nameAt(1, 1)).toBeUndefined();
  });

  it('stops at ocean, mahlstrom and firewall, but not at wall or ice', () => {
    const labels = islandLabels(
      regions(
        cr([
          [0, 0, 'Berge', 'Insel X'],
          [1, 0, 'Wand'], // csmapfx floods through Wand and Gang
          [2, 0, 'Gang'],
          [2, 1, 'Eisberg'],
          [-1, 0, 'Ozean'],
          [0, 1, 'Mahlstrom'],
          [1, -1, 'Feuerwand'],
          [1, -2, 'Ebene'], // only reachable over the firewall, so it stays unnamed
        ]),
      ),
    );

    expect(labels[0]!.cells).toBe(4);
  });

  it('names every landmass, even when one name is used twice', () => {
    const labels = islandLabels(
      regions(
        cr([
          [0, 0, 'Ebene', 'Tamanium'],
          [10, 10, 'Ebene', 'Tamanium'],
        ]),
      ),
    );

    expect(labels.map((l) => [l.name, l.cells])).toEqual([
      ['Tamanium', 1],
      ['Tamanium', 1],
    ]);
  });

  it('ignores Magellan-style numeric Insel tags (they need ISLAND blocks)', () => {
    expect(islandLabels(regions(cr([[0, 0, 'Ebene', '210']])))).toEqual([]);
  });

  it('names the landmasses touching a tag that sits on sea', () => {
    // csmapfx lets you name an island from any region of a selection, and its
    // flood starts there: the name reaches the land on both sides.
    const islands = resolveIslands(
      regions(
        cr([
          [0, 0, 'Ozean', 'Nebelinsel'],
          [-1, 0, 'Ebene'],
          [1, 0, 'Ebene'],
        ]),
      ),
    );

    expect(islands.labels).toHaveLength(2);
    expect(islands.nameAt(-1, 0)).toBe('Nebelinsel');
    expect(islands.nameAt(1, 0)).toBe('Nebelinsel');
    expect(islands.nameAt(0, 0)).toBeUndefined(); // the sea cell itself stays sea
  });

  it('replaces the report name with one typed in, keyed by the landmass anchor', () => {
    const parsed = regions(
      cr([
        [0, 0, 'Ebene', 'Alt'],
        [1, 0, 'Ebene'],
        [2, 2, 'Ebene', 'Andere'],
      ]),
    );
    const key = islandKey(parsed.filter((r) => r.x === 0 && r.y === 0));
    const named = resolveIslands(parsed, new Map([[key, 'Neu']]));

    expect(named.labels.map((l) => l.name).sort()).toEqual(['Andere', 'Neu']);
    expect(named.nameAt(1, 0)).toBe('Neu'); // the whole landmass, not only the hex that was clicked
    // the anchor follows from the hexes alone, so it is found again from any of them
    expect(islandKey(parsed.filter((r) => r.x <= 1 && r.y === 0))).toBe(key);
  });

  it('keeps a typed-in name to the plane it was made on', () => {
    const plane0 = regions(cr([[0, 0, 'Ebene', 'Ebene0']]));
    expect(plane0[0]!.plane).toBe(0);

    const fog = resolveIslands(
      [{ x: 0, y: 0, plane: 1, terrain: 'fog' } as Region],
      new Map([['0,0,0', 'Ebene 0']]),
    );
    expect(fog.nameAt(0, 0)).toBeUndefined();
  });

  it('keys a landmass as <x>,<y>,<plane>', () => {
    const cells = [
      { x: -46, y: 7, plane: 1, terrain: 'plains' } as Region,
      { x: -50, y: 3, plane: 1, terrain: 'forest' } as Region,
    ];
    expect(islandKey(cells)).toBe('-50,3,1');
    expect(islandKey([])).toBe(''); // no anchor, so no key to match a landmass with
  });
});

describe('landmasses (what hovering a region marks)', () => {
  it('marks the whole landmass of an unnamed island', () => {
    const islands = resolveIslands(
      regions(
        cr([
          [0, 0, 'Ebene'],
          [1, 0, 'Berge'],
          [0, 1, 'Wald'],
          [-1, 0, 'Ozean'],
          [2, 0, 'Feuerwand'],
          [3, 0, 'Ebene'], // behind the firewall: its own island
        ]),
      ),
    );

    const here = islands.islandAt(0, 0);
    expect(here).toBeDefined();
    expect(here!.cells.map((r) => `${r.x},${r.y}`).sort()).toEqual([
      '0,0',
      '0,1',
      '1,0',
    ]);
    expect(here!.name).toBeUndefined();

    const other = islands.islandAt(3, 0);
    expect(other!.id).not.toBe(here!.id);
    expect(other!.cells).toHaveLength(1);

    expect(islands.islandAt(-1, 0)).toBeUndefined(); // sea is not an island
    expect(islands.islandAt(2, 0)).toBeUndefined(); // neither is a firewall
  });

  it('groups a contiguous block into one landmass and splits at sea', () => {
    const rows: [number, number, string][] = [];
    for (let x = 0; x < 6; x++) {
      for (let y = 0; y < 6; y++)
        rows.push([x, y, x === 3 ? 'Ozean' : 'Ebene']);
    }
    const islands = resolveIslands(regions(cr(rows)));

    // x = 3 is sea in every row, but the offset rows still touch at its corners?
    // No: (2,0)-(2,1)…(5,0)… are separate columns here, so two islands.
    expect(islands.landmasses).toHaveLength(2);
    expect(islands.islandAt(0, 0)!.cells).toHaveLength(18);
    expect(islands.islandAt(5, 0)!.cells).toHaveLength(12);
    expect(islands.islandAt(3, 3)).toBeUndefined();
  });

  it('outlines a landmass once around, not along every hex seam', () => {
    const one = resolveIslands(regions(cr([[0, 0, 'Ebene']])));
    const same =
      (islands: ReturnType<typeof resolveIslands>, id: number) =>
      (x: number, y: number) =>
        islands.islandAt(x, y)?.id === id;

    expect(landmassEdges(one.landmasses[0]!.cells, same(one, 0))).toHaveLength(
      6,
    );

    const two = resolveIslands(
      regions(
        cr([
          [0, 0, 'Ebene'],
          [1, 0, 'Ebene'],
        ]),
      ),
    );
    expect(two.landmasses[0]!.cells).toHaveLength(2);
    // 12 hex edges minus the two halves of the seam they share
    expect(landmassEdges(two.landmasses[0]!.cells, same(two, 0))).toHaveLength(
      10,
    );
  });

  it('puts coastline corners on the art hexagon, where the tiles show', () => {
    const one = resolveIslands(regions(cr([[0, 0, 'Ebene']])));
    const same =
      (islands: ReturnType<typeof resolveIslands>, id: number) =>
      (x: number, y: number) =>
        islands.islandAt(x, y)?.id === id;

    const { px, py } = cellToPixel(0, 0);
    const expected = new Set(
      HEX_VERTICES.map(([dx, dy]) => `${px + dx},${py + dy}`),
    );
    const edges = landmassEdges(one.landmasses[0]!.cells, same(one, 0));
    expect(edges).toHaveLength(6);
    for (const [x1, y1, x2, y2] of edges) {
      expect(expected.has(`${x1},${y1}`)).toBe(true);
      expect(expected.has(`${x2},${y2}`)).toBe(true);
    }
  });

  it('keys cells so that neighbours never collide', () => {
    const keys = new Set<number>();
    for (let x = -4; x <= 4; x++) {
      for (let y = -4; y <= 4; y++) keys.add(cellId(x, y));
    }
    expect(keys.size).toBe(81);
    expect(cellId(1, 0)).not.toBe(cellId(0, 1));
  });
});

describe('Küstengewässer', () => {
  const coastalOf = (rows: [number, number, string][]) =>
    resolveIslands(regions(cr(rows))).coastal;

  it('marks every ocean hex that touches land', () => {
    const coastal = coastalOf([
      [0, 0, 'Berge'],
      [1, 0, 'Ozean'], // Nachbar (0,0) ist Land
      [0, 1, 'Ozean'], // Nachbar (0,0) ist Land
      [1, 1, 'Ozean'], // nur Ozean-Nachbarn
      [5, 5, 'Ozean'], // kein Nachbar vorhanden
    ]);
    expect(coastal.has(cellId(1, 0))).toBe(true);
    expect(coastal.has(cellId(0, 1))).toBe(true);
    expect(coastal.has(cellId(1, 1))).toBe(false);
    expect(coastal.has(cellId(5, 5))).toBe(false);
    expect(coastal.size).toBe(2);
  });

  it('counts Eisberg and Gang as land, a Feuerwand as coast-adjacent, Mahlstrom not', () => {
    const coastal = coastalOf([
      [0, 0, 'Eisberg'],
      [1, 0, 'Ozean'], // Eisberg berührt -> Küste
      [-1, 0, 'Gang'],
      [-1, 1, 'Ozean'], // Gang berührt -> Küste
      [5, 5, 'Feuerwand'],
      [5, 6, 'Ozean'], // Feuerwand berührt -> Küste (Eressea-Regel)
      [2, -1, 'Mahlstrom'],
      [2, -2, 'Ozean'], // nur Mahlstrom-/Ozean-Nachbarschaft -> keine Küste
    ]);
    expect(coastal.has(cellId(1, 0))).toBe(true);
    expect(coastal.has(cellId(-1, 1))).toBe(true);
    expect(coastal.has(cellId(5, 6))).toBe(true);
    expect(coastal.has(cellId(2, -2))).toBe(false);
  });

  it('leaves the sea alone when there is no land at all', () => {
    expect(
      coastalOf([
        [0, 0, 'Ozean'],
        [1, 0, 'Ozean'],
      ]).size,
    ).toBe(0);
  });
});

describe('several Insel names on one landmass', () => {
  const row = (tags: Record<number, string>): string =>
    Array.from(
      { length: 6 },
      (_, x) =>
        `REGION ${x} 0\n"Ebene";Terrain\n${tags[x] ? `"${tags[x]}";Insel\n` : ''}`,
    ).join('');

  it('splits it: every hex takes the nearest name', () => {
    const islands = resolveIslands(regions(row({ 0: 'Sesta', 5: 'Skorpion' })));
    expect([0, 1, 2, 3, 4, 5].map((x) => islands.nameAt(x, 0))).toEqual([
      'Sesta',
      'Sesta',
      'Sesta',
      'Skorpion',
      'Skorpion',
      'Skorpion',
    ]);
    expect(islands.islandAt(0, 0)!.land).toBe(islands.islandAt(5, 0)!.land);
    expect(islands.islandAt(0, 0)).not.toBe(islands.islandAt(5, 0));
    expect(islands.labels).toHaveLength(2);
  });

  it('writes one tag for a whole island and drops the old ones', () => {
    const text = row({ 1: 'Alt', 4: 'Alt' });
    const patches = patchesForRenames(
      regions(text),
      new Map([['0,0,0', 'Neu']]),
    );
    const back = regions(patchInselNames(text, patches).text);
    expect(back.map((r) => r.island).filter(Boolean)).toEqual(['Neu']);
  });

  it('writes only the border of a split landmass and reads it back', () => {
    const text = row({ 0: 'Sesta', 5: 'Skorpion' });
    const patches = patchesForRenames(
      regions(text),
      new Map([['0,0,0', 'Neu']]),
    );
    const back = regions(patchInselNames(text, patches).text);
    expect(back.map((r) => r.island ?? '')).toEqual([
      '',
      '',
      'Neu',
      'Skorpion',
      '',
      'Skorpion',
    ]);
    const islands = resolveIslands(back);
    expect([0, 2, 3, 5].map((x) => islands.nameAt(x, 0))).toEqual([
      'Neu',
      'Neu',
      'Skorpion',
      'Skorpion',
    ]);
  });
});

describe('a typed name and a newer report', () => {
  const nameAfter = (tag: string | undefined, rename: Rename) =>
    resolveIslands(
      regions(cr([tag ? [0, 0, 'Ebene', tag] : [0, 0, 'Ebene']])),
      new Map([['0,0,0', rename]]),
    ).nameAt(0, 0);

  it('holds while the report names the island as before, or not at all', () => {
    const rename = { name: 'Mein', was: ['Alt'] };
    expect(nameAfter('Alt', rename)).toBe('Mein');
    expect(nameAfter(undefined, rename)).toBe('Mein');
    expect(nameAfter('Neu', rename)).toBe('Neu');
  });

  it('yields to the first name an unnamed island gets', () => {
    expect(nameAfter('Neu', { name: 'Mein', was: [''] })).toBe('Neu');
  });

  it('always holds for names stored before the report name was kept', () => {
    expect(nameAfter('Neu', 'Mein')).toBe('Mein');
  });
});

describe('a removed name', () => {
  it('leaves the island unnamed until the report renames it', () => {
    const map = (tag: string) =>
      resolveIslands(
        regions(cr([[0, 0, 'Ebene', tag]])),
        new Map([['0,0,0', { name: '', was: ['Alt'] }]]),
      );
    expect(map('Alt').nameAt(0, 0)).toBeUndefined();
    expect(map('Alt').labels).toEqual([]);
    expect(map('Neu').nameAt(0, 0)).toBe('Neu');
  });
});
