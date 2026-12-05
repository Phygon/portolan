import { describe, expect, it } from 'vitest';
import type { Region } from '../src/model.ts';
import type { IslandLabel } from '../src/render/islands.ts';
import {
  buildSearchIndex,
  emptySearchIndex,
  type SearchHit,
  searchPlaces,
} from '../src/search/search.ts';

const region = (
  name: string | undefined,
  x: number,
  y: number,
  plane = 0,
): Region => ({
  x,
  y,
  plane,
  terrain: 'plains',
  // exactOptionalPropertyTypes: an unset name must stay unset, not become undefined
  ...(name !== undefined ? { name } : {}),
});

const label = (
  name: string,
  cells: number,
  x = 100,
  y = 200,
  width = 40,
  height = 20,
): IslandLabel => ({
  name,
  landmass: 1,
  x,
  y,
  width,
  height,
  cells,
});

const names = (hits: SearchHit[]): string[] => hits.map((h) => h.place.name);

describe('buildSearchIndex', () => {
  it('indexes named regions and island labels, skips the unnamed', () => {
    const index = buildSearchIndex(
      [region('Ritus', 1, 2), region(undefined, 3, 4), region('  ', 5, 6)],
      [label('Dun Keroog', 12)],
    );
    expect(index.entries).toHaveLength(2);
  });

  it('turns an island label into its bounding box', () => {
    const index = buildSearchIndex(
      [],
      [label('Dun Keroog', 12, 100, 200, 40, 20)],
    );
    const place = searchPlaces(index, 'keroog').hits[0]!.place;
    expect(place).toMatchObject({
      kind: 'island',
      minX: 80,
      minY: 190,
      maxX: 120,
      maxY: 210,
      cells: 12,
    });
  });
});

describe('searchPlaces', () => {
  const index = buildSearchIndex(
    [
      region('Ritus', 1, 2),
      region('Ritusberg', 3, 4),
      region('Mühlheim', 5, 6),
      region('Straße', 7, 8),
      region(undefined, 9, 9),
    ],
    [label('Dun Keroog', 12)],
  );

  it('answers nothing to an empty query', () => {
    expect(searchPlaces(index, '   ')).toEqual({ hits: [], total: 0 });
    expect(searchPlaces(emptySearchIndex(), 'rit')).toEqual({
      hits: [],
      total: 0,
    });
  });

  it('is case-insensitive and matches substrings', () => {
    const { hits, total } = searchPlaces(index, 'RIT');
    expect(total).toBe(2); // Ritus, Ritusberg — prefix hits
    expect(names(hits)).toEqual(['Ritus', 'Ritusberg']);
    expect(names(searchPlaces(index, 'heim').hits)).toEqual(['Mühlheim']);
  });

  it('folds umlauts both ways: ue and bare u both find ü', () => {
    expect(names(searchPlaces(index, 'muhl').hits)).toEqual(['Mühlheim']);
    expect(names(searchPlaces(index, 'mühlheim').hits)).toEqual(['Mühlheim']);
    expect(names(searchPlaces(index, 'MUEHLHEIM').hits)).toEqual(['Mühlheim']);
  });

  it('folds ß to ss', () => {
    expect(names(searchPlaces(index, 'strasse').hits)).toEqual(['Straße']);
    expect(names(searchPlaces(index, 'straße').hits)).toEqual(['Straße']);
  });

  it('ranks prefix hits before substring hits, islands before regions', () => {
    const mixed = buildSearchIndex(
      [region('Alte Ritusburg', 1, 1)],
      [label('Ritus', 5)],
    );
    const { hits } = searchPlaces(mixed, 'ritus');
    expect(hits.map((h) => h.place.kind)).toEqual(['island', 'region']); // "Ritus" island: prefix + island first
  });

  it('keeps regions of every plane, with their plane', () => {
    const multi = buildSearchIndex(
      [region('Schatten', 2, 3, 0), region('Schatten', 4, 5, 2)],
      [],
    );
    const { hits, total } = searchPlaces(multi, 'schatten');
    expect(total).toBe(2);
    expect(
      hits.map((h) => (h.place.kind === 'region' ? h.place.region.plane : -1)),
    ).toEqual([0, 2]);
  });

  it('caps the list at the limit but counts everything', () => {
    const many = buildSearchIndex(
      Array.from({ length: 40 }, (_, i) => region(`Dorf ${i}`, i, 0)),
      [],
    );
    const { hits, total } = searchPlaces(many, 'dorf', 30);
    expect(hits).toHaveLength(30);
    expect(total).toBe(40);
  });

  it('names the region hit for the jump', () => {
    const { hits } = searchPlaces(index, 'ritusberg');
    expect(hits[0]!.place).toMatchObject({
      kind: 'region',
      name: 'Ritusberg',
      region: { x: 3, y: 4 },
    });
    expect(hits.every((h) => h.place.kind === 'region')).toBe(true);
  });
});

describe('typo tolerance (Damerau fallback)', () => {
  const index = buildSearchIndex(
    [
      region('Ritus', 1, 2),
      region('Ritusberg', 3, 4),
      region('Mühlheim', 5, 6),
      region('Straße', 7, 8),
    ],
    [label('Dun Keroog', 12)],
  );

  it('finds a one-character typo when the substring pass finds nothing', () => {
    const { hits, total } = searchPlaces(index, 'Ritos');
    expect(total).toBe(1);
    expect(hits[0]!.place.name).toBe('Ritus');
    expect(hits[0]!.distance).toBe(1);
  });

  it('counts a transposition as one edit', () => {
    const { hits } = searchPlaces(index, 'Ritsu');
    expect(names(hits)).toEqual(['Ritus']);
    expect(hits[0]!.distance).toBe(1);
  });

  it('ranks exact hits before fuzzy ones, fuzzy by distance', () => {
    const mixed = buildSearchIndex(
      [
        region('Ritus', 1, 1),
        region('Ritusberg', 2, 2),
        region('Ritos', 3, 3),
        region('Ritux', 4, 4),
      ],
      [],
    );
    const { hits } = searchPlaces(mixed, 'ritus');
    expect(hits.map((h) => h.distance === undefined)).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect(names(hits)).toEqual(['Ritus', 'Ritusberg', 'Ritos', 'Ritux']);
  });

  it('stays away when the substring pass already found enough', () => {
    const many = buildSearchIndex(
      [
        region('Ritus', 1, 1),
        region('Ritusberg', 2, 2),
        region('Ritusdorf', 3, 3),
        region('Ritux', 4, 4),
      ],
      [],
    );
    const { hits } = searchPlaces(many, 'ritus');
    expect(names(hits)).toEqual(['Ritus', 'Ritusberg', 'Ritusdorf']);
    expect(hits.every((h) => h.distance === undefined)).toBe(true);
  });

  it('rejects typos beyond the length budget', () => {
    // "Ritau" is two edits from "Ritus", and the budget for 5-char names is one
    expect(searchPlaces(index, 'Ritau').total).toBe(0);
  });
});
