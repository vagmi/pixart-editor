// Node image I/O on pngjs (pure JS, no native toolchain). Handles every PNG
// variant (gray/RGB/RGBA, interlaced) — no hand-rolled codec. Browser code
// must NOT import this module; the studio decodes via platform APIs.
import { PNG } from "pngjs";
import type { DecodedPNG } from "./index.js";

/** Decode any PNG to 8-bit RGBA. Throws Fix: errors on bad input. */
export function decodePNGNode(bytes: Uint8Array): DecodedPNG {
  let png: PNG;
  try {
    png = PNG.sync.read(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  } catch {
    throw new Error(`not a PNG or corrupt file. Fix: re-export the file; do not hand-edit layer PNGs.`);
  }
  return { width: png.width, height: png.height, rgba: new Uint8ClampedArray(png.data) };
}

/** Encode 8-bit RGBA to PNG bytes. */
export function encodePNGNode(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  if (rgba.length !== width * height * 4) throw new Error(`rgba length mismatch. Fix: pass width*height*4 bytes.`);
  const png = new PNG({ width, height });
  Buffer.from(rgba).copy(png.data);
  return new Uint8Array(PNG.sync.write(png));
}
