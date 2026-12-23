import { describe, expect, it } from 'vitest';
import {
  EXPR_HELP,
  type ExprVars,
  evaluateExpression,
  failedTokenRange,
  regionAttrMatches,
  regionHasAttr,
} from '../src/route/expr.ts';

const ok = (input: string): number => {
  const result = evaluateExpression(input);
  if (!result.ok)
    throw new Error(
      `expected a value for ${JSON.stringify(input)}, got: ${result.error}`,
    );
  return result.value;
};

describe('expression evaluator', () => {
  it('computes plain arithmetic', () => {
    expect(ok('1+1')).toBe(2);
    expect(ok('42')).toBe(42);
    expect(ok('2.5 * 4')).toBe(10);
    expect(ok('7/2')).toBe(3.5);
    expect(ok('7%3')).toBe(1);
  });

  it('honours precedence and parentheses', () => {
    expect(ok('3+4*2')).toBe(11);
    expect(ok('(3+4)*2')).toBe(14);
    expect(ok('12*(3+4)')).toBe(84);
    expect(ok('2+3*4-10/5')).toBe(12);
  });

  it('handles unary minus and right-associative ^', () => {
    expect(ok('-3+3')).toBe(0);
    expect(ok('--4')).toBe(4);
    expect(ok('2^3^2')).toBe(512); // 2^(3^2), not (2^3)^2
    expect(ok('2^3*2')).toBe(16);
    expect(ok('-2^2')).toBe(-4); // unary binds looser than ^
  });

  it('computes sqrt', () => {
    expect(ok('sqrt(16)')).toBe(4);
    expect(ok('sqrt(2)*sqrt(2)')).toBeCloseTo(2);
    expect(ok('SQRT(9)')).toBe(3);
  });

  it('accepts decimals and exponents', () => {
    expect(ok('.5+0.5')).toBe(1);
    expect(ok('1e3+1')).toBe(1001);
  });

  it('asks for the route keyword before bare directions', () => {
    for (const line of ['o', 'o o', 'nw NO', 'e e']) {
      expect(evaluateExpression(line)).toEqual({
        ok: false,
        error: 'ROUTE oder NACH fehlt',
      });
    }
    expect(evaluateExpression('e')).toMatchObject({ ok: true });
  });

  it('names the word that follows whitespace', () => {
    for (const [line, word] of [
      ['ans 5', 'Zahl „5“'],
      ['5 ans', 'Wort „ans“'],
      ['ans ans', 'Wort „ans“'],
      ['5 pi', 'Wort „pi“'],
    ] as const) {
      expect(evaluateExpression(line, { ans: 7 })).toMatchObject({
        ok: false,
        error: expect.stringContaining(word),
      });
    }
    expect(evaluateExpression('sqrt (16) + ans', { ans: 1 })).toEqual({
      ok: true,
      value: 5,
    });
  });

  it('refuses to join two numbers across whitespace', () => {
    for (const line of ['1 2', '10 000+1', '1 + 2 3', '1 .5']) {
      expect(evaluateExpression(line)).toMatchObject({
        ok: false,
        error: expect.stringContaining('Unerwartete Zahl'),
      });
    }
    expect(evaluateExpression(' 1 + 2 ')).toEqual({ ok: true, value: 3 });
    const result = evaluateExpression('1 + 2 3.5');
    expect(result).toMatchObject({
      error: 'Unerwartete Zahl „3.5“ (Zeichen 4)',
    });
    expect(failedTokenRange('1 + 2 3.5', result)).toEqual({ start: 6, len: 3 });
  });

  it('reports errors as values', () => {
    expect(evaluateExpression('1/0')).toMatchObject({ ok: false });
    expect(evaluateExpression('1%0')).toMatchObject({ ok: false });
    expect(evaluateExpression('(1+2')).toMatchObject({ ok: false });
    expect(evaluateExpression('12abc')).toMatchObject({ ok: false });
    expect(evaluateExpression('sqrt(-1)')).toMatchObject({ ok: false });
    expect(evaluateExpression('sqrt 4')).toMatchObject({ ok: false });
    expect(evaluateExpression('')).toMatchObject({ ok: false, error: '' }); // nothing typed
    expect(evaluateExpression('hallo')).toMatchObject({ ok: false });
  });
});

describe('failedTokenRange', () => {
  const bad = (input: string) =>
    failedTokenRange(input, evaluateExpression(input));

  it('pills the word around the offending character', () => {
    expect(bad('1+2+KÄSE')).toEqual({ start: 4, len: 4 });
    expect(bad('hallo')).toEqual({ start: 0, len: 5 });
  });

  it('maps the stripped-text position back through whitespace', () => {
    expect(bad('1 + 2 + Käse')).toEqual({ start: 8, len: 4 });
    expect(bad('1+2+3 + abc')).toEqual({ start: 8, len: 3 });
  });

  it('pills the single character when the operator is the offender', () => {
    expect(bad('sqrt 4')).toEqual({ start: 0, len: 4 }); // the sqrt keyword
    expect(bad('1+2+)')).toEqual({ start: 4, len: 1 }); // the stray paren
  });

  it('marks nothing for fine lines, semantic errors and unfinished lines', () => {
    expect(bad('2+2')).toBeNull();
    // a line that merely runs out of input is still being typed, not wrong
    expect(bad('1+')).toBeNull();
    expect(bad('(1+2')).toBeNull();
    expect(bad('sqrt')).toBeNull();
    expect(bad('min(')).toBeNull();
    expect(bad('1/0')).toBeNull(); // division by zero has no token to blame
    expect(bad('sqrt(-1)')).toBeNull();
    expect(bad('')).toBeNull();
  });
});

describe('variables, constants and functions', () => {
  const world = { ans: 5, x: -3, y: 4, plane: 1 };
  const v = (input: string): number => {
    const result = evaluateExpression(input, world);
    if (!result.ok)
      throw new Error(
        `expected a value for ${JSON.stringify(input)}, got: ${result.error}`,
      );
    return result.value;
  };

  it('resolves the variables and stays case-insensitive', () => {
    expect(v('x')).toBe(-3);
    expect(v('y * 2')).toBe(8);
    expect(v('plane')).toBe(1);
    expect(v('ans + 1')).toBe(6);
    expect(v('AVG(2, 4)')).toBe(3);
    expect(v(' min( 1 , 2 ) ')).toBe(1);
  });

  it('says so when a variable is not set', () => {
    const result = evaluateExpression('x');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('x ist nicht gesetzt');
    expect(failedTokenRange('x', result)).toEqual({ start: 0, len: 1 });
  });

  it('computes constants and the function set', () => {
    expect(v('pi')).toBeCloseTo(Math.PI);
    expect(v('e')).toBe(Math.E);
    expect(v('min(3, 1, 2)')).toBe(1);
    expect(v('max(3, 1, 2)')).toBe(3);
    expect(v('avg(1, 2, 6)')).toBe(3);
    expect(v('sum(1, 2, 6)')).toBe(9);
    expect(v('sum(1,2,3.)')).toBe(6);
    expect(v('3.')).toBe(3);
    expect(v('.5')).toBe(0.5);
    expect(v('SUM(2, 2)')).toBe(4);
    expect(v('median(1, 2, 6)')).toBe(2);
    expect(v('median(1, 2, 6, 9)')).toBe(4);
    expect(v('MEDIAN(3)')).toBe(3);
    expect(v('abs(-2)')).toBe(2);
    expect(v('sign(-9)')).toBe(-1);
    expect(v('sign(0)')).toBe(0);
    expect(v('log(1000)')).toBe(3); // base 10, ln is the natural one
    expect(v('log2(8)')).toBe(3);
    expect(v('ln(e)')).toBe(1);
    expect(v('round(2.5)')).toBe(3);
    expect(v('floor(2.9)')).toBe(2);
    expect(v('ceil(2.1)')).toBe(3);
  });

  it('rejects empty and wrong-arity argument lists', () => {
    expect(evaluateExpression('abs()').ok).toBe(false);
    expect(evaluateExpression('sum()').ok).toBe(false);
    expect(evaluateExpression('median()').ok).toBe(false);
    expect(evaluateExpression('abs(1,2)').ok).toBe(false);
    expect(evaluateExpression('sqrt 4').ok).toBe(false); // needs its parens
    expect(evaluateExpression('log(0)').ok).toBe(false);
    expect(evaluateExpression('log2(0)').ok).toBe(false);
    expect(evaluateExpression('ln(-2)').ok).toBe(false);
    const unknown = evaluateExpression('hallo');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(unknown.error).toContain('Unbekanntes Wort');
  });
});

describe('REGION attributes', () => {
  const world: ExprVars = {
    region: { Bauern: 6000, Silber: 250 },
    regionAt: (x, y, plane) => {
      const p = plane ?? 0; // ohne Ebene: die aktuelle — hier 0
      if (x === 12 && y === 34 && p === 0) return { Bauern: 7 };
      if (x === 99 && p === 0) return {};
      return undefined;
    },
  };
  const r = (input: string): number => {
    const result = evaluateExpression(input, world);
    if (!result.ok)
      throw new Error(
        `expected a value for ${JSON.stringify(input)}, got: ${result.error}`,
      );
    return result.value;
  };
  const err = (input: string): string => {
    const result = evaluateExpression(input, world);
    if (result.ok) throw new Error(`expected an error for ${input}`);
    return result.error;
  };

  it('reads the selected region and the region at coordinates', () => {
    expect(r('REGION.Bauern')).toBe(6000);
    expect(r('REGION.Silber * 10 + REGION.Bauern')).toBe(8500); // * binds tighter
    expect(r('region.bauern')).toBe(6000);
    expect(r('REGION[12,34].Bauern')).toBe(7);
    expect(r('REGION[11+1,34].Bauern')).toBe(7); // indices are expressions
    expect(r('REGION[12,34,0].Bauern')).toBe(7);
    expect(r('REGION[11+1,33+1,0].Bauern')).toBe(7); // the plane too
    expect(r('REGION[12,34].Bauern + REGION.Bauern')).toBe(6007);
  });

  it('folds case and umlauts like Vorlage — but does not expand ae', () => {
    const w: ExprVars = { region: { Bäume: 100, Baeume: 50 } };
    const ae = evaluateExpression('REGION.BAEUME', w);
    expect(ae.ok && ae.value).toBe(50); // case alone
    const folded = evaluateExpression('REGION.Bäume', w);
    expect(folded.ok && folded.value).toBe(100); // ä folds to a — the umlaut tag
    // the fold reduces umlauts, it does not expand ae: „Baeume“ is its own name
    expect(
      evaluateExpression('REGION.Bäume', { region: { Baeume: 1 } }).ok,
    ).toBe(false);
  });

  it('says what is missing', () => {
    const noSel = evaluateExpression('REGION.Bauern'); // no selection at all
    expect(noSel.ok).toBe(false);
    if (!noSel.ok) expect(noSel.error).toContain('REGION ist nicht gesetzt');

    expect(err('REGION.Käse')).toContain('Unbekanntes Attribut „Käse“');
    // a region without tags is found; its tags are simply none
    expect(err('REGION[99,0].Bauern')).toContain('in Region 99,0');
    expect(err('REGION[98,98].Bauern')).toContain('nicht gefunden');
    // der dritte Index nennt die Ebene genau
    expect(err('REGION[12,34,1].Bauern')).toContain('Ebene 1 nicht gefunden');
    expect(err('REGION[12,34,0].Käse')).toContain('in Region 12,34 Ebene 0');

    expect(err('REGION')).toContain('REGION braucht ein Attribut');
    expect(err('REGION[1')).toContain('zwei Koordinaten');
    expect(err('REGION[12,34')).toContain('Klammer fehlt');
    expect(err('REGION.')).toContain('Attributname');

    // the prefix is mandatory: a bare attribute name is no name
    const bare = evaluateExpression('Bauern', world);
    expect(bare.ok).toBe(false);
    if (!bare.ok) expect(bare.error).toContain('Unbekanntes Wort');
  });

  it('pills the attribute, not the whole path', () => {
    const unknown = evaluateExpression('REGION.Käse', world);
    expect(failedTokenRange('REGION.Käse', unknown)).toEqual({
      start: 7,
      len: 4,
    });
    const bare = evaluateExpression('REGION', world);
    expect(failedTokenRange('REGION', bare)).toEqual({ start: 0, len: 6 });
  });
});

describe('region attribute helpers (autocomplete)', () => {
  const tags = { Bauern: 6000, Silber: 250, Baeume: 12 };

  it('matches names under the fold; an empty filter lists all', () => {
    expect(regionAttrMatches(tags, '')).toEqual([
      { name: 'Bauern', value: 6000 },
      { name: 'Silber', value: 250 },
      { name: 'Baeume', value: 12 },
    ]);
    expect(regionAttrMatches(tags, 'bau').map((t) => t.name)).toEqual([
      'Bauern',
    ]);
    expect(regionAttrMatches(tags, 'ae').map((t) => t.name)).toEqual([
      'Baeume',
    ]);
    // the fold reduces umlauts, it does not expand them: „bäume“ misses „Baeume“
    expect(regionAttrMatches(tags, 'bäume')).toEqual([]);
    expect(regionAttrMatches(undefined, 'bau')).toEqual([]);
  });

  it('answers exact attribute names under the fold', () => {
    expect(regionHasAttr(tags, 'BAUERN')).toBe(true);
    expect(regionHasAttr(tags, 'Baeume')).toBe(true);
    expect(regionHasAttr(tags, 'BAERN')).toBe(false); // the fold is literal, not phonetic
    expect(regionHasAttr(tags, 'bäume')).toBe(false); // the fold does not expand ae
    expect(regionHasAttr(tags, 'Käse')).toBe(false);
    expect(regionHasAttr(tags, '')).toBe(false);
    expect(regionHasAttr(undefined, 'Bauern')).toBe(false);
  });
});

// The `$` cheat sheet lists EXPR_HELP — the parser's function list derives
// from the same table, so every entry must parse (functions with one
// argument, constants bare). A drift between popover and grammar fails here.
it('every EXPR_HELP entry parses', () => {
  for (const entry of EXPR_HELP) {
    const result = evaluateExpression(
      entry.kind === 'function' ? `${entry.name}(4)` : entry.name,
    );
    expect(result.ok, `${entry.name}: ${result.ok ? '' : result.error}`).toBe(
      true,
    );
  }
});
