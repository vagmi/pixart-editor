// Provider interface + pixelize pipeline. This module is pure (no Node
// imports): providers that need fetch/zlib live in ./node.
import type { RGBA } from "@pixart/core";
import { makePalette } from "@pixart/core";

export interface GenerateRequest {
  prompt: string;
  width: number;
  height: number;
  seed?: number;
  /** PNG bytes to edit (image-to-image). Sent before the text part. */
  reference?: Uint8Array;
  /** Model aspect ratio ("1:1" default, "16:9", "9:16"). */
  aspectRatio?: string;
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

/** Max per-channel Sobel magnitude (|gx| + |gy|), clamped at the borders. */
export function colorEdges(rgba: Uint8ClampedArray, w: number, h: number): Uint16Array {
  const out = new Uint16Array(w * h);
  const at = (x: number, y: number, c: number): number =>
    rgba[((Math.min(h - 1, Math.max(0, y)) * w) + Math.min(w - 1, Math.max(0, x))) * 4 + c]!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let best = 0;
      for (let c = 0; c < 3; c++) {
        const gx = at(x + 1, y - 1, c) + 2 * at(x + 1, y, c) + at(x + 1, y + 1, c) - at(x - 1, y - 1, c) - 2 * at(x - 1, y, c) - at(x - 1, y + 1, c);
        const gy = at(x - 1, y + 1, c) + 2 * at(x, y + 1, c) + at(x + 1, y + 1, c) - at(x - 1, y - 1, c) - 2 * at(x, y - 1, c) - at(x + 1, y - 1, c);
        const m = Math.abs(gx) + Math.abs(gy);
        if (m > best) best = m;
      }
      out[y * w + x] = best;
    }
  }
  return out;
}

export interface KeyOutOptions {
  /** Backdrop-colored if within this RGB distance (flood-fill eligibility). */
  tolerance?: number;
  /** Enclosed pockets must be this close to the backdrop to be removed. */
  pocketTolerance?: number;
  /** Sobel magnitude that counts as an edge (blocks the fill). */
  edge?: number;
}

/**
 * Remove the model backdrop WITHOUT deleting look-alike colors inside the
 * sprite (a red squid on a crimson-magenta backdrop lost its body to the old
 * global color key). Canny-style, deterministic, no model:
 *  1. strip drawn frame lines at the image edges;
 *  2. flood-fill from the border through backdrop-colored pixels, but never
 *     across a strong color edge (Sobel) — the sprite outline is a wall;
 *  3. clear enclosed pockets (gaps between tentacles/legs) only when they
 *     are flat AND a tight match to the backdrop;
 *  4. eat a 2px anti-aliased fringe next to removed pixels.
 * Returns a new buffer (removed pixels → [0,0,0,0]).
 */
export function keyOutBackground(src: Uint8ClampedArray, w: number, h: number, opts: KeyOutOptions | number = {}): Uint8ClampedArray {
  const o: KeyOutOptions = typeof opts === "number" ? { tolerance: opts } : opts;
  const tol = o.tolerance ?? 60;
  const pocketTol = o.pocketTolerance ?? 28;
  const EDGE = o.edge ?? 150;
  const n = w * h;
  const seed = estimateBackdrop(src, w, h);
  const d2 = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const dr = src[p * 4]! - seed[0], dg = src[p * 4 + 1]! - seed[1], db = src[p * 4 + 2]! - seed[2];
    d2[p] = dr * dr + dg * dg + db * db;
  }
  const near = (p: number): boolean => d2[p]! < tol * tol;
  const cleared = new Uint8Array(n);

  // 1. Frame lines: an edge row/column that is mostly NOT backdrop.
  const maxStrip = Math.max(1, Math.round(Math.min(w, h) * 0.06));
  const rowFrame = (y: number): boolean => { let k = 0; for (let x = 0; x < w; x++) k += near(y * w + x) ? 1 : 0; return k < w * 0.5; };
  const colFrame = (x: number): boolean => { let k = 0; for (let y = 0; y < h; y++) k += near(y * w + x) ? 1 : 0; return k < h * 0.5; };
  for (let y = 0; y < maxStrip && rowFrame(y); y++) for (let x = 0; x < w; x++) cleared[y * w + x] = 1;
  for (let y = h - 1; y >= h - maxStrip && rowFrame(y); y--) for (let x = 0; x < w; x++) cleared[y * w + x] = 1;
  for (let x = 0; x < maxStrip && colFrame(x); x++) for (let y = 0; y < h; y++) cleared[y * w + x] = 1;
  for (let x = w - 1; x >= w - maxStrip && colFrame(x); x--) for (let y = 0; y < h; y++) cleared[y * w + x] = 1;

  // Edges computed as if the frame were backdrop (so it doesn't wall us in).
  const work = new Uint8ClampedArray(src);
  for (let p = 0; p < n; p++) if (cleared[p]) work.set([seed[0], seed[1], seed[2], 255], p * 4);
  const edges = colorEdges(work, w, h);

  // 2. Border flood fill through backdrop-colored, non-edge pixels.
  const queue = new Int32Array(n);
  let qh = 0, qt = 0;
  const visit = (p: number): void => {
    // Near-exact backdrop passes even on an edge (tiny gaps); anything
    // merely similar must also be flat, so the fill can't cross an outline.
    if (cleared[p] === 2 || !near(p) || (edges[p]! >= EDGE && d2[p]! >= pocketTol * pocketTol)) return;
    cleared[p] = 2;
    queue[qt++] = p;
  };
  for (let p = 0; p < n; p++) {
    const x = p % w, y = (p / w) | 0;
    const onBorder = x === 0 || y === 0 || x === w - 1 || y === h - 1;
    if (cleared[p] === 1) {
      // Frame pixels seed their inward neighbors.
      if (x > 0) visit(p - 1); if (x < w - 1) visit(p + 1); if (y > 0) visit(p - w); if (y < h - 1) visit(p + w);
    } else if (onBorder) visit(p);
  }
  while (qh < qt) {
    const p = queue[qh++]!;
    const x = p % w;
    if (x > 0) visit(p - 1);
    if (x < w - 1) visit(p + 1);
    if (p >= w) visit(p - w);
    if (p < n - w) visit(p + w);
  }

  // 3. Enclosed pockets: flat, tight-match components not reached above.
  const minPocket = Math.max(12, Math.round(n * 0.0002));
  const seen = new Uint8Array(n);
  const tight = (p: number): boolean => d2[p]! < pocketTol * pocketTol && edges[p]! < EDGE;
  for (let s0 = 0; s0 < n; s0++) {
    if (seen[s0] || cleared[s0] || !tight(s0)) continue;
    qh = 0; qt = 0;
    queue[qt++] = s0;
    seen[s0] = 1;
    while (qh < qt) {
      const p = queue[qh++]!;
      const x = p % w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1]) {
        if (q < 0 || seen[q] || cleared[q] || !tight(q)) continue;
        seen[q] = 1;
        queue[qt++] = q;
      }
    }
    if (qt >= minPocket) for (let i = 0; i < qt; i++) cleared[queue[i]!] = 3;
  }

  // 4. Fringe: anti-aliased boundary pixels (blocked by the edge test) that
  // still lean toward the backdrop, next to removed pixels. Two passes.
  const fringe = (tol * 1.5) ** 2;
  for (let pass = 0; pass < 2; pass++) {
    const add: number[] = [];
    for (let p = 0; p < n; p++) {
      if (cleared[p] || d2[p]! >= fringe) continue;
      const x = p % w;
      if ((x > 0 && cleared[p - 1]) || (x < w - 1 && cleared[p + 1]) || (p >= w && cleared[p - w]) || (p < n - w && cleared[p + w])) add.push(p);
    }
    for (const p of add) cleared[p] = 4;
  }

  const out = new Uint8ClampedArray(src);
  for (let p = 0; p < n; p++) if (cleared[p]) { out[p * 4] = 0; out[p * 4 + 1] = 0; out[p * 4 + 2] = 0; out[p * 4 + 3] = 0; }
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
