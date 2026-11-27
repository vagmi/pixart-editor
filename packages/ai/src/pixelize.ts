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

/** Area-average downscale (box filter). RGB averages opaque pixels only
 * (transparent black must not bleed into fur as dark fringe); alpha records
 * opaque coverage, so clean mode can snap a hard edge. Deterministic. */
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
      let r = 0, g = 0, b = 0, opaque = 0, n = 0;
      for (let j = y0; j < y1 && j < srcH; j++) {
        for (let i = x0; i < x1 && i < srcW; i++) {
          const k = (j * srcW + i) * 4;
          n++;
          if (src[k + 3]! >= 128) {
            r += src[k]!; g += src[k + 1]!; b += src[k + 2]!;
            opaque++;
          }
        }
      }
      const k = (y * dstW + x) * 4;
      out[k] = opaque ? clamp8(r / opaque) : 0;
      out[k + 1] = opaque ? clamp8(g / opaque) : 0;
      out[k + 2] = opaque ? clamp8(b / opaque) : 0;
      out[k + 3] = clamp8((255 * opaque) / n);
    }
  }
  return out;
}

/** Backdrop estimate: the most common color (5-bit bins, then the exact
 * mean of that bin) in an outer band. Corners alone are fooled by the thin
 * dark frames image models like to draw around renders. */
export function estimateBackdrop(src: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  const band = Math.max(1, Math.round(Math.min(w, h) * 0.12));
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  const visit = (x: number, y: number): void => {
    const k = (y * w + x) * 4;
    const r = src[k]!, g = src[k + 1]!, b = src[k + 2]!;
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const e = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    e.n++; e.r += r; e.g += g; e.b += b;
    bins.set(key, e);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < band || x >= w - band || y < band || y >= h - band) visit(x, y);
    }
  }
  let best = { n: 0, r: 0, g: 0, b: 0 };
  for (const e of bins.values()) if (e.n > best.n) best = e;
  return [best.r / best.n, best.g / best.n, best.b / best.n];
}

/** Zero out the model backdrop. The backdrop color comes from
 * estimateBackdrop(); any pixel within `tolerance` (Euclidean RGB) is keyed
 * transparent. Then frame lines are stripped: walking inward from each edge
 * (max 6% of the size), a row/column that is mostly non-backdrop is a drawn
 * border, never the subject (prompts ask for a centered subject with margin).
 * Returns a new buffer. */
export function keyOutBackground(src: Uint8ClampedArray, w: number, h: number, tolerance = 60): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  const seed = estimateBackdrop(src, w, h);
  const tol2 = tolerance * tolerance;
  const isBg = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < out.length; i += 4, p++) {
    const dr = out[i]! - seed[0];
    const dg = out[i + 1]! - seed[1];
    const db = out[i + 2]! - seed[2];
    if (dr * dr + dg * dg + db * db < tol2) {
      isBg[p] = 1;
      out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0;
    }
  }
  const clear = (x: number, y: number): void => {
    const k = (y * w + x) * 4;
    out[k] = 0; out[k + 1] = 0; out[k + 2] = 0; out[k + 3] = 0;
  };
  const maxStrip = Math.max(1, Math.round(Math.min(w, h) * 0.06));
  const rowFrame = (y: number): boolean => {
    let n = 0;
    for (let x = 0; x < w; x++) n += isBg[y * w + x]!;
    return n < w * 0.5;
  };
  const colFrame = (x: number): boolean => {
    let n = 0;
    for (let y = 0; y < h; y++) n += isBg[y * w + x]!;
    return n < h * 0.5;
  };
  for (let y = 0; y < maxStrip && rowFrame(y); y++) for (let x = 0; x < w; x++) clear(x, y);
  for (let y = h - 1; y >= h - maxStrip && rowFrame(y); y--) for (let x = 0; x < w; x++) clear(x, y);
  for (let x = 0; x < maxStrip && colFrame(x); x++) for (let y = 0; y < h; y++) clear(x, y);
  for (let x = w - 1; x >= w - maxStrip && colFrame(x); x--) for (let y = 0; y < h; y++) clear(x, y);
  return out;
}

function keyOf(r: number, g: number, b: number, a: number): number {
  return (((r * 256 + g) * 256 + b) * 256 + a) >>> 0;
}

/** Palette of up to `maxColors` *visibly distinct* colors, most frequent
 * first. Pixels are binned (5 bits/channel, alpha < 128 = one transparent
 * bin), then bins are accepted greedily by frequency only if they are at
 * least `minDistance` (RGB) from every accepted color. Plain top-N exact
 * colors spent every slot on near-identical shades of the largest area
 * after a smooth downscale, so small features (eyes, crowns) vanished. */
export function extractPalette(rgba: Uint8ClampedArray, maxColors: number, minDistance = 24): RGBA[] {
  const TRANSPARENT = -1;
  const bins = new Map<number, { r: number; g: number; b: number; n: number; first: number }>();
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i]!, g = rgba[i + 1]!, b = rgba[i + 2]!;
    const k = rgba[i + 3]! < 128 ? TRANSPARENT : ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const e = bins.get(k);
    if (e) {
      e.n++; e.r += r; e.g += g; e.b += b;
    } else bins.set(k, { r, g, b, n: 1, first: i });
  }
  const ranked = [...bins.entries()]
    .map(([k, e]) => ({
      transparent: k === TRANSPARENT,
      color: (k === TRANSPARENT ? [0, 0, 0, 0] : [Math.round(e.r / e.n), Math.round(e.g / e.n), Math.round(e.b / e.n), 255]) as RGBA,
      n: e.n, first: e.first,
    }))
    .sort((p, q) => q.n - p.n || p.first - q.first);
  const limit = Math.max(1, maxColors);
  const out: typeof ranked = [];
  const far = (c: RGBA, min: number): boolean =>
    out.every((o) => o.transparent || (o.color[0] - c[0]) ** 2 + (o.color[1] - c[1]) ** 2 + (o.color[2] - c[2]) ** 2 >= min * min);
  // Pass 1 strict distinctness; pass 2 relaxes to fill leftover slots.
  for (const min of [minDistance, minDistance / 3]) {
    for (const e of ranked) {
      if (out.length >= limit) break;
      if (out.includes(e)) continue;
      if (e.transparent || far(e.color, min)) out.push(e);
    }
  }
  return out.sort((p, q) => q.n - p.n || p.first - q.first).map((e) => e.color);
}

/** Replace pixels that differ from all 4-neighbors with the top neighbor. */
export function cleanupIsolated(indices: Uint8Array, w: number, h: number, transparent = -1): Uint8Array {
  // Reads the input, writes a copy: no cascading erosion. A pixel is only an
  // outlier when >= 2 neighbors agree on another color, and cleanup never
  // changes the silhouette (opaque <-> transparent), so thin limbs survive.
  const out = new Uint8Array(indices);
  const at = (x: number, y: number): number => indices[y * w + x]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = at(x, y);
      const nbs: number[] = [];
      if (x > 0) nbs.push(at(x - 1, y));
      if (x < w - 1) nbs.push(at(x + 1, y));
      if (y > 0) nbs.push(at(x, y - 1));
      if (y < h - 1) nbs.push(at(x, y + 1));
      if (nbs.length === 0 || nbs.some((n) => n === v)) continue;
      const vClear = v === transparent;
      const freq = new Map<number, number>();
      for (const n of nbs) {
        if ((n === transparent) !== vClear) continue; // keep the silhouette
        freq.set(n, (freq.get(n) ?? 0) + 1);
      }
      let best = -1;
      let bestN = 1;
      for (const [c, n] of freq) if (n > bestN) { best = c; bestN = n; }
      if (best !== -1) out[y * w + x] = best;
    }
  }
  return out;
}

/**
 * Selective outline: silhouette-edge pixels take a dark outline color.
 * Separates limbs from body and sprite from background — the step that makes
 * a downscaled render read as pixel art. Returns a new Pixelized with the
 * outline color appended (deduped) to the palette.
 */
export function addOutline(px: Pixelized, color: RGBA = [32, 22, 16, 255]): Pixelized {
  const palette = [...px.palette];
  let oi = palette.findIndex(
    (c) => c[0] === color[0] && c[1] === color[1] && c[2] === color[2] && (c[3] ?? 255) === (color[3] ?? 255),
  );
  if (oi === -1) {
    oi = palette.length;
    palette.push([...color] as RGBA);
  }
  const indices = new Uint8Array(px.indices);
  const at = (x: number, y: number): number => indices[y * px.width + x]!;
  const edge: number[] = [];
  for (let y = 0; y < px.height; y++) {
    for (let x = 0; x < px.width; x++) {
      if (at(x, y) === 0) continue;
      if (x === 0 || y === 0 || x === px.width - 1 || y === px.height - 1 || at(x - 1, y) === 0 || at(x + 1, y) === 0 || at(x, y - 1) === 0 || at(x, y + 1) === 0) {
        edge.push(y * px.width + x);
      }
    }
  }
  for (const i of edge) indices[i] = oi;
  return { width: px.width, height: px.height, indices, palette };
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
  let finalPalette = pal.colors();
  const clearIdx = finalPalette.findIndex((c) => (c[3] ?? 255) < 128);
  let finalIndices = cleanup ? cleanupIsolated(indices, outW, outH, clearIdx) : indices;
  if (mode === "clean") {
    // Snap alpha to binary (transparent or opaque) and compact the palette.
    // Downscaling leaves semi-transparent edge pixels on assorted indices;
    // without this they render near-invisible (alpha < 128) yet count as
    // covered, defeating pinhole-fill and leaving white-fringe specks.
    const map = new Map<string, number>();
    const snapped: RGBA[] = [[0, 0, 0, 0]];
    map.set("0,0,0,0", 0);
    const remapped = new Uint8Array(finalIndices.length);
    for (let i = 0; i < finalIndices.length; i++) {
      const c = finalPalette[finalIndices[i]]!;
      const k = (c[3] ?? 255) < 128 ? "0,0,0,0" : `${c[0]},${c[1]},${c[2]},255`;
      let ni = map.get(k);
      if (ni === undefined) {
        ni = snapped.length;
        map.set(k, ni);
        const [r, g, b] = k.split(",").map(Number);
        snapped.push([r!, g!, b!, ni === 0 ? 0 : 255]);
      }
      remapped[i] = ni;
    }
    finalPalette = snapped;
    finalIndices = remapped;
  }
  // Bake treats index 0 as clear: transparent always rides first.
  const t = finalPalette.findIndex((c) => (c[3] ?? 255) === 0);
  if (t > 0) {
    const [tr] = finalPalette.splice(t, 1);
    finalPalette.unshift(tr!);
    finalIndices = finalIndices.map((v) => (v === 0 ? t : v === t ? 0 : v));
  } else if (t === -1) {
    finalPalette.unshift([0, 0, 0, 0]);
    finalIndices = finalIndices.map((v) => v + 1);
  }
  return { width: outW, height: outH, indices: finalIndices, palette: finalPalette };
}
