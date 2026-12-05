/**
 * A PNG encoder that takes the picture in horizontal bands and writes the
 * file out as it goes — the browser answer to csmapfx's `csmap_savePNG`
 * (`imageio.cpp`), which paints the map 500 rows at a time into a small
 * `FXImage` and streams those rows into libpng with `png_write_rows`.
 *
 * The point is the canvas limit: a whole world map at a chosen zoom is 60+
 * million pixels, past what a browser will allocate as one canvas (Chrome
 * ~268 Mpx, Safari far less). Here every band is painted into a canvas of a
 * few megabytes, its pixels go through `CompressionStream('deflate')` — which
 * produces exactly the zlib container a PNG `IDAT` chunk wants — and the
 * chunks are wrapped into the file ourselves: IHDR, one IDAT per compressed
 * piece, IEND. The size limit moves from the canvas to the file.
 *
 * Rows are stored unfiltered (filter byte 0); a real encoder would pick
 * Sub/Up per row for a smaller file, at the cost of a lot more code.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** The CRC-32 (PNG's, over the chunk type and data) of `bytes`. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++)
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

/**
 * The sRGB chunk: the pixels are sRGB and gamut mapping uses the perceptual
 * intent. One byte; without it the file is formally undefined colour-wise and
 * colour-managed viewers have to guess.
 */
export function srgbChunk(): Uint8Array {
  return chunk('sRGB', Uint8Array.of(0));
}

/** A tEXt chunk: `keyword NUL text`, encoded Latin-1 as the spec wants it. */
export function textChunk(keyword: string, text: string): Uint8Array {
  const key = latin1(keyword);
  const val = latin1(text);
  const data = new Uint8Array(key.length + 1 + val.length);
  data.set(key);
  data[key.length] = 0;
  data.set(val, key.length + 1);
  return chunk('tEXt', data);
}

/** Latin-1 bytes; anything the encoding cannot hold becomes `?`. */
function latin1(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    out[i] = c <= 0xff ? c : 63;
  }
  return out;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  // The CRC covers the type and the data, not the length.
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/**
 * Push rows in order (`width * 4` bytes per row, RGBA), then `finish()` for
 * the file. Writes are serialised on a promise chain, so a synchronous push
 * loop cannot interleave them; a compression error surfaces from `finish()`.
 */
export class PngEncoder {
  private readonly compression = new CompressionStream('deflate');
  private readonly writer = this.compression.writable.getWriter();
  private readonly reader = this.compression.readable.getReader();
  private pending: Promise<void> = Promise.resolve();
  private finished = false;
  private readonly width: number;
  private readonly height: number;
  /**
   * The compressed pieces, collected while the rows go in. Draining has to
   * run from the start: an unread readable stream fills its queue, the
   * writable side applies backpressure, and `push` would never resolve.
   */
  private readonly pieces: Uint8Array[] = [];
  private readonly drain: Promise<void> = (async () => {
    for (;;) {
      const { done, value } = await this.reader.read();
      if (done) break;
      if (value && value.length > 0) this.pieces.push(value);
    }
  })();

  constructor(width: number, height: number) {
    if (width <= 0 || height <= 0) throw new Error('PNG: empty image');
    this.width = width;
    this.height = height;
  }

  /**
   * One or more whole rows of `width * 4` RGBA bytes — `ImageData.data`
   * (a `Uint8ClampedArray`) included.
   */
  push(rgba: Uint8Array | Uint8ClampedArray): void {
    if (this.finished) throw new Error('PNG: push after finish');
    const rowBytes = this.width * 4;
    if (rgba.length % rowBytes !== 0)
      throw new Error('PNG: rows of the wrong length');
    const rows = rgba.length / rowBytes;
    // One filter byte (0 = none) in front of every row, as PNG wants them.
    const raw = new Uint8Array(rows * (rowBytes + 1));
    for (let r = 0; r < rows; r++) {
      const from = r * rowBytes;
      raw.set(rgba.subarray(from, from + rowBytes), r * (rowBytes + 1) + 1);
    }
    this.pending = this.pending.then(() => this.writer.write(raw));
  }

  /**
   * Close the stream and assemble IHDR + `chunks` + IDAT… + IEND into the file.
   * The chunks go between IHDR and the image data, where PNG wants ancillary
   * chunks (see `textChunk`, `srgbChunk`).
   */
  async finish(chunks: Uint8Array[] = []): Promise<Blob> {
    if (this.finished) throw new Error('PNG: finish twice');
    this.finished = true;
    await this.pending;
    await this.writer.close();
    await this.drain;

    const parts: Uint8Array[] = [SIGNATURE];
    const ihdr = new Uint8Array(13);
    const view = new DataView(ihdr.buffer);
    view.setUint32(0, this.width);
    view.setUint32(4, this.height);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // colour type: RGBA
    parts.push(chunk('IHDR', ihdr));
    for (const c of chunks) parts.push(c);
    for (const piece of this.pieces) parts.push(chunk('IDAT', piece));
    parts.push(chunk('IEND', new Uint8Array(0)));
    return new Blob(parts as BlobPart[], { type: 'image/png' });
  }
}
