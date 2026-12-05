/**
 * The calculator half of the Taschenrechner: csmapfx embeds TinyJS for this
 * (calc.cpp); portolan uses a small recursive-descent arithmetic parser
 * instead — no `eval` and no `new Function`, so a Content-Security-Policy
 * without `unsafe-eval` is fine and the module stays pure and testable.
 *
 * Grammar: numbers (decimal, optional exponent), `+ - * / % ^`, parentheses,
 * unary plus/minus, and `sqrt(x)`. `^` is right-associative. Errors come
 * back as a value, never as a throw.
 */

export type ExprResult =
  | { ok: true; value: number }
  | { ok: false; error: string };

const SQRT = 'sqrt';

export function evaluateExpression(input: string): ExprResult {
  const text = input.replace(/\s+/g, '');
  if (!text) return { ok: false, error: '' }; // nothing typed: no message, no result

  let pos = 0;

  const peek = (): string => text[pos] ?? '';

  const fail = (what: string): ExprResult => ({
    ok: false,
    error: `${what} (Zeichen ${pos + 1})`,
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
      pos++;
      const inner = parseExpression();
      if (isError(inner)) return inner;
      if (peek() !== ')') return fail('Klammer fehlt');
      pos++;
      return inner;
    }
    if (text.slice(pos, pos + SQRT.length).toLowerCase() === SQRT) {
      pos += SQRT.length;
      if (peek() !== '(') return fail(`${SQRT} braucht Klammern`);
      pos++;
      const inner = parseExpression();
      if (isError(inner)) return inner;
      if (peek() !== ')') return fail('Klammer fehlt');
      pos++;
      if (inner < 0) return fail('sqrt ohne Vorzeichenwechsel');
      return Math.sqrt(inner);
    }
    const match = /^(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?/.exec(text.slice(pos));
    if (!match)
      return fail(
        text[pos] === undefined
          ? 'Unerwartetes Ende'
          : `Unerwartetes Zeichen „${text[pos]}“`,
      );
    pos += match[0].length;
    return Number(match[0]);
  }

  function isError(value: number | ExprResult): value is ExprResult {
    return typeof value !== 'number';
  }

  const value = parseExpression();
  if (isError(value)) return value;
  if (pos < text.length) return fail(`Unerwartetes Zeichen „${text[pos]}“`); // e.g. 12abc
  if (!Number.isFinite(value)) return fail('nicht darstellbare Zahl');
  return { ok: true, value };
}
