export interface AnswerEntry {
  line: string;
  value: number;
}

const ANSWER_STACK_MAX = 3;
const HISTORY_MAX = 100;

/** Append a committed answer, keeping only the newest three entries. */
export function appendAnswer(
  stack: AnswerEntry[],
  line: string,
  value: number,
): void {
  stack.push({ line, value });
  if (stack.length > ANSWER_STACK_MAX) stack.shift();
}

export function lastAnswer(
  stack: readonly AnswerEntry[],
): AnswerEntry | undefined {
  return stack[stack.length - 1];
}

/** Restore a persisted answer stack without retaining the input array. */
export function restoreAnswerStack(
  entries: readonly AnswerEntry[],
): AnswerEntry[] {
  return entries.slice(-ANSWER_STACK_MAX);
}

/** Append a raw command line, skipping only consecutive duplicates. */
export function appendHistory(history: string[], line: string): void {
  if (history[history.length - 1] === line) return;
  history.push(line);
  if (history.length > HISTORY_MAX) history.shift();
}
