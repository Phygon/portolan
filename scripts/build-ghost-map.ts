#!/usr/bin/env node
/**
 * Builds src/assets/ghost-map.svg: the faint map fragment that sits behind the
 * "drop a .cr file here" hint before any report is loaded.
 *
 * It is a real generated island (scripts/make-island.ts), so the placeholder shows
 * what the viewer is for instead of an empty box. The placeholder uses the
 * Seekarte palette and a simplified chart backdrop: night paper, wind net and
 * compass rose. The detailed canvas ink symbols are deliberately omitted: at
 * the opacity it is drawn with, they would only be noise.
 *
 * The island is Halmos, the same one as the committed fixture
 * test/fixtures/synthetic/halmos-grow-9042.cr (--algo grow --seed 9042 --cells 260).
 * Ocean cells that touch land are drawn too (ocean terrain colour), so the
 * fragment shows coast against water instead of floating in the void; deep
 * ocean is left out to keep the fragment compact.
 *
 *   node scripts/build-ghost-map.ts            writes src/assets/ghost-map.svg
 *   node scripts/build-ghost-map.ts --check    compare with the file on disk, no write
 *
 * The seed is fixed so the asset is the same on every build; test/ghost.test.ts
 * checks that the committed file still matches this script.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import type { Region, Terrain } from '../src/model.ts';
import { placeRose } from '../src/render/chart.ts';
import {
  cellCenter,
  cellToPixel,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
} from '../src/render/hex.ts';
import { cellId, resolveIslands } from '../src/render/islands.ts';
import { flatColor } from '../src/render/map-style.ts';
import { makeIsland } from './make-island.ts';

const ALGO = 'grow' as const;
const SEED = 9042;
const CELLS = 260;
const SEA_RINGS = 6;
const OUT = 'src/assets/ghost-map.svg'; // inside src/ so Vite bundles it (base './' stays relative)

// The SVG placeholder mirrors the chart's backdrop, not its canvas noise.
const PAPER = '#3a2e25';
const NET_INK = '#d8b67a';
const NET_GREEN = '#8fae86';
const NET_RED = '#d07a5c';
const CHART_INK = '#4a3018';

const island = makeIsland({
  algo: ALGO,
  seed: SEED,
  cells: CELLS,
  seaRings: SEA_RINGS,
  turn: 1500,
  volcano: true,
});
/* Ocean cells that touch land are included on purpose: they draw as
   ocean-coloured hexes so the island sits on water. Deep ocean is dropped so
   the fragment stays compact. */
const landKeys = new Set(
  island.regions
    .filter((r) => r.terrain !== 'ocean')
    .map((r) => `${r.x},${r.y}`),
);
const cells: Region[] = island.regions
  .filter(
    (r) =>
      r.terrain !== 'ocean' ||
      NEIGHBOURS.some(([dx, dy]) => landKeys.has(`${r.x + dx},${r.y + dy}`)),
  )
  .map((r) => {
    const region: Region = {
      x: r.x,
      y: r.y,
      plane: 0,
      terrain: r.terrain,
      id: r.id ?? '0',
    };
    if (r.name !== undefined) region.name = r.name;
    if (r.island !== undefined) region.island = r.island;
    return region;
  });
const byCell = new Map<number, Region>();
for (const r of cells) byCell.set(cellId(r.x, r.y), r);
const islands = resolveIslands(cells);
const isLand = (x: number, y: number): boolean =>
  islands.landmassOf.has(cellId(x, y));
const isWater = (terrain: Terrain): boolean =>
  terrain === 'ocean' || terrain === 'mahlstrom';

let minX = Infinity;
let minY = Infinity;
let maxX = -Infinity;
let maxY = -Infinity;
let centreMinX = Infinity;
let centreMinY = Infinity;
let centreMaxX = -Infinity;
let centreMaxY = -Infinity;
const centres: [number, number][] = [];
for (const r of cells) {
  const { px, py } = cellToPixel(r.x, r.y);
  minX = Math.min(minX, px);
  minY = Math.min(minY, py);
  maxX = Math.max(maxX, px + 64);
  maxY = Math.max(maxY, py + 64);
  const centre = cellCenter(r.x, r.y);
  centres.push([centre.px, centre.py]);
  centreMinX = Math.min(centreMinX, centre.px);
  centreMinY = Math.min(centreMinY, centre.py);
  centreMaxX = Math.max(centreMaxX, centre.px);
  centreMaxY = Math.max(centreMaxY, centre.py);
}

// Same layout rules as chart.ts: the rose goes into the largest gap, and the
// wind net has a centre node plus sixteen nodes on a circle around the map.
const rose = placeRose(centres, {
  minX: centreMinX,
  minY: centreMinY,
  maxX: centreMaxX,
  maxY: centreMaxY,
});
const middle: [number, number] = [
  (centreMinX + centreMaxX) / 2,
  (centreMinY + centreMaxY) / 2,
];
const ring = Math.max(
  900,
  Math.max(centreMaxX - centreMinX, centreMaxY - centreMinY) * 0.5,
);
const nodes: [number, number][] = [middle];
for (let i = 0; i < 16; i++) {
  const a = (i * Math.PI) / 8;
  nodes.push([middle[0] + Math.sin(a) * ring, middle[1] - Math.cos(a) * ring]);
}

// Include the backdrop in the viewBox; the paper then covers the whole image.
let viewMinX = minX - 8;
let viewMinY = minY - 8;
let viewMaxX = maxX + 8;
let viewMaxY = maxY + 8;
for (const [x, y] of nodes) {
  viewMinX = Math.min(viewMinX, x);
  viewMinY = Math.min(viewMinY, y);
  viewMaxX = Math.max(viewMaxX, x);
  viewMaxY = Math.max(viewMaxY, y);
}
viewMinX = Math.min(viewMinX, rose.x - rose.r);
viewMinY = Math.min(viewMinY, rose.y - rose.r);
viewMaxX = Math.max(viewMaxX, rose.x + rose.r);
viewMaxY = Math.max(viewMaxY, rose.y + rose.r);
const viewWidth = viewMaxX - viewMinX;
const viewHeight = viewMaxY - viewMinY;

function hexPoints(x: number, y: number): string {
  const { px, py } = cellToPixel(x, y);
  return HEX_VERTICES.map(([dx, dy]) => `${px + dx},${py + dy}`).join(' ');
}

const byTerrain = new Map<Terrain, string[]>();
for (const r of cells) {
  const list = byTerrain.get(r.terrain) ?? [];
  list.push(hexPoints(r.x, r.y));
  byTerrain.set(r.terrain, list);
}

function windNet(): string {
  const lines: string[] = [];
  nodes.forEach(([ax, ay], i) => {
    for (let j = i + 1; j < nodes.length; j++) {
      const [bx, by] = nodes[j]!;
      const step = i === 0 ? j - 1 : j - i;
      const main = i === 0 && step % 4 === 0;
      const color = main ? NET_INK : step % 2 === 0 ? NET_GREEN : NET_RED;
      lines.push(
        `<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="${color}" stroke-opacity="${main ? 0.4 : 0.26}" stroke-width="1.2"/>`,
      );
    }
  });
  return lines.join('');
}

function compassRose(): string {
  const { x, y, r } = rose;
  const circles = [0.72, 0.66, 0.28]
    .map(
      (q) =>
        `<circle r="${r * q}" fill="none" stroke="${NET_INK}" stroke-width="${Math.max(1, r / 90)}"/>`,
    )
    .join('');
  const star = (
    count: number,
    len: number,
    wide: number,
    turn: number,
    tone: string,
  ): string => {
    const parts: string[] = [];
    for (let i = 0; i < count; i++) {
      const angle = ((turn + (i * Math.PI * 2) / count) * 180) / Math.PI;
      for (const side of [-1, 1]) {
        parts.push(
          `<g transform="rotate(${angle})"><path d="M 0 ${-r * len} L ${side * r * wide} ${-r * wide} L 0 0 Z" fill="${side < 0 ? tone : PAPER}" stroke="${NET_INK}" stroke-width="${Math.max(1, r / 90)}"/></g>`,
        );
      }
    }
    return parts.join('');
  };
  const labels: readonly (readonly [string, number, number])[] = [
    ['N', 0, -1],
    ['O', 1, 0],
    ['S', 0, 1],
    ['W', -1, 0],
  ];
  const text = labels
    .map(
      ([label, dx, dy]) =>
        `<text x="${dx * r}" y="${dy * r}" fill="${NET_INK}" font-family="serif" font-size="${r * 0.2}" text-anchor="middle" dominant-baseline="central">${label}</text>`,
    )
    .join('');
  return `<g class="compass-rose" transform="translate(${x} ${y})" opacity="0.8">${circles}${star(8, 0.5, 0.07, Math.PI / 8, NET_RED)}${star(4, 0.64, 0.1, Math.PI / 4, NET_GREEN)}${star(4, 0.86, 0.12, 0, NET_INK)}${text}</g>`;
}

// A quiet ink coastline between known land and water, as in the chart style.
const coast: string[] = [];
for (const r of cells) {
  const id = cellId(r.x, r.y);
  const land = isLand(r.x, r.y);
  for (let k = 0; k < NEIGHBOURS.length; k++) {
    const [dx, dy] = NEIGHBOURS[k]!;
    const next = byCell.get(cellId(r.x + dx, r.y + dy));
    if (!next) continue;
    const nextId = cellId(next.x, next.y);
    if (id > nextId) continue; // draw each shared edge once
    const nextLand = isLand(next.x, next.y);
    if (!((land && isWater(next.terrain)) || (isWater(r.terrain) && nextLand)))
      continue;
    const [a, b] = NEIGHBOUR_EDGES[k]!;
    const [ax, ay] = HEX_VERTICES[a]!;
    const [bx, by] = HEX_VERTICES[b]!;
    const { px, py } = cellToPixel(r.x, r.y);
    coast.push(
      `<line x1="${px + ax}" y1="${py + ay}" x2="${px + bx}" y2="${py + by}"/>`,
    );
  }
}

const svg = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewMinX} ${viewMinY} ${viewWidth} ${viewHeight}" width="${viewWidth}" height="${viewHeight}">`,
  /* XML comments may not contain "--", so the flags are written without dashes. */
  `<!-- generated by scripts/build-ghost-map.ts algo=${ALGO} seed=${SEED} cells=${CELLS} sea=${SEA_RINGS} style=chart -->`,
  `<title>${island.name} - placeholder map fragment (Seekarte)</title>`,
  `<rect class="chart-paper" x="${viewMinX}" y="${viewMinY}" width="${viewWidth}" height="${viewHeight}" fill="${PAPER}"/>`,
  `<g class="wind-net" fill="none" stroke-linecap="round">${windNet()}</g>`,
  compassRose(),
  ...[...byTerrain.entries()].map(
    ([terrain, polygons]) =>
      `<g class="terrain-${terrain}" fill="${flatColor('chart', terrain)}" stroke="${CHART_INK}" stroke-opacity="0.2" stroke-width="1">` +
      polygons.map((points) => `<polygon points="${points}"/>`).join('') +
      `</g>`,
  ),
  `<g class="coast" fill="none" stroke="${CHART_INK}" stroke-opacity="0.65" stroke-width="1.4" stroke-linecap="round">${coast.join('')}</g>`,
  `</svg>`,
  '',
].join('\n');

if (process.argv.includes('--check')) {
  const onDisk = readFileSync(OUT, 'utf-8');
  if (onDisk !== svg) {
    console.error(
      `${OUT} is out of date - run: node scripts/build-ghost-map.ts`,
    );
    process.exitCode = 1;
  } else {
    console.log(`${OUT} matches seed ${SEED} (${cells.length} cells)`);
  }
} else {
  writeFileSync(OUT, svg, 'utf-8');
  console.log(
    `${OUT}: ${island.name}, ${cells.length} cells, ${(svg.length / 1024).toFixed(1)} KB`,
  );
}
