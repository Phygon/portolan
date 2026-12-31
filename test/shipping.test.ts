import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeCr } from '../src/cr/decode.ts';
import { parseCr } from '../src/cr/parse.ts';
import type { Region, Ship, Terrain } from '../src/model.ts';
import {
  CELL_W,
  cellCenter,
  NEIGHBOURS,
  pixelToCell,
} from '../src/render/hex.ts';
import {
  driftRadius,
  isCompleteHarbor,
  isEffectiveLighthouse,
  isLandingSpot,
  lighthouseZone,
  representativeShip,
  shipIcon,
  shippingHover,
  shoreEdges,
  touchesOcean,
} from '../src/render/shipping.ts';

const region = (over: Partial<Region> = {}): Region => ({
  x: 0,
  y: 0,
  plane: 0,
  terrain: 'plains',
  ...over,
});

describe('shipping overlay rules', () => {
  it('harbor is complete at 25, lighthouse effective at 10', () => {
    expect(isCompleteHarbor(24)).toBe(false);
    expect(isCompleteHarbor(25)).toBe(true);
    expect(isEffectiveLighthouse(9)).toBe(false);
    expect(isEffectiveLighthouse(10)).toBe(true);
  });

  it('drift radius is log10(size)+1 hexes', () => {
    expect(driftRadius(10)).toBe(2);
    expect(driftRadius(100)).toBe(3);
    expect(driftRadius(1000)).toBe(4);
    expect(driftRadius(302_809)).toBeCloseTo(6.481, 3);
  });

  it('the lighthouse zone is the hexagonal disk of its drift radius', () => {
    // size 100 → radius 3 → 37 hexes, minus the tower's own land hex = 36
    const zone = lighthouseZone([region({ lighthouses: [{ size: 100 }] })]);
    expect(zone.cells).toHaveLength(36);
    const has = (x: number, y: number) =>
      zone.cells.some(([cx, cy]) => cx === x && cy === y);
    expect(has(0, 0)).toBe(false); // the tower hex is land, not washed
    expect(has(3, 0)).toBe(true); // three steps east: on the border
    expect(has(4, 0)).toBe(false); // one step too far
  });

  it('land regions stay out of the zone; the border runs along the coast', () => {
    // a second region inside the first tower's radius removes its hex
    const zone = lighthouseZone([
      region({ x: 0, y: 0, lighthouses: [{ size: 100 }] }),
      region({ x: 1, y: 0 }),
    ]);
    const has = (x: number, y: number) =>
      zone.cells.some(([cx, cy]) => cx === x && cy === y);
    expect(has(1, 0)).toBe(false); // land region: no wash
    expect(has(3, 0)).toBe(true); // the ring still grows past the land hex
    // (0,1) is a zone hex whose south-east neighbour is the land hex (1,0)
    // (axial: (0,1)+(1,-1)): that edge faces land and must be outlined
    expect(
      zone.outline.some((e) => e.x === 0 && e.y === 1 && e.edge === 5),
    ).toBe(true);
  });

  it('ocean and mahlstrom regions stay in the zone — they are water', () => {
    // ocean/mahlstrom hexes are real regions in a CR report; the wash must
    // cover them, only land regions are excluded
    const zone = lighthouseZone([
      region({ x: 0, y: 0, lighthouses: [{ size: 100 }] }),
      region({ x: 1, y: 0, terrain: 'ocean' }),
      region({ x: 0, y: 1, terrain: 'mahlstrom' }),
    ]);
    const has = (x: number, y: number) =>
      zone.cells.some(([cx, cy]) => cx === x && cy === y);
    expect(has(1, 0)).toBe(true); // ocean region: washed
    expect(has(0, 1)).toBe(true); // mahlstrom region: washed
    expect(has(0, 0)).toBe(false); // the tower's land hex: not washed
  });

  it('an ineffective lighthouse (size < 10) protects no hexes', () => {
    const zone = lighthouseZone([region({ lighthouses: [{ size: 9 }] })]);
    expect(zone.cells).toHaveLength(0);
    expect(zone.outline).toHaveLength(0);
  });

  it('overlapping lighthouse zones merge into one set, no hex twice', () => {
    // two towers three hexes apart, each radius 3: 37 + 37 = 74 if disjoint,
    // the overlap must remove the double count
    const zone = lighthouseZone([
      region({ x: 0, y: 0, lighthouses: [{ size: 100 }] }),
      region({ x: 3, y: 0, lighthouses: [{ size: 100 }] }),
    ]);
    expect(zone.cells.length).toBeLessThan(74);
    const keys = zone.cells.map(([x, y]) => `${x},${y}`);
    expect(new Set(keys).size).toBe(keys.length); // every hex exactly once
    expect(keys).toContain('1,0'); // a hex inside the overlap
  });

  it('the outline traces only the zone border, never an inner edge', () => {
    const zone = lighthouseZone([region({ lighthouses: [{ size: 100 }] })]);
    const at = (x: number, y: number) =>
      zone.outline.filter((e) => e.x === x && e.y === y);
    // a water hex next to the tower faces the land hex: that edge is outlined
    expect(at(1, 0).length).toBeGreaterThan(0);
    // a border hex has edges facing the outside
    expect(at(3, 0).length).toBeGreaterThan(0);
    // no outline edge may point at a neighbour that is itself in the zone
    const inZone = new Set(zone.cells.map(([x, y]) => `${x},${y}`));
    for (const e of zone.outline) {
      const [dx, dy] = NEIGHBOURS[e.edge]!;
      expect(inZone.has(`${e.x + dx},${e.y + dy}`)).toBe(false);
    }
  });

  it('Boot leaves a raft, Langboot a sailboat, everything else the trireme', () => {
    expect(shipIcon('Boot')).toBe('raft');
    expect(shipIcon('Langboot')).toBe('sailboat');
    expect(shipIcon('Drachenschiff')).toBe('trireme');
    expect(shipIcon('Trireme')).toBe('trireme');
    expect(shipIcon('Galeone')).toBe('trireme');
    expect(shipIcon('Karavelle')).toBe('trireme');
    expect(shipIcon('Ein unbekannter Typ')).toBe('trireme');
  });

  it('touchesOcean only counts a real ocean neighbour', () => {
    const r = region({ x: 5, y: 7 });
    expect(touchesOcean(r, () => undefined)).toBe(false);
    expect(touchesOcean(r, () => 'fog')).toBe(false);
    expect(touchesOcean(r, () => 'ocean')).toBe(true);
  });

  it('landing spot needs an ocean neighbour plus plains, forest or a finished harbor', () => {
    expect(isLandingSpot(region({ terrain: 'plains' }), true)).toBe(true);
    expect(isLandingSpot(region({ terrain: 'forest' }), true)).toBe(true);
    expect(isLandingSpot(region({ terrain: 'mountain' }), true)).toBe(false);
    expect(
      isLandingSpot(
        region({ terrain: 'mountain', harbor: { size: 25 } }),
        true,
      ),
    ).toBe(true);
    expect(
      isLandingSpot(
        region({ terrain: 'mountain', harbor: { size: 20 } }),
        true,
      ),
    ).toBe(false);
    // no ocean neighbour: unreachable by ship, however flat the hex is
    expect(isLandingSpot(region({ terrain: 'plains' }), false)).toBe(false);
  });

  it('the biggest hull represents the region, among equals the larger convoy', () => {
    const ships: Ship[] = [
      { typ: 'Boot', anzahl: 3 },
      { typ: 'Karavelle', anzahl: 12 },
      { typ: 'Trireme', anzahl: 12 },
    ];
    // both trireme-class at 12: the first stays
    expect(representativeShip(region({ ships }))?.typ).toBe('Karavelle');
    // the 3,-7 case from the real report: a lone Boot ahead of a lone
    // Trireme — the bigger hull wins, not the parse order
    expect(
      representativeShip(
        region({
          ships: [
            { typ: 'Boot', anzahl: 1 },
            { typ: 'Trireme', anzahl: 1 },
          ],
        }),
      )?.typ,
    ).toBe('Trireme');
    // a tied Boot and Langboot: the sailboat hull represents the region
    expect(
      representativeShip(
        region({
          ships: [
            { typ: 'Boot', anzahl: 1 },
            { typ: 'Langboot', anzahl: 1 },
          ],
        }),
      )?.typ,
    ).toBe('Langboot');
    // the bigger hull beats a bigger convoy of small ones
    expect(
      representativeShip(
        region({
          ships: [
            { typ: 'Boot', anzahl: 5 },
            { typ: 'Trireme', anzahl: 3 },
          ],
        }),
      )?.typ,
    ).toBe('Trireme');
    expect(representativeShip(region())).toBeNull();
  });

  it('builds the hover text from the parts', () => {
    expect(shippingHover(region({ harbor: { size: 25 } }))).toBe(
      'Hafen (Größe 25)',
    );
    expect(shippingHover(region({ harbor: { size: 12 } }))).toBe(
      'Hafen im Bau (Größe 12)',
    );
    expect(shippingHover(region({ lighthouses: [{ size: 100 }] }))).toBe(
      'Leuchtturm (Größe 100, Radius 3)',
    );
    expect(shippingHover(region({ lighthouses: [{ size: 4 }] }))).toBe(
      'Leuchtturm (Größe 4)',
    );
    expect(
      shippingHover(region({ lighthouses: [{ size: 1 }, { size: 10_000 }] })),
    ).toBe('2 Leuchttürme (größter 10000)');
    expect(
      shippingHover(region({ ships: [{ typ: 'Karavelle', anzahl: 77 }] })),
    ).toBe('Karavelle ×77');
    expect(shippingHover(region({ ships: [{ typ: 'Boot', anzahl: 1 }] }))).toBe(
      'Boot',
    );
    expect(
      shippingHover(
        region({
          ships: [
            { typ: 'Karavelle', anzahl: 12 },
            { typ: 'Boot', anzahl: 6 },
            { typ: 'Trireme', anzahl: 2 },
            { typ: 'Galeone', anzahl: 1 },
          ],
        }),
      ),
    ).toBe('21 Schiffe (Karavelle ×12, Boot ×6, Trireme ×2 +1 weitere)');
    expect(shippingHover(region())).toBeNull();
  });

  it('combines the parts with separators', () => {
    expect(
      shippingHover(
        region({
          harbor: { size: 25 },
          lighthouses: [{ size: 100 }],
          ships: [{ typ: 'Karavelle', anzahl: 77 }],
        }),
      ),
    ).toBe(
      'Hafen (Größe 25) · Leuchtturm (Größe 100, Radius 3) · Karavelle ×77',
    );
  });
});

/**
 * The real report the overlay design was decided against: every harbor sits on
 * land, landing spots exist, and every ship region has a representative.
 */
describe('real Report_1474.cr', () => {
  const path = fileURLToPath(
    new URL('./fixtures/real/Report_1474.cr', import.meta.url),
  );

  it.skipIf(!existsSync(path))(
    'keeps the invariants the overlays rely on',
    () => {
      const buffer = readFileSync(path);
      const decoded = decodeCr(
        buffer.buffer.slice(
          buffer.byteOffset,
          buffer.byteOffset + buffer.byteLength,
        ) as ArrayBuffer,
      );
      const summary = parseCr(decoded.text, decoded.charset);

      const byCell = new Map<string, Region>();
      for (const r of summary.regions) byCell.set(`${r.x},${r.y}`, r);
      const terrainAt = (x: number, y: number): Terrain | undefined =>
        byCell.get(`${x},${y}`)?.terrain;

      let harbors = 0;
      let landing = 0;
      let shipRegions = 0;
      for (const r of summary.regions) {
        if (r.harbor !== undefined) {
          harbors++;
          expect(r.terrain, `harbor at ${r.x},${r.y} is not on land`).not.toBe(
            'ocean',
          );
        }
        if (isLandingSpot(r, touchesOcean(r, terrainAt))) landing++;
        const rep = representativeShip(r);
        if (rep !== null) {
          shipRegions++;
          expect(rep.anzahl).toBeGreaterThanOrEqual(1);
        }
      }

      expect(harbors).toBe(78);
      expect(landing).toBeGreaterThan(0);
      expect(shipRegions).toBeGreaterThan(0);

      // the reported case: 3,-7 holds a lone Boot and a lone Trireme — the
      // bigger hull is the representative, the parse order must not decide
      const case37 = byCell.get('3,-7');
      expect(case37?.ships?.length).toBe(2);
      expect(representativeShip(case37!)?.typ).toBe('Trireme');
      expect(shipIcon(representativeShip(case37!)!.typ)).toBe('trireme');
    },
  );
});

describe('shoreEdges', () => {
  const at = (sea: [number, number][]) => (x: number, y: number) =>
    sea.some(([sx, sy]) => sx === x && sy === y) ? 'ocean' : 'plains';

  it('puts every edge into the ocean hex it belongs to', () => {
    const sea = [NEIGHBOURS[0]!, NEIGHBOURS[1]!, NEIGHBOURS[3]!];
    const edges = shoreEdges({ x: 0, y: 0 }, at([...sea]), 0.13);
    expect(
      edges.map(([ax, ay, bx, by]) => {
        const cell = pixelToCell((ax + bx) / 2, (ay + by) / 2);
        return [cell.x, cell.y];
      }),
    ).toEqual(sea);
  });

  it('closes around a one-hex island and stays off the land', () => {
    const edges = shoreEdges({ x: 0, y: 0 }, at([...NEIGHBOURS]), 0.13);
    const { px, py } = cellCenter(0, 0);
    const corners = new Map<string, number>();
    for (const [ax, ay, bx, by] of edges)
      for (const [x, y] of [
        [ax, ay],
        [bx, by],
      ] as const) {
        const key = `${x.toFixed(3)},${y.toFixed(3)}`;
        corners.set(key, (corners.get(key) ?? 0) + 1);
        expect(Math.hypot(x - px, y - py)).toBeGreaterThan(CELL_W / 2);
      }
    expect([...corners.values()]).toEqual([2, 2, 2, 2, 2, 2]);
  });

  it('has nothing to mark inland', () => {
    expect(shoreEdges({ x: 0, y: 0 }, at([]), 0.13)).toEqual([]);
  });
});
