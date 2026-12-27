import { describe, expect, it } from 'vitest';
import {
  type AnswerEntry,
  appendAnswer,
  appendHistory,
  lastAnswer,
  restoreAnswerStack,
} from '../src/ui/calculator-history.ts';

describe('calculator history state', () => {
  it('caps the answer stack and returns the newest answer', () => {
    const stack: AnswerEntry[] = [];
    for (let i = 0; i < 5; i++) appendAnswer(stack, `f${i}`, i);

    expect(stack).toEqual([
      { line: 'f2', value: 2 },
      { line: 'f3', value: 3 },
      { line: 'f4', value: 4 },
    ]);
    expect(lastAnswer(stack)).toEqual({ line: 'f4', value: 4 });
  });

  it('deduplicates consecutive history lines and caps the history', () => {
    const history: string[] = [];
    appendHistory(history, 'a');
    appendHistory(history, 'a');
    appendHistory(history, 'b');
    expect(history).toEqual(['a', 'b']);

    for (let i = 0; i < 101; i++) appendHistory(history, `line${i}`);
    expect(history).toHaveLength(100);
    expect(history[0]).toBe('line1');
  });

  it('restores only the newest answers into a new array', () => {
    const entries: AnswerEntry[] = Array.from({ length: 5 }, (_, i) => ({
      line: `f${i}`,
      value: i,
    }));
    const restored = restoreAnswerStack(entries);

    expect(restored).toEqual(entries.slice(-3));
    expect(restored).not.toBe(entries);
  });
});
