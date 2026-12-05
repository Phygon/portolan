/**
 * The opened report as a string, so it can sit in `localStorage` and be re-parsed
 * on the next visit.
 *
 * A whole-map report is ~7 MB of text and the storage holds ~5 M characters, so
 * the bytes go through deflate first (~4x smaller) and base64 after that. What
 * comes back is the report's own bytes: `decodeCr` and `parseCr` see exactly what
 * a drop hands them, encoding detection included.
 */

const CHUNK = 8192; // characters per `String.fromCharCode` call, well under the argument limit

/** This browser can deflate; without it a whole map does not fit in storage. */
export const canPack: boolean =
  typeof globalThis.CompressionStream === 'function' &&
  typeof globalThis.DecompressionStream === 'function';

/**
 * Push the bytes through a `CompressionStream`/`DecompressionStream` and collect
 * what comes out. Reading the readable directly is what makes bad input an
 * ordinary rejection here instead of an error event nobody is listening to.
 */
async function transform(
  bytes: Uint8Array<ArrayBuffer>,
  stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
  const writer = stream.writable.getWriter();
  writer.write(bytes).catch(() => undefined); // a broken inflate fails on the read side below
  writer.close().catch(() => undefined);

  const reader = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    total += value.length;
  }

  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** deflate + base64. */
export async function packReport(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string> {
  return toBase64(await transform(bytes, new CompressionStream('deflate')));
}

/** The bytes back out of `packReport`; throws on data that was never packed. */
export async function unpackReport(
  data: string,
): Promise<Uint8Array<ArrayBuffer>> {
  return transform(fromBase64(data), new DecompressionStream('deflate'));
}
