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

/** Zero out pixels near the corner-average color (model backdrops).
 * Models render on solid backdrops; the corner average estimates it and any
 * pixel within `tolerance` (Euclidean RGB) is keyed transparent. Returns a
 * new buffer. Port of the example gait pipeline's keyBackground. */
export function keyOutBackground(src: Uint8ClampedArray, w: number, h: number, tolerance = 60): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src);
  const corner = (x: number, y: number): number => (y * w + x) * 4;
  const pts = [corner(0, 0), corner(w - 1, 0), corner(0, h - 1), corner(w - 1, h - 1)];
  const seed = [0, 1, 2].map((c) => pts.reduce((a, k) => a + src[k + c]!, 0) / pts.length);
  const tol2 = tolerance * tolerance;
  for (let i = 0; i < out.length; i += 4) {
    const dr = out[i]! - seed[0]!;
    const dg = out[i + 1]! - seed[1]!;
    const db = out[i + 2]! - seed[2]!;
    if (dr * dr + dg * dg + db * db < tol2) {
      out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 0;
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
  let finalIndices = cleanup ? cleanupIsolated(indices, outW, outH) : indices;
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
