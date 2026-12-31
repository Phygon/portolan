import { describe, expect, it } from 'vitest';
import { decodeMap, encodeMap } from '../src/cr/binary.ts';
import { parseCr } from '../src/cr/parse.ts';
import { monsterKind, monsterText } from '../src/render/monsters.ts';

const unit = (id: number, partei: number, typ: string, n: number) =>
  `EINHEIT ${id}\n${partei};Partei\n${n};Anzahl\n"${typ}";Typ\n`;

const CR = `VERSION 66
REGION 0 0
"Ozean";Terrain
${unit(1, 666, 'Seeschlangen', 1)}${unit(2, 666, 'Ghaste', 3)}${unit(3, 666, 'Ghaste', 4)}REGION 1 0
"Ebene";Terrain
${unit(4, 7, 'Wyrme', 1)}${unit(5, 666, 'Bauern', 9)}`;

describe('monsters', () => {
  const summary = parseCr(CR);
  const [sea, plain] = summary.regions;

  it('sums monster units per race and ignores player units', () => {
    expect(sea!.monsters).toEqual([
      { typ: 'Seeschlangen', anzahl: 1 },
      { typ: 'Ghaste', anzahl: 7 },
    ]);
    expect(plain!.monsters).toBeUndefined();
  });

  it('picks one sign by priority and names all in the text', () => {
    expect(monsterKind(sea!)).toBe('seaserpent');
    expect(monsterKind(plain!)).toBeNull();
    expect(monsterText(sea!)).toBe('Seeschlangen ×1, Ghaste ×7');
  });

  it('survives the binary round trip', () => {
    const back = decodeMap(encodeMap(summary)!);
    expect(back!.regions[0]!.monsters).toEqual(sea!.monsters);
  });
});
