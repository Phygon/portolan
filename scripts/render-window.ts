// Dev tool: render a window of a CR map to SVG.
//   npm run render -- --file test/fixtures/real/<redacted>.cr --island 0,0 --rings 3 --out /tmp/island.svg
//   npm run render -- --file x.cr --window -10,-10,10,10 [--plane n] [--mark x,y]
// Geometry and terrain colours come from the same modules the canvas renderer uses.
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeCr } from '../src/cr/decode.ts';
import { parseCr } from '../src/cr/parse.ts';
import type { Region, Terrain } from '../src/model.ts';
import { TERRAIN_COLORS, TERRAIN_LABELS } from '../src/model.ts';
import {
  boundsOf,
  cellCenter,
  cellToPixel,
  HEX_VERTICES,
  NEIGHBOUR_EDGES,
  NEIGHBOURS,
} from '../src/render/hex.ts';
import {
  islandLabels,
  landmassEdges,
  resolveIslands,
} from '../src/render/islands.ts';

interface Args {
  file: string;
  plane: number;
  out: string;
  rings: number;
  window?: [number, number, number, number];
  island?: [number, number];
  /** second plane painted over the rendered one, e.g. --overlay 1 for fog */
  overlay?: number;
  /** landmass to paint the way the viewer highlights it on hover */
  mark?: [number, number];
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const take = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const nums = (s: string | undefined, count: number): number[] | undefined => {
    if (!s) return undefined;
    const parts = s.split(',').map((p) => Number(p));
    if (parts.length !== count || parts.some((n) => !Number.isFinite(n))) {
      console.error(`bad value: ${s}`);
      process.exit(1);
    }
    return parts;
  };
  const file = take('--file');
  if (!file) {
    console.error(
      'usage: npm run render -- --file <cr> (--island x,y | --window x0,y0,x1,y1) [--rings n] [--plane n] [--overlay n] [--mark x,y] [--labels] [--out file.svg]',
    );
    process.exit(1);
  }
  const island = nums(take('--island'), 2) as [number, number] | undefined;
  const window = nums(take('--window'), 4) as
    | [number, number, number, number]
    | undefined;
  const mark = nums(take('--mark'), 2) as [number, number] | undefined;
  if (!island && !window) {
    console.error('give --island x,y or --window x0,y0,x1,y1');
    process.exit(1);
  }
  return {
    file,
    plane: Number(take('--plane') ?? '0'),
    out: take('--out') ?? '/tmp/portolan-window.svg',
    rings: Number(take('--rings') ?? '3'),
    ...(window ? { window } : {}),
    ...(island ? { island } : {}),
    ...(take('--overlay') !== undefined
      ? { overlay: Number(take('--overlay')) }
      : {}),
    ...(mark ? { mark } : {}),
  };
}

const opts = parseArgs();
const buffer = readFileSync(opts.file);
const decoded = decodeCr(
  buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer,
);
const report = parseCr(decoded.text, decoded.charset);

const byCell = new Map<string, Region>();
for (const r of report.regions) {
  if (r.plane === opts.plane) byCell.set(`${r.x},${r.y}`, r);
}
const at = (x: number, y: number): Region | undefined =>
  byCell.get(`${x},${y}`);

/** Same land rule as the viewer and csmapfx: everything but Ozean, Mahlstrom, Feuerwand. */
const islands = resolveIslands([...byCell.values()]);
const islandOf = (x: number, y: number) => islands.islandAt(x, y);

const overlayCell = new Map<string, Region>();
if (opts.overlay !== undefined) {
  for (const r of report.regions) {
    if (r.plane === opts.overlay) overlayCell.set(`${r.x},${r.y}`, r);
  }
}

// Window: given explicitly, or the island under (--island x,y) plus `--rings` of sea.
let cells: [number, number][] = [];
let island: Set<string> | undefined;

if (opts.window) {
  const [x0, y0, x1, y1] = opts.window;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) cells.push([x, y]);
} else {
  const [sx, sy] = opts.island!;
  const start = islandOf(sx, sy);
  if (!start) {
    console.error(
      `(${sx},${sy}) is not land (${at(sx, sy)?.terrain ?? 'no region'})`,
    );
    process.exit(1);
  }
  island = new Set(start.cells.map((r) => `${r.x},${r.y}`));

  const seen = new Set<string>();
  const ringOf = (from: [number, number][]): [number, number][] => {
    const out: [number, number][] = [];
    for (const [x, y] of from) {
      for (const [dx, dy] of NEIGHBOURS) {
        const nx = x + dx;
        const ny = y + dy;
        const key = `${nx},${ny}`;
        if (!seen.has(key) && !island!.has(key)) {
          seen.add(key);
          out.push([nx, ny]);
        }
      }
    }
    return out;
  };

  const land = start.cells.map((r) => [r.x, r.y] as [number, number]);
  cells = land.slice();
  let ring = ringOf(land);
  for (let r = 0; r < opts.rings; r++) {
    cells.push(...ring);
    ring = ringOf(ring);
  }
}

const bounds = boundsOf(cells.map(([x, y]) => ({ x, y })));
const PAD = 24;
const HEADER = 46;
const FOOTER = 46;
const width = bounds.maxX - bounds.minX + PAD * 2;
const height = bounds.maxY - bounds.minY + PAD * 2 + HEADER + FOOTER;
const shiftX = PAD - bounds.minX;
const shiftY = PAD + HEADER - bounds.minY;

const esc = (s: string): string =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const readable = (hex: string): string => {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55
    ? '#12161f'
    : '#f2f5fa';
};

// Labels turn into mush once a window carries thousands of hexes; --labels forces them.
const showLabels = process.argv.includes('--labels') || cells.length <= 900;

const shapes: string[] = [];
const overlays: string[] = [];
const overlayCounts = new Map<Terrain, number>();
const coasts: string[] = [];
const texts: string[] = [];
const counts = new Map<Terrain, number>();

for (const [x, y] of cells) {
  const region = at(x, y);
  const terrain = region?.terrain;
  const { px, py } = cellToPixel(x, y);
  const points = HEX_VERTICES.map(([vx, vy]) => `${px + vx},${py + vy}`).join(
    ' ',
  );
  const fill = terrain ? TERRAIN_COLORS[terrain] : '#20242c';
  if (terrain) counts.set(terrain, (counts.get(terrain) ?? 0) + 1);
  const onIsland = island?.has(`${x},${y}`) ?? false;

  shapes.push(
    // SVG 1.1 has no rgba(): Inkscape reads it as an invalid colour and paints
    // black, so alpha goes in the *-opacity attributes instead.
    `<polygon points="${points}" fill="${fill}" stroke="#080a0e" stroke-opacity="0.55" stroke-width="1"/>`,
  );

  if (islandOf(x, y)) {
    // Coastline: every hex edge that faces water or an unknown cell. Edges of the
    // island we were asked about get the heavier, warmer line.
    const stroke = onIsland ? '#f7edd6' : '#c3cfdc';
    const w = onIsland ? 3 : 1.6;
    NEIGHBOURS.forEach(([dx, dy], i) => {
      if (islandOf(x + dx, y + dy)) return;
      const [a, b] = NEIGHBOUR_EDGES[i]!;
      const va = HEX_VERTICES[a]!;
      const vb = HEX_VERTICES[b]!;
      coasts.push(
        `<line x1="${px + va[0]}" y1="${py + va[1]}" x2="${px + vb[0]}" y2="${py + vb[1]}" ` +
          `stroke="${stroke}" stroke-width="${w}"/>`,
      );
    });
  }

  const over =
    opts.overlay !== undefined ? overlayCell.get(`${x},${y}`) : undefined;
  if (over?.terrain) {
    const overColor = TERRAIN_COLORS[over.terrain];
    overlayCounts.set(over.terrain, (overlayCounts.get(over.terrain) ?? 0) + 1);
    overlays.push(
      `<polygon points="${points}" fill="${overColor}" fill-opacity="0.78" stroke="#f7edd6" ` +
        `stroke-width="1.2" stroke-dasharray="5 3"/>`,
    );
  }

  const c = cellCenter(x, y);
  const name = showLabels ? (over?.name ?? region?.name) : undefined;
  if (name) {
    texts.push(
      `<text x="${c.px}" y="${c.py - 2}" fill="${readable(fill)}" font-size="11" font-weight="600" ` +
        `text-anchor="middle">${esc(name.length > 16 ? `${name.slice(0, 15)}…` : name)}</text>`,
    );
  }
  if (showLabels) {
    texts.push(
      `<text x="${c.px}" y="${c.py + 14}" fill="${name ? readable(fill) : '#9fb3c8'}" font-size="9" ` +
        `text-anchor="middle" opacity="${name ? 0.7 : 0.65}">${x},${y}</text>`,
    );
  }
}

// Landmasses the window touches, same rule as the viewer's hover highlight.
const landSet = new Set<string>();
const visible = new Set<number>();
for (const [x, y] of cells) {
  const landmass = islandOf(x, y);
  if (!landmass) continue;
  landSet.add(`${x},${y}`);
  visible.add(landmass.id);
}
const components = visible.size;

// Named landmasses (`Insel` tags), flood rule identical to the viewer.
const namedIslands = islandLabels([...byCell.values()]).filter(
  (l) =>
    l.x >= bounds.minX &&
    l.x <= bounds.maxX &&
    l.y >= bounds.minY &&
    l.y <= bounds.maxY,
);
const islandTexts = namedIslands.map(
  (l) =>
    `<text x="${l.x}" y="${l.y}" text-anchor="middle" font-size="24" font-weight="600" ` +
    `fill="#f4ead6" stroke="#12161f" stroke-width="5" stroke-linejoin="round" paint-order="stroke">${esc(l.name)}</text>`,
);

// --mark draws the landmass the way hovering it marks it in the viewer.
const marked = opts.mark ? islandOf(opts.mark[0], opts.mark[1]) : undefined;
if (opts.mark && !marked) {
  console.error(`--mark (${opts.mark[0]},${opts.mark[1]}) is not land`);
  process.exit(1);
}
const markFill: string[] = [];
const markEdge: string[] = [];
if (marked) {
  for (const r of marked.cells) {
    const { px, py } = cellToPixel(r.x, r.y);
    const points = HEX_VERTICES.map(([vx, vy]) => `${px + vx},${py + vy}`).join(
      ' ',
    );
    markFill.push(`<polygon points="${points}"/>`);
  }
  for (const [x1, y1, x2, y2] of landmassEdges(
    marked.cells,
    (x, y) => islandOf(x, y)?.id === marked.id,
  )) {
    markEdge.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
  }
}

const centerMarker = opts.island
  ? (() => {
      const c = cellCenter(opts.island[0], opts.island[1]);
      return `<circle cx="${c.px}" cy="${c.py}" r="31" fill="none" stroke="#ff5252" stroke-width="2.5" stroke-dasharray="7 4"/>`;
    })()
  : '';

// Legend of the terrains in the window.
const legend: string[] = [];
let lx = PAD;
const legendEntries = [
  ...[...counts.entries()].map(
    ([t, n]) => [t, n, ''] as [Terrain, number, string],
  ),
  ...[...overlayCounts.entries()].map(
    ([t, n]) => [t, n, ` (Ebene ${opts.overlay})`] as [Terrain, number, string],
  ),
].sort((a, b) => b[1] - a[1]);
for (const [terrain, count, suffix] of legendEntries) {
  const label = (TERRAIN_LABELS[terrain] ?? terrain) + suffix;
  legend.push(
    `<rect x="${lx}" y="${height - 28}" width="13" height="13" fill="${TERRAIN_COLORS[terrain]}" stroke="#080a0e" stroke-opacity="0.6"/>`,
  );
  legend.push(
    `<text x="${lx + 18}" y="${height - 17}" fill="#c9d4e3" font-size="11">${esc(label)} ${count}</text>`,
  );
  lx += 18 + (label.length + String(count).length + 1) * 6.6 + 26;
}

const title = island
  ? `${island.size} Landhexen um (${opts.island![0]},${opts.island![1]})`
  : `Fenster ${opts.window!.join(',')}`;
const subtitle =
  `${cells.length - landSet.size} Ozean · ${components} Landmassen im Fenster` +
  (namedIslands.length
    ? ` · benannte Inseln: ${namedIslands
        .slice(0, 6)
        .map((l) => l.name)
        .join(
          ', ',
        )}${namedIslands.length > 6 ? ` +${namedIslands.length - 6}` : ''}`
    : '') +
  (marked
    ? ` · markiert: ${marked.name ?? 'Insel'} (${marked.cells.length} Hexen)`
    : '') +
  (opts.overlay !== undefined
    ? ` · Overlay Ebene ${opts.overlay}: ${[...overlayCounts].map(([t, n]) => `${TERRAIN_LABELS[t] ?? t} ${n}`).join(', ')}`
    : '');

const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<rect width="${width}" height="${height}" fill="#0b0e13"/>
<text x="${PAD}" y="22" fill="#e8edf4" font-size="15" font-weight="600">${esc(title)}</text>
<text x="${PAD}" y="38" fill="#8a97a8" font-size="11">${esc(subtitle)} · ${esc(opts.file.split('/').pop() ?? opts.file)} · Runde ${report.turn ?? '?'} · ${opts.window ? 'Fenster' : `${opts.rings} Ozeanringe`} · Ebene ${opts.plane}</text>
<g transform="translate(${shiftX},${shiftY})">
${shapes.join('\n')}
<g fill="none" stroke-linecap="round">${coasts.join('\n')}</g>
<g fill="#f6e0a6" fill-opacity="0.22">${markFill.join('\n')}</g>
<g fill="none" stroke="#ffd98a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${markEdge.join('\n')}</g>
${overlays.join('\n')}
${centerMarker}
${islandTexts.join('\n')}
${texts.join('\n')}
</g>
${legend.join('\n')}
</svg>
`;

writeFileSync(opts.out, svg);
console.log(
  `${opts.out}  ${width}x${height}  ${cells.length} hex${island ? ` (${island.size} Land)` : ''}`,
);
