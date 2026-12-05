// CLI sanity check for the parser: `npm run inspect -- some.cr`
// Uses Node's built-in TypeScript type stripping (Node >= 23), no build step.
import { readFileSync } from 'node:fs';
import { decodeCr } from '../src/cr/decode.ts';
import { parseCr } from '../src/cr/parse.ts';

const path = process.argv[2];
if (!path) {
  console.error('usage: npm run inspect -- <file.cr>');
  process.exit(1);
}

const buffer = readFileSync(path);
const decoded = decodeCr(
  buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer,
);
const summary = parseCr(decoded.text, decoded.charset);

const terrain = new Map<string, number>();
for (const r of summary.regions)
  terrain.set(r.terrain, (terrain.get(r.terrain) ?? 0) + 1);

console.log(`${path}`);
console.log(`  charset   ${summary.charset}`);
console.log(`  game      ${summary.game ?? '?'}`);
console.log(`  turn      ${summary.turn ?? '?'}`);
console.log(`  planes    ${summary.planes.join(', ')}`);
console.log(
  `  regions   ${summary.regions.length} (${summary.regionsWithoutTerrain} with an unmapped terrain)`,
);
console.log(
  `  blocks    ${Object.entries(summary.blockCounts)
    .map(([t, n]) => `${t} ${n}`)
    .join(', ')}`,
);
console.log(
  `  terrain   ${[...terrain.entries()].map(([t, n]) => `${t} ${n}`).join(', ')}`,
);

const sample = summary.regions.filter((r) => r.name).slice(0, 3);
for (const r of sample)
  console.log(
    `  eg        (${r.x},${r.y}) p${r.plane} ${r.terrain} "${r.name}"`,
  );
