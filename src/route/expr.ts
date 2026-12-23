/**
 * The calculator half of the Taschenrechner: csmapfx embeds TinyJS for this
 * (calc.cpp); portolan uses a small recursive-descent arithmetic parser
 * instead — no `eval` and no `new Function`, so a Content-Security-Policy
 * without `unsafe-eval` is fine and the module stays pure and testable.
 *
 * Grammar: numbers (decimal, optional exponent), `+ - * / % ^`, parentheses,
 * unary plus/minus; the functions `sqrt min max avg sum median abs sign log
 * log2 ln round floor ceil` (`log` base 10, `log2` base 2, `ln` natural), the
 * constants `pi` and `e`,
 * the variables `ans` (the committed answer) plus `x`, `y`, `plane` — the
 * selected region, handed in by the caller as `vars`, and
 * `REGION.<Attribut>` / `REGION[x,y].<Attribut>` — the numeric CR tags of the
 * selected region or of the region at (x, y) (DESIGN §6), the subset of
 * Vorlage's expression language the calculator carries. `^` is right-
 * associative, names are case-insensitive. Errors come back as a value,
 * never as a throw.
 */

import { directionOf } from './route.ts';

/** What the UI knows about the world a formula may refer to. */
export type ExprVars = {
  ans?: number | undefined;
  x?: number | undefined;
  y?: number | undefined;
  plane?: number | undefined;
  /** numeric CR tags of the selected region (`Region.tags`). Absent means no
   *  selection; an empty record is a selection whose region carries no tags. */
  region?: Record<string, number> | undefined;
  /** the tags of the region at (x, y) for `REGION[x,y]` — which plane that
   *  means is the caller's call — or at (x, y, plane) for `REGION[x,y,z]`,
   *  which names the plane exactly. Absent, or a result of `undefined`: no
   *  such region. */
  regionAt?:
    | ((
        x: number,
        y: number,
        plane?: number | undefined,
      ) => Record<string, number> | undefined)
    | undefined;
};

export type ExprResult =
  | { ok: true; value: number }
  // `pos` is the index in the whitespace-stripped text of the character the
  // parser choked on; only syntax errors carry it — semantic ones (division
  // by zero) have no offending character to mark.
  | { ok: false; error: string; pos?: number };

/** One cheat-sheet entry of the `$` popover: the parser's function and
 *  constant list is derived from this table, so the popover can never drift
 *  from the grammar. `sig` is what the row shows, `hint` the short German
 *  gloss on its right. */
export type ExprHelpEntry = {
  kind: 'function' | 'constant';
  name: string;
  sig: string;
  hint: string;
};

export const EXPR_HELP: readonly ExprHelpEntry[] = [
  { kind: 'function', name: 'sqrt', sig: 'sqrt(x)', hint: 'Quadratwurzel' },
  { kind: 'function', name: 'abs', sig: 'abs(x)', hint: 'Betrag' },
  {
    kind: 'function',
    name: 'sign',
    sig: 'sign(x)',
    hint: 'Vorzeichen −1 / 0 / +1',
  },
  {
    kind: 'function',
    name: 'round',
    sig: 'round(x)',
    hint: 'kaufmännisch runden',
  },
  { kind: 'function', name: 'floor', sig: 'floor(x)', hint: 'abrunden' },
  { kind: 'function', name: 'ceil', sig: 'ceil(x)', hint: 'aufrunden' },
  {
    kind: 'function',
    name: 'ln',
    sig: 'ln(x)',
    hint: 'natürlicher Logarithmus',
  },
  {
    kind: 'function',
    name: 'log',
    sig: 'log(x)',
    hint: 'Logarithmus Basis 10',
  },
  {
    kind: 'function',
    name: 'log2',
    sig: 'log2(x)',
    hint: 'Logarithmus Basis 2',
  },
  {
    kind: 'function',
    name: 'min',
    sig: 'min(a, b, …)',
    hint: 'Kleinster Wert',
  },
  { kind: 'function', name: 'max', sig: 'max(a, b, …)', hint: 'Größter Wert' },
  { kind: 'function', name: 'avg', sig: 'avg(a, b, …)', hint: 'Mittelwert' },
  { kind: 'function', name: 'sum', sig: 'sum(a, b, …)', hint: 'Summe' },
  { kind: 'function', name: 'median', sig: 'median(a, b, …)', hint: 'Median' },
  { kind: 'constant', name: 'pi', sig: 'pi', hint: 'Kreiszahl ≈ 3,14159' },
  { kind: 'constant', name: 'e', sig: 'e', hint: 'Eulersche Zahl ≈ 2,71828' },
];

const FUNCTIONS: readonly string[] = EXPR_HELP.filter(
  (entry) => entry.kind === 'function',
).map((entry) => entry.name);
const VARIADIC = new Set(['min', 'max', 'avg', 'sum', 'median']);
export const VARIABLES = ['ans', 'x', 'y', 'plane'] as const;
/** The scalar variables — the ones a formula reads as a plain number. */
export type ScalarVar = (typeof VARIABLES)[number];
/** Function and variable names: letters, digits allowed inside (log2) —
 *  a name may not start with a digit, numbers are matched before this. */
const WORD = /^[a-z][a-z0-9]*/i;
/** `REGION.<Attribut>` attribute names: letters and umlauts, as Vorlage's
 *  identifiers (IsUmlaut); digits stay out, and the prefix is mandatory. */
const ATTR_WORD = /^[a-zäöüß][a-zäöüß]*/i;

/** Vorlage's `IsEqual`/`Flatten` folding for `REGION.<Attribut>` lookups:
 *  case-insensitive, spaces gone, umlauts reduced (ä→a ö→o ü→u ß→s), so
 *  „REGION.Bäume“ finds the CR tag `Baume` the way Vorlage's `region.baeume`
 *  does — but „Baeume“ stays a different name, as in Vorlage. */
function flattenAttr(name: string): string {
  return name
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 's');
}

/** The tag under `attr`, however the report spelled its key. */
function lookupTag(
  tags: Record<string, number>,
  attr: string,
): number | undefined {
  const want = flattenAttr(attr);
  for (const key of Object.keys(tags)) {
    if (flattenAttr(key) === want) return tags[key];
  }
  return undefined;
}

/**
 * The tags under a filter, for the box's `REGION.` autocomplete: names fold
 * like the lookups do, the filter is a substring match on the folded name —
 * an empty filter lists every tag. The order is the report's (the tag
 * record's key order); `region` undefined (no selection) yields none.
 */
export function regionAttrMatches(
  region: Record<string, number> | undefined,
  query: string,
): { name: string; value: number }[] {
  if (region === undefined) return [];
  const want = flattenAttr(query);
  const out: { name: string; value: number }[] = [];
  for (const [name, value] of Object.entries(region)) {
    if (flattenAttr(name).includes(want)) out.push({ name, value });
  }
  return out;
}

/**
 * Does `region` carry `name` as an attribute, exactly under the fold? The
 * box tells a finished `REGION.Bauern` (a formula — Enter commits it) from
 * an unfinished word (autocomplete) with this.
 */
export function regionHasAttr(
  region: Record<string, number> | undefined,
  name: string,
): boolean {
  if (region === undefined) return false;
  const want = flattenAttr(name);
  for (const key of Object.keys(region)) {
    if (flattenAttr(key) === want) return true;
  }
  return false;
}

export function evaluateExpression(
  input: string,
  vars: ExprVars = {},
): ExprResult {
  const text = input.replace(/\s+/g, '');
  if (!text) return { ok: false, error: '' }; // nothing typed: no message, no result

  // bare directions are a route without its keyword — „e“ alone stays Euler
  const words = text.toUpperCase() === 'E' ? [] : input.trim().split(/\s+/);
  if (words.length && words.every((w) => directionOf(w.toUpperCase()) >= 0))
    return { ok: false, error: 'ROUTE oder NACH fehlt' };

  // whitespace is free between tokens, but it ends every number and word:
  // „1 2“ is not 12, „ans 5“ not the word „ans5“
  // after a function name the parser's missing „(“ says it better
  const gap = [
    ...input.matchAll(/(?:[\p{L}\d]|\d\.)\s+(?=\.?\d|\p{L})/gu),
  ].find((m) => {
    const before = input.slice(0, m.index + 1);
    const word = /\p{L}[\p{L}\d]*$/u.exec(before)?.[0];
    return !word || !FUNCTIONS.includes(word.toLowerCase());
  });
  if (gap) {
    const at = gap.index + gap[0].length;
    const rest = input.slice(at);
    const word = /^\p{L}[\p{L}\d]*/u.exec(rest)?.[0];
    const cut = input.slice(0, at).replace(/\s+/g, '').length;
    const what = word
      ? `Unerwartetes Wort „${word}“`
      : `Unerwartete Zahl „${/^[\d.]+/.exec(rest)![0]}“`;
    return { ok: false, error: `${what} (Zeichen ${cut + 1})`, pos: cut };
  }

  let pos = 0;

  const peek = (): string => text[pos] ?? '';

  const fail = (what: string): ExprResult => ({
    ok: false,
    error: `${what} (Zeichen ${pos + 1})`,
  });

  // syntax errors carry the offending position (default: where the parser
  // stood) so the UI can pill the token the line choked on. A failure at the
  // end of the input is an unfinished line, not a wrong one — „1+“ or „(3+2“
  // is still being typed — so it carries no position and pills nothing;
  // Enter still refuses and flashes.
  const atEnd = (): boolean => text[pos] === undefined;
  const failAt = (what: string, at = pos): ExprResult => ({
    ok: false,
    error: `${what} (Zeichen ${at + 1})`,
    ...(at < text.length ? { pos: at } : {}),
  });

  function parseExpression(): number | ExprResult {
    let left = parseTerm();
    if (isError(left)) return left;
    for (;;) {
      if (peek() === '+') {
        pos++;
        const right = parseTerm();
        if (isError(right)) return right;
        left += right;
      } else if (peek() === '-') {
        pos++;
        const right = parseTerm();
        if (isError(right)) return right;
        left -= right;
      } else return left;
    }
  }

  function parseTerm(): number | ExprResult {
    let left = parseUnary();
    if (isError(left)) return left;
    for (;;) {
      const op = peek();
      if (op !== '*' && op !== '/' && op !== '%') return left;
      pos++;
      const right = parseUnary();
      if (isError(right)) return right;
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) return fail('Division durch null');
        left /= right;
      } else {
        if (right === 0) return fail('Rest durch null');
        left %= right;
      }
    }
  }

  function parseUnary(): number | ExprResult {
    if (peek() === '-') {
      pos++;
      const inner = parseUnary();
      return isError(inner) ? inner : -inner;
    }
    if (peek() === '+') {
      pos++;
      return parseUnary();
    }
    return parsePower();
  }

  function parsePower(): number | ExprResult {
    const base = parsePrimary();
    if (isError(base)) return base;
    if (peek() === '^') {
      pos++;
      const exponent = parseUnary(); // right-associative: 2^3^2 = 2^(3^2)
      if (isError(exponent)) return exponent;
      return base ** exponent;
    }
    return base;
  }

  function parsePrimary(): number | ExprResult {
    const ch = peek();
    if (ch === '(') {
      const open = pos;
      pos++;
      const inner = parseExpression();
      if (isError(inner)) return inner;
      if (peek() !== ')') return failAt('Klammer fehlt', atEnd() ? pos : open);
      pos++;
      return inner;
    }
    // trailing dot allowed (JS/Python: `3.` is 3), leading dot allowed (`.5`)
    const match = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(text.slice(pos));
    if (match) {
      pos += match[0].length;
      return Number(match[0]);
    }
    const word = WORD.exec(text.slice(pos))?.[0];
    if (word === undefined)
      return failAt(
        text[pos] === undefined
          ? 'Unerwartetes Ende'
          : `Unerwartetes Zeichen „${text[pos]}“`,
      );
    const name = word.toLowerCase();
    const at = pos;
    pos += word.length;
    if (name === 'region') return parseRegion(at);
    if (name === 'pi') return Math.PI;
    if (name === 'e') return Math.E;
    if (VARIABLES.includes(name as ScalarVar)) {
      const value = vars[name as ScalarVar];
      if (value === undefined) return failAt(`${name} ist nicht gesetzt`, at);
      return value;
    }
    if (!FUNCTIONS.includes(name))
      return failAt(`Unbekanntes Wort „${word}“`, at);
    // blame the function name itself: it is the construct missing its parens
    if (peek() !== '(')
      return failAt(`${name} braucht Klammern`, atEnd() ? pos : at);
    const open = pos;
    pos++;
    if (peek() === ')') return failAt(`${name} braucht Argumente`, open);
    const args: number[] = [];
    for (;;) {
      const arg = parseExpression();
      if (isError(arg)) return arg;
      args.push(arg);
      if (peek() !== ',') break;
      pos++;
    }
    if (peek() !== ')') return failAt('Klammer fehlt', atEnd() ? pos : open);
    pos++;
    if (VARIADIC.has(name)) {
      if (name === 'min') return Math.min(...args);
      if (name === 'max') return Math.max(...args);
      if (name === 'median') {
        const sorted = [...args].sort((a, b) => a - b);
        const mid = sorted.length >> 1;
        const hi = sorted.at(mid) ?? 0;
        const lo = sorted.at(mid - 1) ?? hi;
        return sorted.length % 2 === 1 ? hi : (lo + hi) / 2;
      }
      const total = args.reduce((a, b) => a + b, 0);
      return name === 'sum' ? total : total / args.length;
    }
    const [v] = args;
    if (args.length !== 1)
      return failAt(`${name} nimmt genau ein Argument`, at);
    switch (name) {
      case 'sqrt':
        if (v! < 0) return fail('sqrt ohne Vorzeichenwechsel');
        return Math.sqrt(v!);
      case 'abs':
        return Math.abs(v!);
      case 'sign':
        return Math.sign(v!);
      case 'round':
        return Math.round(v!);
      case 'floor':
        return Math.floor(v!);
      case 'ceil':
        return Math.ceil(v!);
      case 'ln':
        if (v! <= 0) return fail('ln nur für positive Zahlen');
        return Math.log(v!);
      case 'log2':
        if (v! <= 0) return fail('log2 nur für positive Zahlen');
        return Math.log2(v!);
      default: // log
        if (v! <= 0) return fail('log nur für positive Zahlen');
        return Math.log10(v!);
    }
  }

  /** `REGION.<Attribut>` and `REGION[x,y].<Attribut>`: the numeric CR tags of
   *  the selected region or of the region at (x, y), the subset of Vorlage's
   *  object language the calculator carries. `at` is where the word `region`
   *  began, so a failed path pills the construct, not its tail. */
  function parseRegion(at: number): number | ExprResult {
    let coords: [number, number] | [number, number, number] | undefined;
    if (peek() === '[') {
      pos++;
      const x = parseExpression();
      if (isError(x)) return x;
      if (peek() !== ',')
        return failAt('REGION[x,y] braucht zwei Koordinaten', at);
      pos++;
      const y = parseExpression();
      if (isError(y)) return y;
      if (peek() === ',') {
        // the third index names the plane, as in Vorlage's REGION[x,y,z]
        pos++;
        const z = parseExpression();
        if (isError(z)) return z;
        coords = [x, y, z];
      } else {
        coords = [x, y];
      }
      if (peek() !== ']') return failAt('Klammer fehlt', at);
      pos++;
    }
    if (peek() !== '.')
      return failAt('REGION braucht ein Attribut — z. B. REGION.Bauern', at);
    pos++;
    const attr = ATTR_WORD.exec(text.slice(pos))?.[0];
    if (attr === undefined)
      return failAt('Hinter REGION. steht ein Attributname', pos);
    const attrAt = pos;
    pos += attr.length;
    const tags =
      coords !== undefined
        ? vars.regionAt?.(coords[0], coords[1], coords[2])
        : vars.region;
    const where =
      coords === undefined
        ? ''
        : coords.length === 3
          ? ` in Region ${coords[0]},${coords[1]} Ebene ${coords[2]}`
          : ` in Region ${coords[0]},${coords[1]}`;
    if (coords !== undefined && tags === undefined)
      return failAt(
        coords.length === 3
          ? `Region ${coords[0]},${coords[1]} Ebene ${coords[2]} nicht gefunden`
          : `Region ${coords[0]},${coords[1]} nicht gefunden`,
        at,
      );
    if (tags === undefined)
      return failAt('REGION ist nicht gesetzt — keine Region ausgewählt', at);
    const value = lookupTag(tags, attr);
    if (value === undefined)
      return failAt(
        coords !== undefined
          ? `Unbekanntes Attribut „${attr}“${where}`
          : `Unbekanntes Attribut „${attr}“ der Auswahl`,
        attrAt,
      );
    return value;
  }

  function isError(value: number | ExprResult): value is ExprResult {
    return typeof value !== 'number';
  }

  const value = parseExpression();
  if (isError(value)) return value;
  // e.g. 12abc: a letter tail is an unknown word, not a stray character
  if (pos < text.length) {
    const tail = WORD.exec(text.slice(pos))?.[0];
    return failAt(
      tail
        ? `Unbekanntes Wort „${tail}“`
        : `Unerwartetes Zeichen „${text[pos]}“`,
      pos,
    );
  }
  if (!Number.isFinite(value)) return fail('nicht darstellbare Zahl');
  return { ok: true, value };
}

/** Characters that never belong to a calculator word: operators, parens and
 *  whitespace. The pill marks the word around the offending character, so
 *  „1+2+KÄSE“ pills KÄSE while „1+“ pills the plus. */
const BREAK = /[\s+\-*/%^(),.[\]]/;

/**
 * The character range the calculator should pill when `result` is a syntax
 * error: the word around the character the parser choked on, or the single
 * offending character when that character is an operator itself. Null for
 * fine lines and for semantic errors — they have no token to blame.
 */
export function failedTokenRange(
  text: string,
  result: ExprResult,
): { start: number; len: number } | null {
  if (result.ok || result.pos === undefined) return null;
  const stripped = text.replace(/\s+/g, '');
  const cut = Math.min(result.pos, stripped.length - 1);
  if (cut < 0) return null;
  // raw index of the cut-th non-whitespace character
  let raw = -1;
  for (let i = 0, seen = 0; i < text.length; i++) {
    if (/\s/.test(text[i]!)) continue;
    if (seen++ === cut) {
      raw = i;
      break;
    }
  }
  if (raw < 0) return null;
  // a number is one token, decimal point included
  if (/[\d.]/.test(text[raw]!)) {
    let from = raw;
    while (from > 0 && /[\d.]/.test(text[from - 1]!)) from--;
    const len = /^[\d.]+/.exec(text.slice(from))![0].length;
    return { start: from, len };
  }
  if (BREAK.test(text[raw]!)) return { start: raw, len: 1 };
  let start = raw;
  while (start > 0 && !BREAK.test(text[start - 1]!)) start--;
  let end = raw + 1;
  while (end < text.length && !BREAK.test(text[end]!)) end++;
  return { start, len: end - start };
}
