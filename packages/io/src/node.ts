// Node adapters for the pure codec. Browser code must NOT import this
// module — use CompressionStream/DecompressionStream there instead.
import { deflateSync, inflateSync } from "node:zlib";
import type { DecodedPNG } from "./png.js";
import { decodePNG, encodePNG } from "./png.js";

export const nodeDeflate = (data: Uint8Array): Uint8Array => deflateSync(data);
export const nodeInflate = (data: Uint8Array): Uint8Array => inflateSync(data);

export function encodePNGNode(width: number, height: number, rgba: Uint8ClampedArray): Uint8Array {
  return encodePNG(width, height, rgba, nodeDeflate);
}

export function decodePNGNode(bytes: Uint8Array): DecodedPNG {
  return decodePNG(bytes, nodeInflate);
}
