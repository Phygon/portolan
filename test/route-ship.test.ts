import { describe, expect, it } from 'vitest';
import type { Terrain } from '../src/model.ts';
import { computeRouteCore } from '../src/route/compute.ts';
import { parseRoute, pathToTokens } from '../src/route/route.ts';
import { departureViolation, mayDepart } from '../src/route/ship.ts';

/** eine Ebene im Meer */
const island = (x: number, y: number): Terrain =>
  x === 0 && y === 0 ? 'plains' : 'ocean';

describe('ablegen und anlanden', () => {
  it('erlaubt die Küste und ihre Nachbarn, für alle sechs', () => {
    for (let coast = 0; coast < 6; coast++) {
      const allowed = [0, 1, 2, 3, 4, 5].filter((d) => mayDepart(coast, d));
      expect(allowed.sort()).toEqual(
        [(coast + 5) % 6, coast, (coast + 1) % 6].sort(),
      );
    }
  });

  it('führt von der Südostküste nur nach O, SO oder SW hinaus', () => {
    const res = computeRouteCore(
      { x: 0, y: 0 },
      { x: -2, y: 0 },
      false,
      undefined,
      island,
      false,
      false,
      { coast: 3 },
    );
    expect(res.ok && pathToTokens(res.path).split(' ')[0]).toBe('SW');
  });

  it('landet nicht in ungeeignetem Gelände', () => {
    const hills = (x: number, y: number): Terrain =>
      x === 2 && y === 0 ? 'highland' : 'ocean';
    const go = (canLandAt: () => boolean) =>
      computeRouteCore(
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        true,
        500,
        hills,
        false,
        false,
        { canLandAt },
      ).ok;
    expect(go(() => false)).toBe(false);
    expect(go(() => true)).toBe(true);
  });

  it('meldet eine getippte Richtung, auch nach einer Zwischenlandung', () => {
    const check = (line: string, start = { x: -1, y: 0 }) =>
      departureViolation(parseRoute(line, start)!, island, () => false, null);
    // von Westen gelandet: Westküste
    expect(check('ROUTE O O')).toBe('O');
    expect(check('ROUTE O W')).toBeNull();
  });
});
