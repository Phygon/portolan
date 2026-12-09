// Parse off the main thread: a full Eressea CR can be tens of megabytes.
// (No `webworker` lib reference: tsconfig keeps the DOM lib, mixing both duplicates globals.)
import { decodeCr } from '../cr/decode.ts';
import { type CrSummary, parseCr } from '../cr/parse.ts';

interface Request {
  buffer: ArrayBuffer;
  name: string;
  /** sequence id from the main thread, echoed back so stale answers get dropped */
  id: number;
}

type Response =
  | { ok: true; id: number; name: string; ms: number; summary: CrSummary }
  | { ok: false; id: number; name: string; error: string };

const post = (message: Response): void => {
  (self as unknown as { postMessage(m: Response): void }).postMessage(message);
};

self.addEventListener('message', (event: MessageEvent<Request>) => {
  const request = event.data;
  const started = performance.now();
  try {
    const { text, charset } = decodeCr(request.buffer);
    const summary = parseCr(text, charset);
    post({
      ok: true,
      id: request.id,
      name: request.name,
      ms: performance.now() - started,
      summary,
    });
  } catch (error) {
    post({
      ok: false,
      id: request.id,
      name: request.name,
      error: error instanceof Error ? error.message : String(error),
    });
  }
});
