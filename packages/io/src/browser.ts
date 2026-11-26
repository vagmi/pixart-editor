// Browser image I/O — platform decode/encode. Never imports node:* or pngjs.
// The studio loads layer PNG bytes from /api/layer and decodes here.
import type { DecodedPNG } from "./index.js";

/** Decode any PNG bytes to 8-bit RGBA via the platform decoder. */
export async function decodePNGbrowser(bytes: Uint8Array): Promise<DecodedPNG> {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buf], { type: "image/png" });
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    bitmap.close();
    throw new Error(`2d context unavailable. Fix: use a browser with canvas support.`);
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const img = ctx.getImageData(0, 0, width, height);
  return { width, height, rgba: new Uint8ClampedArray(img.data) };
}

/** Encode 8-bit RGBA to PNG bytes via canvas. */
export async function encodePNGbrowser(width: number, height: number, rgba: Uint8ClampedArray): Promise<Uint8Array> {
  if (rgba.length !== width * height * 4) throw new Error(`rgba length mismatch. Fix: pass width*height*4 bytes.`);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(`2d context unavailable. Fix: use a browser with canvas support.`);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error(`encode failed. Fix: retry; the canvas may be tainted.`);
  return new Uint8Array(await blob.arrayBuffer());
}
