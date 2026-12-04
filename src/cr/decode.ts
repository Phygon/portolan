/**
 * CR files are plain text, but in one of two encodings:
 *  - ISO-8859-15 (classic Eressea reports)
 *  - UTF-8, signalled either by a byte-order mark or by `"UTF-8";charset`
 *    inside the VERSION block (csmapfx does the same detection).
 * Getting this wrong silently breaks `Wüste` -> terrain lookup.
 */
const UTF8_BOM = [0xef, 0xbb, 0xbf];

export interface DecodedCr {
  text: string;
  charset: 'utf-8' | 'iso-8859-15';
}

function hasUtf8Bom(bytes: Uint8Array): boolean {
  return UTF8_BOM.every((b, i) => bytes[i] === b);
}

/** Look for the charset tag in the first lines without decoding the whole file twice. */
function declaresUtf8(head: string): boolean {
  return /"UTF-?8"\s*;\s*charset/i.test(head);
}

export function decodeCr(buffer: ArrayBuffer): DecodedCr {
  const bytes = new Uint8Array(buffer);
  const stripBom = hasUtf8Bom(bytes);
  const from = stripBom ? 3 : 0;

  const head = new TextDecoder('iso-8859-15').decode(bytes.subarray(from, Math.min(bytes.length, from + 4096)));
  const utf8 = stripBom || declaresUtf8(head);

  const text = new TextDecoder(utf8 ? 'utf-8' : 'iso-8859-15').decode(bytes.subarray(from));
  return { text, charset: utf8 ? 'utf-8' : 'iso-8859-15' };
}
