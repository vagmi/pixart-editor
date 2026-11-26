// Provider interface + pixelize pipeline. This module is pure (no Node
// imports): providers that need fetch/zlib live in ./node.
import type { RGBA } from "@pixart/core";
import { makePalette } from "@pixart/core";

export interface GenerateRequest {
  prompt: string;
  width: number;
  height: number;
  seed?: number;
}

export interface GeneratedImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface ImageProvider {
  name: string;
  generate(req: GenerateRequest): Promise<GeneratedImage>;
}

export type PixelizeMode = "faithful" | "clean";

export interface PixelizeOptions {
  outW: number;
  outH: number;
  /** Project palette. Omitted = auto-extract from source. */
  palette?: RGBA[];
  maxColors?: number;
  mode?: PixelizeMode;
  /** Remove single-pixel outliers. Default: true in clean mode. */
  cleanup?: boolean;
}

export interface Pixelized {
  width: number;
  height: number;
  indices: Uint8Array;
  palette: RGBA[];
}

function clamp8(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** Area-average downscale (box filter). Deterministic, no ringing. */
export function downscaleArea(src: Uint8ClampedArray, srcW: number, srcH: number, dstW: number, dstH: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(dstW * dstH * 4);
  const sx = srcW / dstW;
  const sy = srcH / dstH;
  for (let y = 0; y < dstH; y++) {
    for (let x = 0; x < dstW; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      const y0 = Math.floor(y * sy);
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let j = y0; j < y1 && j < srcH; j++) {
        for (let i = x0; i < x1 && i < srcW; i++) {
          const k = (j * srcW + i) * 4;
          r += src[k]!; g += src[k + 1]!; b += src[k + 2]!; a += src[k + 3]!;
          n++;
        }
      }
      const k = (y * dstW + x) * 4;
      out[k] = clamp8(r / n); out[k + 1] = clamp8(g / n); out[k + 2] = clamp8(b / n); out[k + 3] = clamp8(a / n);
    }
  }
  return out;
}

function keyOf(r: number, g: number, b: number, a: number): number {
  return (((r * 256 + g) * 256 + b) * 256 + a) >>> 0;
}

/** Top-N most frequent exact colors, transparent-first stable. */
export function extractPalette(rgba: Uint8ClampedArray, maxColors: number): RGBA[] {
  const counts = new Map<number, { color: RGBA; n: number; first: number }>();
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!, a = rgba[i + 3]!;
    const k = keyOf(r, g, b, a);
    const e = counts.get(k);
    if (e) e.n++;
    else counts.set(k, { color: [r, g, b, a], n: 1, first: i });
  }
  return [...counts.values()]
    .sort((p, q) => q.n - p.n || p.first - q.first)
    .slice(0, Math.max(1, maxColors))
    .map((e) => e.color);
}

/** Replace pixels that differ from all 4-neighbors with the top neighbor. */
export function cleanupIsolated(indices: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(indices);
  const at = (x: number, y: number): number => out[y * w + x]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = at(x, y);
      const nbs: number[] = [];
      if (x > 0) nbs.push(at(x - 1, y));
      if (x < w - 1) nbs.push(at(x + 1, y));
      if (y > 0) nbs.push(at(x, y - 1));
      if (y < h - 1) nbs.push(at(x, y + 1));
      if (nbs.length > 0 && nbs.every((n) => n !== v)) {
        const freq = new Map<number, number>();
        for (const n of nbs) freq.set(n, (freq.get(n) ?? 0) + 1);
        let best = nbs[0]!;
        let bestN = -1;
        for (const [c, n] of freq) if (n > bestN) { best = c; bestN = n; }
        out[y * w + x] = best;
      }
    }
  }
  return out;
}

/**
 * Full pipeline: downscale -> palette (project or auto) -> quantize ->
 * optional cleanup. `faithful` keeps source colors (auto palette);
 * `clean` snaps to the project palette and removes outliers.
 */
export function pixelize(src: Uint8ClampedArray, srcW: number, srcH: number, opts: PixelizeOptions): Pixelized {
  const { outW, outH, maxColors = 16, mode = "clean" } = opts;
  const small = downscaleArea(src, srcW, srcH, outW, outH);
  const palette = mode === "faithful" || !opts.palette ? extractPalette(small, maxColors) : opts.palette;
  const pal = makePalette(palette);
  const indices = new Uint8Array(outW * outH);
  for (let i = 0; i < outW * outH; i++) {
    indices[i] = pal.nearestIndex([small[i * 4]!, small[i * 4 + 1]!, small[i * 4 + 2]!, small[i * 4 + 3]!]);
  }
  const cleanup = opts.cleanup ?? mode === "clean";
  return { width: outW, height: outH, indices: cleanup ? cleanupIsolated(indices, outW, outH) : indices, palette: pal.colors() };
}
