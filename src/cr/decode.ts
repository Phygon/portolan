/**
 * CR files are plain text, but in one of two encodings:
 *  - ISO-8859-15 (classic Eressea reports)
 *  - UTF-8, signalled either by a byte-order mark or by `"UTF-8";charset`
 *    inside the VERSION block (csmapfx does the same detection).
 * Getting this wrong silently breaks `Wüste` -> terrain lookup.
 */
const UTF8_BOM = [0xef, 0xbb, 0xbf];
const UTF8_BOM_BYTES = new Uint8Array(UTF8_BOM);

export type CrCharset = 'utf-8' | 'iso-8859-15';

export interface DecodedCr {
  text: string;
  charset: CrCharset;
  /** the file began with a byte-order mark, which `text` no longer carries */
  bom: boolean;
}

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return UTF8_BOM.every((b, i) => bytes[i] === b);
}

/** Look for the charset tag in the first lines without decoding the whole file twice. */
function declaresUtf8(head: string): boolean {
  return /"UTF-?8"\s*;\s*charset/i.test(head);
}

export function decodeCr(source: ArrayBuffer | Uint8Array): DecodedCr {
  const bytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  const stripBom = hasUtf8Bom(bytes);
  const from = stripBom ? 3 : 0;

  const head = new TextDecoder('iso-8859-15').decode(
    bytes.subarray(from, Math.min(bytes.length, from + 4096)),
  );
  const utf8 = stripBom || declaresUtf8(head);

  const text = new TextDecoder(utf8 ? 'utf-8' : 'iso-8859-15').decode(
    bytes.subarray(from),
  );
  return { text, charset: utf8 ? 'utf-8' : 'iso-8859-15', bom: stripBom };
}

/**
 * `text` -> bytes in the encoding the report says it uses, so a report written
 * back out reads the same way in: same `charset` tag, same BOM, same bytes for
 * `Wüste`.
 *
 * The single-byte side is whatever `TextDecoder('iso-8859-15')` reads (that is
 * windows-1252, which is also where `€` comes from), so the table is built from
 * the decoder instead of a hand-written one: a character that decodes from one
 * byte encodes back to that byte.
 */
export interface EncodedCr {
  bytes: Uint8Array<ArrayBuffer>;
  /** characters the chosen charset cannot hold, written as `?` */
  replaced: number;
}

let singleByte: Map<number, number> | undefined;

function byteOfCodePoint(): Map<number, number> {
  if (!singleByte) {
    const decoder = new TextDecoder('iso-8859-15');
    const map = new Map<number, number>();
    const probe = new Uint8Array(1);
    for (let byte = 0; byte < 256; byte++) {
      probe[0] = byte;
      const ch = decoder.decode(probe);
      if (ch.length === 1) {
        const point = ch.codePointAt(0)!;
        if (!map.has(point)) map.set(point, byte); // the byte that reads back as this character
      }
    }
    singleByte = map;
  }
  return singleByte;
}

export function encodeCr(
  text: string,
  charset: CrCharset,
  options: { bom?: boolean } = {},
): EncodedCr {
  let replaced = 0;
  let bytes: Uint8Array<ArrayBuffer>;

  if (charset === 'utf-8') {
    bytes = new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;
  } else {
    const table = byteOfCodePoint();
    const out = new Uint8Array(text.length); // one byte per character: a surrogate pair is one '?'
    let n = 0;
    for (const ch of text) {
      const point = ch.codePointAt(0)!;
      const byte = table.get(point);
      if (byte === undefined) {
        out[n++] = 0x3f; // '?'
        replaced++;
      } else out[n++] = byte;
    }
    bytes = out.subarray(0, n) as Uint8Array<ArrayBuffer>;
  }

  if (options.bom) bytes = concat(UTF8_BOM_BYTES, bytes);
  return { bytes, replaced };
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out as Uint8Array<ArrayBuffer>;
}
