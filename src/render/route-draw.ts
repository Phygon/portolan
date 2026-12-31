import type { Terrain } from '../model.ts';
import type { HexPos, RouteMode } from '../route/astar.ts';
import { ROUTE_DIRS, type Route } from '../route/route.ts';
import { cellCenter } from './hex.ts';
import { CHART_FONT, UI_FONT } from './map-style.ts';

// Taschenrechner route arrows: red like csmapfx's calculator route.
const ROUTE_ARROW = '#ff6257';
/** Sea routes read as water: the path line turns blue where land stays red. */
const PATH_SEA = '#4fb8ff';
/** Dark casing under route strokes so they remain visible on bright terrain. */
const PATH_CASING = '#10141c';
const CHART_ROUTE = {
  land: '#913d28',
  sea: '#356c70',
  halo: '#f0e2bd',
  ink: '#4a3018',
  paper: '#eadcb4',
} as const;
export type RouteRenderStyle = 'standard' | 'chart';
export type RouteRenderMode = RouteMode | 'mixed' | 'coast';
// Tiny margin (screen px) that keeps each arrow off the hex centres.
const ROUTE_PAD = 5;

function drawChartEnd(
  ctx: CanvasRenderingContext2D,
  scale: number,
  end: HexPos,
): void {
  const p = cellCenter(end.x, end.y);
  ctx.save();
  ctx.translate(p.px, p.py);
  ctx.scale(1 / scale, 1 / scale);
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fillStyle = CHART_ROUTE.paper;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = CHART_ROUTE.ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
  ctx.strokeStyle = CHART_ROUTE.land;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(6, 0);
  ctx.moveTo(0, -6);
  ctx.lineTo(0, 6);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 1.4, 0, Math.PI * 2);
  ctx.fillStyle = CHART_ROUTE.land;
  ctx.fill();
  ctx.restore();
}

/** Map-pin teardrop at a destination, in screen-constant icon space. */
export function drawPin(
  ctx: CanvasRenderingContext2D,
  scale: number,
  end: HexPos,
  color = ROUTE_ARROW,
): void {
  const p = cellCenter(end.x, end.y);
  ctx.save();
  ctx.translate(p.px, p.py);
  ctx.scale(1 / scale, 1 / scale);
  ctx.translate(-12, -22); // put the pin's tip on the hex centre
  ctx.beginPath();
  ctx.moveTo(12, 2);
  ctx.bezierCurveTo(8.13, 2, 5, 5.13, 5, 9);
  ctx.bezierCurveTo(5, 14.25, 12, 22, 12, 22);
  ctx.bezierCurveTo(12, 22, 19, 14.25, 19, 9);
  ctx.bezierCurveTo(19, 5.13, 15.87, 2, 12, 2);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#12161c';
  ctx.stroke();
  ctx.beginPath(); // the pin's hole
  ctx.arc(12, 9, 2.7, 0, Math.PI * 2);
  ctx.fillStyle = '#12161c';
  ctx.fill();
  ctx.restore();
}

/**
 * The auto-navigation path: one connected line through hex centres, with
 * arrowheads at direction changes. Previews are thinner, dashed and without
 * a destination pin; a blocked preview ends in a red cross.
 */
export function strokePath(
  ctx: CanvasRenderingContext2D,
  scale: number,
  path: HexPos[],
  mode: RouteRenderMode,
  preview: boolean,
  blocked: HexPos | null = null,
  terrainAt?: (x: number, y: number) => Terrain | undefined,
  style: RouteRenderStyle = 'standard',
): void {
  if (path.length === 0) return;
  const s = scale;
  const landColor = style === 'chart' ? CHART_ROUTE.land : ROUTE_ARROW;
  const seaColor = style === 'chart' ? CHART_ROUTE.sea : PATH_SEA;
  const color = mode === 'land' ? landColor : seaColor;
  const perStepColor =
    (mode === 'mixed' || mode === 'coast') && terrainAt !== undefined;
  const stepColor = (index: number): string => {
    if (!perStepColor || index < 0 || index >= path.length - 1) return color;
    const a = path[index]!;
    const b = path[index + 1]!;
    const src = terrainAt!(a.x, a.y);
    const dest = terrainAt!(b.x, b.y);
    const landOn = (terrain: Terrain | undefined): boolean =>
      terrain !== undefined && terrain !== 'ocean';
    return !landOn(src) || !landOn(dest) ? seaColor : landColor;
  };

  if (path.length >= 2) {
    const pts = path.map((c) => cellCenter(c.x, c.y));
    // indices worth stroking: the ends plus every direction change
    const turns: number[] = [0];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1]!;
      const b = pts[i]!;
      const c = pts[i + 1]!;
      const cross =
        (b.px - a.px) * (c.py - a.py) - (b.py - a.py) * (c.px - a.px);
      if (cross !== 0) turns.push(i);
    }
    turns.push(pts.length - 1);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (preview) {
      ctx.setLineDash([6 / s, 8 / s]);
      ctx.lineWidth = 3 / s;
      ctx.globalAlpha = 0.85;
    } else {
      ctx.lineWidth = 5 / s;
    }
    const trace = (): void => {
      ctx.beginPath();
      ctx.moveTo(pts[0]!.px, pts[0]!.py);
      for (const i of turns.slice(1)) ctx.lineTo(pts[i]!.px, pts[i]!.py);
    };
    // Mixed and coast-preferring paths are painted per step so land and sea
    // keep their own colours. The chart uses the same segmentation underneath
    // its parchment halo and dark ink casing.
    if (style === 'chart') {
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i]!.px, pts[i]!.py);
        ctx.lineTo(pts[i + 1]!.px, pts[i + 1]!.py);
        ctx.strokeStyle = CHART_ROUTE.halo;
        ctx.lineWidth = preview ? 9 / s : 13 / s;
        ctx.stroke();
        ctx.strokeStyle = CHART_ROUTE.ink;
        ctx.lineWidth = preview ? 6 / s : 9 / s;
        ctx.stroke();
        ctx.strokeStyle = stepColor(i);
        ctx.lineWidth = preview ? 3 / s : 5 / s;
        ctx.stroke();
      }
    } else if (perStepColor) {
      for (let i = 0; i < pts.length - 1; i++) {
        ctx.beginPath();
        ctx.moveTo(pts[i]!.px, pts[i]!.py);
        ctx.lineTo(pts[i + 1]!.px, pts[i + 1]!.py);
        ctx.strokeStyle = PATH_CASING;
        ctx.lineWidth = preview ? 7 / s : 9 / s;
        ctx.stroke();
        ctx.strokeStyle = stepColor(i);
        ctx.lineWidth = preview ? 3 / s : 5 / s;
        ctx.stroke();
      }
    } else {
      // Every standard route stroke gets a dark casing underneath.
      ctx.save();
      ctx.lineWidth = preview ? 7 / s : 9 / s;
      ctx.strokeStyle = PATH_CASING;
      trace();
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = color;
      trace();
      ctx.stroke();
    }

    // Arrowhead at each turn, pointing along the way out — committed path
    // only: the dashed preview stays a bare sketch.
    if (!preview) {
      const a0 = cellCenter(0, 0);
      const b0 = cellCenter(1, 0);
      const hexLen = Math.hypot(b0.px - a0.px, b0.py - a0.py);
      const headSize = Math.min(11 / s, hexLen * 0.45);
      for (const i of turns.slice(1, -1)) {
        ctx.fillStyle = stepColor(i);
        const a = pts[i]!;
        const b = pts[i + 1]!;
        const len = Math.hypot(b.px - a.px, b.py - a.py);
        if (len === 0) continue;
        const ux = (b.px - a.px) / len;
        const uy = (b.py - a.py) / len;
        const head = headSize;
        ctx.beginPath();
        ctx.moveTo(b.px, b.py);
        ctx.lineTo(
          b.px - ux * head - uy * head * 0.45,
          b.py - uy * head + ux * head * 0.45,
        );
        ctx.lineTo(
          b.px - ux * head + uy * head * 0.45,
          b.py - uy * head - ux * head * 0.45,
        );
        ctx.closePath();
        ctx.strokeStyle = style === 'chart' ? CHART_ROUTE.halo : PATH_CASING;
        ctx.lineWidth = style === 'chart' ? 4 / s : 1.5 / s;
        ctx.stroke();
        ctx.fill();
      }
    }
    ctx.restore();
  }
  if (!preview) {
    const end = path[path.length - 1]!;
    if (style === 'chart') drawChartEnd(ctx, s, end);
    else drawPin(ctx, s, end, stepColor(path.length - 2));
  }
  // A blocked preview ends in a red cross: this is as far as the mode got.
  if (preview && blocked) {
    const p = cellCenter(blocked.x, blocked.y);
    const r = 6 / s;
    ctx.save();
    ctx.strokeStyle = style === 'chart' ? CHART_ROUTE.halo : ROUTE_ARROW;
    ctx.lineWidth = style === 'chart' ? 7 / s : 3.5 / s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.px - r, p.py - r);
    ctx.lineTo(p.px + r, p.py + r);
    ctx.moveTo(p.px + r, p.py - r);
    ctx.lineTo(p.px - r, p.py + r);
    ctx.stroke();
    if (style === 'chart') {
      ctx.strokeStyle = CHART_ROUTE.land;
      ctx.lineWidth = 3.5 / s;
      ctx.beginPath();
      ctx.moveTo(p.px - r, p.py - r);
      ctx.lineTo(p.px + r, p.py + r);
      ctx.moveTo(p.px + r, p.py - r);
      ctx.lineTo(p.px - r, p.py + r);
      ctx.stroke();
    }
    ctx.restore();
  }
}

/** Draw the calculator route as one arrow per step and a numbered pause badge. */
export function drawRoute(
  ctx: CanvasRenderingContext2D,
  scale: number,
  route: Route,
  terrainAt: (x: number, y: number) => Terrain | undefined,
  style: RouteRenderStyle = 'standard',
): void {
  const s = scale;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Open water draws the walk in sea blue, land in route red.
  const landOn = (t: Terrain | undefined): boolean =>
    t !== undefined && t !== 'ocean';
  const landColor = style === 'chart' ? CHART_ROUTE.land : ROUTE_ARROW;
  const seaColor = style === 'chart' ? CHART_ROUTE.sea : PATH_SEA;
  let lastSea = false;
  for (const step of route.steps) {
    const d = ROUTE_DIRS[step.dir]!;
    const a = cellCenter(step.x, step.y);
    const b = cellCenter(step.x + d.dx, step.y + d.dy);
    const len = Math.hypot(b.px - a.px, b.py - a.py);
    const ux = (b.px - a.px) / len;
    const uy = (b.py - a.py) / len;
    const pad = Math.min(ROUTE_PAD / s, len * 0.2);
    const head = Math.min(11 / s, (len - 2 * pad) * 0.5);
    const tipX = b.px - ux * pad;
    const tipY = b.py - uy * pad;
    const baseX = tipX - ux * head;
    const baseY = tipY - uy * head;
    const startX = a.px + ux * pad;
    const startY = a.py + uy * pad;

    // A sea move touches open water at either end, including landings.
    const dest = terrainAt(step.x + d.dx, step.y + d.dy);
    const src = terrainAt(step.x, step.y);
    const seaStep = !landOn(dest) || !landOn(src);
    lastSea = seaStep;
    ctx.strokeStyle = seaStep ? seaColor : landColor;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.save();
    ctx.strokeStyle = style === 'chart' ? CHART_ROUTE.halo : PATH_CASING;
    ctx.lineWidth = style === 'chart' ? 13 / s : 9 / s;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(baseX, baseY);
    ctx.stroke();
    ctx.restore();
    if (style === 'chart') {
      ctx.strokeStyle = CHART_ROUTE.ink;
      ctx.lineWidth = 9 / s;
      ctx.beginPath();
      ctx.moveTo(startX, startY);
      ctx.lineTo(baseX, baseY);
      ctx.stroke();
      ctx.strokeStyle = seaStep ? seaColor : landColor;
    }
    ctx.lineWidth = 5 / s;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(baseX, baseY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(baseX - uy * head * 0.45, baseY + ux * head * 0.45);
    ctx.lineTo(baseX + uy * head * 0.45, baseY - ux * head * 0.45);
    ctx.closePath();
    ctx.strokeStyle = style === 'chart' ? CHART_ROUTE.halo : PATH_CASING;
    ctx.lineWidth = style === 'chart' ? 4 / s : 1.5 / s;
    ctx.stroke();
    ctx.fill();
  }

  const endTerrain = terrainAt(route.end.x, route.end.y);
  if (style === 'chart') drawChartEnd(ctx, s, route.end);
  else
    drawPin(
      ctx,
      s,
      route.end,
      lastSea || !landOn(endTerrain) ? seaColor : landColor,
    );

  // Numbered badges mark where each PAUSE ended a turn.
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let n = 0;
  for (const t of route.turnEnds) {
    const atEnd = t.x === route.end.x && t.y === route.end.y;
    const c = cellCenter(t.x, t.y);
    const bx = c.px;
    const by = c.py + (atEnd ? 14 / s : 0);
    ctx.beginPath();
    ctx.arc(bx, by, 9 / s, 0, Math.PI * 2);
    ctx.fillStyle = style === 'chart' ? CHART_ROUTE.paper : '#f5f7fa';
    ctx.fill();
    ctx.lineWidth = 2 / s;
    ctx.strokeStyle = style === 'chart' ? CHART_ROUTE.ink : '#12161c';
    ctx.stroke();
    ctx.fillStyle = style === 'chart' ? CHART_ROUTE.land : '#12161c';
    ctx.font =
      style === 'chart'
        ? `italic 700 ${11 / s}px ${CHART_FONT}`
        : `700 ${11 / s}px ${UI_FONT}`;
    ctx.fillText(String(++n), bx, by);
  }
  ctx.restore();
}
