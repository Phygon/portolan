import { describe, expect, it } from 'vitest';
import { evaluateExpression } from '../src/route/expr.ts';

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
