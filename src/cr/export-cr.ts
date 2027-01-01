import { isTagLine, parseHeader, parseTag, trimStart } from './parse.ts';

/**
 * Writing the report back out with the island names the viewer typed.
 *
 * A typed name is a patch, not a rewrite: only the `Insel` tags of the `REGION`
 * blocks a patch names are added, replaced or removed. Ids,
 * names, terrain, borders, units and the order of the file stay as they are, so
 * the result is still the report that was opened plus a handful of lines.
 *
 * Because the block rules come from `parse.ts`, the patched text is read back as
 * the same map the viewer showed.
 */

/** One island: its plane, the hexes to tag with its name, and the name. */
export interface InselPatch {
  plane: number;
  cells: Iterable<{ x: number; y: number }>;
  /** hexes of the island whose old `Insel` tag has to go */
  drop?: Iterable<{ x: number; y: number }>;
  name: string;
}

export interface PatchedReport {
  text: string;
  /** region blocks that got an `Insel` tag */
  written: number;
  /** patches whose hexes were not in the text (a landmass of another map, or an older one) */
  skipped: number;
}

/** `"` would end the quoted value early, a newline would split the block. */
function sanitizeName(name: string): string {
  return name.replace(/["\r\n]/g, '').trim();
}

export function patchInselNames(
  text: string,
  patches: readonly InselPatch[],
): PatchedReport {
  /** `name: null` removes the tag */
  const wanted = new Map<string, { name: string | null; patch: number }>();
  patches.forEach((patch, index) => {
    const name = sanitizeName(patch.name);
    if (name)
      for (const cell of patch.cells)
        wanted.set(`${cell.x},${cell.y},${patch.plane}`, {
          name,
          patch: index,
        });
    for (const cell of patch.drop ?? [])
      wanted.set(`${cell.x},${cell.y},${patch.plane}`, {
        name: null,
        patch: index,
      });
  });

  if (wanted.size === 0) return { text, written: 0, skipped: patches.length };

  const lines = text.split('\n');
  const hit = new Set<number>();
  let written = 0;

  for (let i = 0; i < lines.length; i++) {
    const header = parseHeader(stripCarriage(lines[i]!));
    if (header?.type !== 'REGION') continue;

    const match = wanted.get(`${header.x},${header.y},${header.plane}`);
    if (!match) continue;
    hit.add(match.patch);
    if (match.name === null) {
      for (let j = i + 1; j < lines.length; j++) {
        const line = stripCarriage(lines[j]!);
        if (line.length === 0) continue;
        const stripped = trimStart(line);
        if (!isTagLine(stripped)) break;
        if (parseTag(stripped).key === 'Insel') lines.splice(j--, 1);
      }
      continue;
    }
    written++;

    // Walk the tags that belong to this region: an existing `Insel` is rewritten
    // in place, otherwise the new tag goes after the last one so it stays inside
    // the block.
    let insertAt = i + 1;
    let indent = /^\s*/.exec(lines[i]!)![0];
    let ending = carriage(lines[i]!); // the new line takes the ending of the file it is dropped into
    for (let j = i + 1; j < lines.length; j++) {
      const line = stripCarriage(lines[j]!);
      if (line.length === 0) continue;
      const stripped = trimStart(line);
      if (!isTagLine(stripped)) break; // a comment or the next block ends this region's tags
      insertAt = j + 1;
      indent = /^\s*/.exec(lines[j]!)![0];
      ending = carriage(lines[j]!);
      if (parseTag(stripped).key === 'Insel') {
        lines[j] = `${indent}"${match.name}";Insel${carriage(lines[j]!)}`;
        insertAt = -1; // rewritten in place: nothing to insert
        break;
      }
    }

    if (insertAt < 0) continue;
    lines.splice(insertAt, 0, `${indent}"${match.name}";Insel${ending}`);
    i = insertAt; // continue after the line just written
  }

  return {
    text: lines.join('\n'),
    written,
    skipped: patches.length - hit.size,
  };
}

function stripCarriage(line: string): string {
  return line.endsWith('\r') ? line.slice(0, -1) : line;
}

function carriage(line: string): string {
  return line.endsWith('\r') ? '\r' : '';
}
