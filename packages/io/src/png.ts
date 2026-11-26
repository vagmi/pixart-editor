// Pure PNG codec: 8-bit truecolor+alpha only. No platform imports —
// inflate/deflate are injected so Node (node:zlib) and browsers
// (CompressionStream) share this code. Errors carry Fix: hints.

export type Inflate = (data: Uint8Array) => Uint8Array;
export type Deflate = (data: Uint8Array) => Uint8Array;

export interface DecodedPNG {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function writeU32(out: number[], v: number): void {
  out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}

function writeChunk(out: number[], type: string, data: Uint8Array): void {
  writeU32(out, data.length);
  const typeBytes = new Uint8Array(4);
  for (let i = 0; i < 4; i++) typeBytes[i] = type.charCodeAt(i);
  out.push(...typeBytes);
  out.push(...data);
  const crcInput = new Uint8Array(4 + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, 4);
  writeU32(out, crc32(crcInput));
}

export function encodePNG(width: number, height: number, rgba: Uint8ClampedArray, deflate: Deflate): Uint8Array {
  if (rgba.length !== width * height * 4) throw new Error(`rgba length mismatch. Fix: pass width*height*4 bytes.`);
  const raw = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 4)] = 0; // filter type 0 (None)
    raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (1 + width * 4) + 1);
  }
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: truecolor+alpha
  const out: number[] = [...SIGNATURE];
  writeChunk(out, "IHDR", ihdr);
  writeChunk(out, "IDAT", deflate(raw));
  writeChunk(out, "IEND", new Uint8Array(0));
  return new Uint8Array(out);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePNG(bytes: Uint8Array, inflate: Inflate): DecodedPNG {
  for (let i = 0; i < SIGNATURE.length; i++) {
    if (bytes[i] !== SIGNATURE[i]) throw new Error(`not a PNG (bad signature). Fix: pass PNG bytes from encodePNG or a .png file.`);
  }
  let pos = 8;
  let width = 0;
  let height = 0;
  const idat: number[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  while (pos + 8 <= bytes.length) {
    const length = view.getUint32(pos);
    const type = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
    const data = bytes.subarray(pos + 8, pos + 8 + length);
    if (pos + 8 + length + 4 > bytes.length) throw new Error(`truncated ${type} chunk. Fix: re-export the file; do not hand-edit layer PNGs.`);
    if (type === "IHDR") {
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      if (data[8] !== 8 || data[9] !== 6)
        throw new Error(`unsupported PNG (depth ${data[8]}, type ${data[9]}). Fix: use 8-bit RGBA; convert with pixart pixelize.`);
    } else if (type === "IDAT") {
      idat.push(...data);
    } else if (type === "IEND") {
      break;
    }
    pos += 8 + length + 4;
  }
  if (width === 0 || height === 0) throw new Error(`missing IHDR. Fix: re-export the file; do not hand-edit layer PNGs.`);
  const raw = inflate(new Uint8Array(idat));
  const stride = width * 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    for (let x = 0; x < stride; x++) {
      const v = raw[p++]!;
      const a = x >= 4 ? rgba[y * stride + x - 4]! : 0;
      const b = y > 0 ? rgba[(y - 1) * stride + x]! : 0;
      const c = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4]! : 0;
      let r: number;
      switch (filter) {
        case 0: r = v; break;
        case 1: r = (v + a) & 0xff; break;
        case 2: r = (v + b) & 0xff; break;
        case 3: r = (v + ((a + b) >> 1)) & 0xff; break;
        case 4: r = (v + paeth(a, b, c)) & 0xff; break;
        default: throw new Error(`unknown filter ${filter} on row ${y}. Fix: re-export with a standard encoder.`);
      }
      rgba[y * stride + x] = r;
    }
  }
  return { width, height, rgba };
}
