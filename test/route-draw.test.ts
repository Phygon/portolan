import { describe, expect, it } from 'vitest';

import type { Terrain } from '../src/model.ts';
import { drawRoute, strokePath } from '../src/render/route-draw.ts';
import type { Route } from '../src/route/route.ts';

function recordingContext() {
  const strokes: string[] = [];
  const fills: string[] = [];
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    closePath() {},
    arc() {},
    translate() {},
    scale() {},
    fillText() {},
    stroke() {
      strokes.push(ctx.strokeStyle);
    },
    fill() {
      fills.push(ctx.fillStyle);
    },
  };
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    strokes,
    fills,
  };
}

describe('route drawing styles', () => {
  it('uses parchment, ink and muted land/sea colours in chart mode', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    const land = recordingContext();
    strokePath(land.ctx, 1, path, 'land', true, null, undefined, 'chart');
    expect(
      land.strokes.filter(
        (color) => color !== '#f0e2bd' && color !== '#4a3018',
      ),
    ).toEqual(['#913d28', '#913d28']);

    const sea = recordingContext();
    strokePath(sea.ctx, 1, path, 'sea', true, null, undefined, 'chart');
    expect(
      sea.strokes.filter((color) => color !== '#f0e2bd' && color !== '#4a3018'),
    ).toEqual(['#356c70', '#356c70']);

    const standard = recordingContext();
    strokePath(standard.ctx, 1, path, 'land', true);
    expect(standard.strokes).toEqual(['#10141c', '#ff6257']);
  });

  it('draws a compass mark and parchment pause badge for chart routes', () => {
    const { ctx, strokes, fills } = recordingContext();
    const route: Route = {
      start: { x: 0, y: 0 },
      steps: [{ x: 0, y: 0, dir: 2, paused: false }],
      turnEnds: [{ x: 0, y: 0 }],
      end: { x: 1, y: 0 },
    };
    const terrainAt = (x: number): Terrain => (x === 1 ? 'ocean' : 'plains');

    drawRoute(ctx, 1, route, terrainAt, 'chart');

    expect(strokes).toContain('#f0e2bd');
    expect(strokes).toContain('#4a3018');
    expect(strokes).toContain('#356c70');
    expect(fills).toContain('#eadcb4');
    expect(fills).toContain('#913d28');
  });

  it('colours mixed and coast paths per hex', () => {
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    const terrainAt = (x: number): Terrain => (x === 2 ? 'ocean' : 'plains');

    for (const mode of ['mixed', 'coast'] as const) {
      const standard = recordingContext();
      strokePath(standard.ctx, 1, path, mode, true, null, terrainAt);
      expect(standard.strokes.filter((color) => color !== '#10141c')).toEqual([
        '#ff6257',
        '#4fb8ff',
      ]);

      const chart = recordingContext();
      strokePath(chart.ctx, 1, path, mode, true, null, terrainAt, 'chart');
      expect(
        chart.strokes.filter(
          (color) => color !== '#f0e2bd' && color !== '#4a3018',
        ),
      ).toEqual(['#913d28', '#356c70']);
    }
  });
});
