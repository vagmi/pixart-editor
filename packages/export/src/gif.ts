// Pure exporters: spritesheet packing + GIF89a encoder. No platform imports.
import type { RGBA } from "@pixart/core";

export interface GifFrame {
  rgba: Uint8ClampedArray;
  /** Hundredths of a second. */
  delayCs: number;
}

function tableSize(n: number): number {
  let s = 2;
  while (s < n) s *= 2;
  return s;
}

/** Map RGBA to palette indices; alpha < 128 -> index 0 (transparent).
 * Opaque pixels only match opaque entries: without that guard a pure-black
 * pixel ties (0,0,0,0) at distance 0 and vanishes into transparency. */
export function toIndices(rgba: Uint8ClampedArray, palette: RGBA[]): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    if (rgba[i * 4 + 3]! < 128) {
      out[i] = 0;
      continue;
    }
    let best = 0;
    let bestD = Infinity;
    for (let p = 0; p < palette.length; p++) {
      const c = palette[p]!;
      if ((c[3] ?? 255) < 128) continue;
      const dr = c[0] - rgba[i * 4]!;
      const dg = c[1] - rgba[i * 4 + 1]!;
      const db = c[2] - rgba[i * 4 + 2]!;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) { bestD = d; best = p; }
    }
    out[i] = best;
  }
  return out;
}

// Exact packer: single pass, code width tracked per emitted code.
function packCodes(_codes: number[], minCode: number, indices: Uint8Array): Uint8Array {
  const clear = 1 << minCode;
  const eoi = clear + 1;
  const out: number[] = [];
  let buf = 0;
  let bits = 0;
  const put = (code: number, width: number): void => {
    buf |= code << bits;
    bits += width;
    while (bits >= 8) {
      out.push(buf & 0xff);
      buf >>= 8;
      bits -= 8;
    }
  };

  const dict = new Map<string, number>();
  let next = eoi + 1;
  let width = minCode + 1;
  put(clear, width);
  let prefix = -1;
  const grow = (): void => {
    // Bump width once the next free code no longer fits.
    if (next > 1 << width && width < 12) width++;
  };
  for (const byte of indices) {
    const key = prefix + "," + byte;
    if (prefix === -1) {
      prefix = byte;
    } else if (dict.has(key)) {
      prefix = dict.get(key)!;
    } else {
      put(prefix, width);
      if (next < 4096) {
        dict.set(key, next);
        next++;
        grow();
      } else {
        // Table full: clear and restart (GIF-legal).
        put(clear, width);
        dict.clear();
        next = eoi + 1;
        width = minCode + 1;
      }
      prefix = byte;
    }
  }
  if (prefix !== -1) put(prefix, width);
  put(eoi, width);
  if (bits > 0) out.push(buf & 0xff);
  return new Uint8Array(out);
}

function subBlocks(data: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < data.length; i += 255) {
    const chunk = data.subarray(i, i + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0);
  return out;
}

export interface GifOptions {
  width: number;
  height: number;
  /** <= 256 colors; index 0 = transparent. */
  palette: RGBA[];
  loop?: number;
}

/** Animated GIF89a. Deterministic: same inputs -> same bytes. */
export function encodeGIF(frames: GifFrame[], opts: GifOptions): Uint8Array {
  const { width, height, palette, loop = 0 } = opts;
  if (frames.length === 0) throw new Error(`no frames. Fix: bake at least one frame first.`);
  if (palette.length > 256 || palette.length < 2) throw new Error(`palette must hold 2..256 colors. Fix: quantize first.`);
  for (const f of frames) {
    if (f.rgba.length !== width * height * 4) throw new Error(`frame size mismatch. Fix: bake all frames at ${width}x${height}.`);
  }
  const size = tableSize(palette.length);
  const minCode = Math.max(2, Math.ceil(Math.log2(size)));
  const out: number[] = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]; // GIF89a
  out.push(width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff);
  const sizeFlag = Math.log2(size) - 1;
  out.push(0xf0 | sizeFlag, 0, 0); // GCT flag, bg, aspect
  for (let i = 0; i < size; i++) {
    const c = palette[i] ?? [0, 0, 0, 255];
    out.push(c[0], c[1], c[2]);
  }
  if (loop >= 0) {
    out.push(0x21, 0xff, 11, ...[... "NETSCAPE2.0"].map((c) => c.charCodeAt(0)), 3, 1, loop & 0xff, (loop >> 8) & 0xff, 0);
  }
  for (const f of frames) {
    const delay = Math.max(0, Math.min(65535, Math.round(f.delayCs)));
    out.push(0x21, 0xf9, 4, 0x09, delay & 0xff, (delay >> 8) & 0xff, 0, 0); // GCE: trans flag, index 0
    out.push(0x2c, 0, 0, 0, 0, width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff, 0); // descriptor
    const indices = toIndices(f.rgba, palette);
    const packed = packCodes([], minCode, indices);
    out.push(minCode, ...subBlocks(packed));
  }
  out.push(0x3b);
  return new Uint8Array(out);
}
