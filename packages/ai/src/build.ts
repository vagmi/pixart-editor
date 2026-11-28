// buildCharacter: generated image → finished, rigged, animated character.
// One pure pipeline shared by the studio (browser), the CLI, and agents:
// key-out → pixelize → outline → split (quadruped | biped) → rig → clips.
// A failed split degrades to a single layer + idle, never a dead end.
import { closePinholes, makeLayerStack, makePalette, type RGBA } from "@pixart/core";
import { bakeClipFrames, makeClip, type BoneDef, type Clip, type SkinBinding, type Vec } from "@pixart/rig";
import { isRigged, sceneDims, type CharacterSpec } from "./character.js";
import { gridFromBase, renderOnGrid } from "./sequence.js";
import { addOutline, keyOutBackground, pixelize, type Pixelized } from "./pixelize.js";
import { splitBiped, splitQuadruped, type LuminanceAt } from "./segment.js";

export interface BuiltLayer {
  name: string;
  /** Palette indices, width*height, 0 = transparent. */
  indices: Uint8Array;
}

export interface BuiltCharacter {
  width: number;
  height: number;
  palette: RGBA[];
  /** Bottom-to-top composite order. */
  layers: BuiltLayer[];
  rig: { bones: BoneDef[]; bindings: SkinBinding[]; origin: Vec } | null;
  anims: Record<string, Clip>;
  /** Non-fatal problems (e.g. "legs not separable — idle only"). */
  warnings: string[];
}

const MAX_COLORS: Record<CharacterSpec["style"], number> = { nes8: 12, chunky16: 20, gba: 24, hd: 32 };

/** Pixelize a raw model render for a spec (exposed for previews). */
export function pixelizeForSpec(rgba: Uint8ClampedArray, w: number, h: number, spec: Pick<CharacterSpec, "size" | "style">): Pixelized {
  const keyed = keyOutBackground(rgba, w, h);
  const px = pixelize(keyed, w, h, { outW: spec.size, outH: spec.size, mode: "clean", maxColors: MAX_COLORS[spec.style] });
  return addOutline(px);
}

/** Leg segmentation needs ~128px: below that, legs blur together. Small
 * sprites are segmented at this size and the masks/pivots transferred. */
export const SEGMENT_SIZE = 128;

/** Nearest-sample a mask from (sw x sh) to (dw x dh), pixel centers. */
export function scaleMask(mask: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  if (sw === dw && sh === dh) return mask;
  const out = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(sh - 1, Math.floor(((y + 0.5) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(sw - 1, Math.floor(((x + 0.5) * sw) / dw));
      out[y * dw + x] = mask[sy * sw + sx]!;
    }
  }
  return out;
}

function scaleBones(bones: BoneDef[], k: number): BoneDef[] {
  if (k === 1) return bones;
  return bones.map((b) => ({
    ...b,
    length: Math.round(b.length * k),
    ...(b.offset ? { offset: { x: Math.round(b.offset.x * k), y: Math.round(b.offset.y * k) } } : {}),
  }));
}

function lumOf(px: Pixelized): LuminanceAt {
  return (x, y) => {
    const v = px.indices[y * px.width + x]!;
    if (v === 0) return null;
    const [r, g, b] = px.palette[v]!;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
}

function masked(px: Pixelized, mask: Uint8Array): Uint8Array {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) if (mask[i] && px.indices[i] !== 0) out[i] = px.indices[i]!;
  return out;
}

/** Bob amplitude scale: 1 at 48px, grows with size. */
function k(size: number): number {
  return Math.max(1, size / 48);
}

function idleClip(size: number): Clip {
  const a = Math.round(k(size) * 0.75) || 1;
  return makeClip(4, [{}, {}, {}, {}], true, [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: -a }, { x: 0, y: -a }]);
}

function quadrupedClips(size: number): Record<string, Clip> {
  const N = 8;
  const K = k(size);
  const walk = [], walkOff = [], gallop = [], gallopOff = [];
  const flight = [0, -1, -2, -3, -2, -1, 0, 0];
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    walk.push({ torso: 0.03 * Math.sin(t + Math.PI / 2), legF: 0.16 * Math.sin(t), legR: 0.16 * Math.sin(t + Math.PI) });
    walkOff.push({ x: 0, y: -Math.round(K * ((Math.sin(2 * t) + 1) / 2)) });
    gallop.push({ torso: 0.1 * Math.sin(t - 0.7), legF: 0.3 * Math.sin(t), legR: 0.3 * Math.sin(t - 1.4) });
    gallopOff.push({ x: 0, y: Math.round(flight[i]! * K) });
  }
  return { idle: idleClip(size), walk: makeClip(8, walk, true, walkOff), gallop: makeClip(12, gallop, true, gallopOff) };
}

function bipedClips(size: number): Record<string, Clip> {
  const N = 8;
  const K = k(size);
  const walk = [], walkOff = [];
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    walk.push({ torso: 0.02 * Math.sin(2 * t), legNear: 0.3 * Math.sin(t), legFar: -0.3 * Math.sin(t) });
    // Highest when the legs pass each other (|sin t| small).
    walkOff.push({ x: 0, y: -Math.round(K * (1 - Math.abs(Math.sin(t)))) });
  }
  return { idle: idleClip(size), walk: makeClip(8, walk, true, walkOff) };
}

/** Assemble layers/rig/clips from an already-pixelized sprite. */
export function rigPixelized(px: Pixelized, spec: Pick<CharacterSpec, "kind" | "size">, seg: Pixelized = px): BuiltCharacter {
  const W = px.width;
  const H = px.height;
  const SW = seg.width;
  const SH = seg.height;
  const k = W / SW;
  const down = (m: Uint8Array): Uint8Array => scaleMask(m, SW, SH, W, H);
  const base = { width: W, height: H, palette: px.palette.map((c) => [...c] as RGBA) };
  const origin = { x: 0, y: 0 };
  try {
    if (spec.kind === "quadruped") {
      const split = splitQuadruped(seg.indices, SW, SH, lumOf(seg), origin);
      const [rFar, fFar, rNear, fNear] = split.layers;
      return {
        ...base,
        layers: [
          { name: rFar!.name, indices: masked(px, down(rFar!.mask)) },
          { name: fFar!.name, indices: masked(px, down(fFar!.mask)) },
          { name: "body", indices: new Uint8Array(px.indices) },
          { name: rNear!.name, indices: masked(px, down(rNear!.mask)) },
          { name: fNear!.name, indices: masked(px, down(fNear!.mask)) },
        ],
        rig: {
          bones: scaleBones(split.bones, k),
          bindings: [split.bindings[0]!, split.bindings[2]!, { layer: "body", bone: "torso" }, split.bindings[1]!, split.bindings[3]!],
          origin,
        },
        anims: quadrupedClips(spec.size),
        warnings: [],
      };
    }
    const split = splitBiped(seg.indices, SW, SH, lumOf(seg), origin);
    const punch = down(split.punch);
    const body = new Uint8Array(px.indices);
    for (let i = 0; i < body.length; i++) if (punch[i]) body[i] = 0;
    return {
      ...base,
      layers: [
        { name: "leg_far", indices: masked(px, down(split.layers[0]!.mask)) },
        { name: "body", indices: body },
        { name: "leg_near", indices: masked(px, down(split.layers[1]!.mask)) },
      ],
      rig: { bones: scaleBones(split.bones, k), bindings: [split.bindings[0]!, { layer: "body", bone: "torso" }, split.bindings[1]!], origin },
      anims: bipedClips(spec.size),
      warnings: [],
    };
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return {
      ...base,
      layers: [{ name: "body", indices: new Uint8Array(px.indices) }],
      rig: null,
      anims: { idle: idleClip(spec.size) },
      warnings: [`auto-rig skipped (idle only): ${why}`],
    };
  }
}

/**
 * Opaque bounds of an RGBA image, ignoring stray specks: a row/column only
 * counts when it holds >= `minRun` opaque pixels (key-out leaves dust).
 */
export function opaqueBounds(
  rgba: Uint8ClampedArray, w: number, h: number, minRun = Math.max(2, Math.round(Math.min(w, h) * 0.004)),
): { x: number; y: number; w: number; h: number } | null {
  const rows = new Uint32Array(h);
  const cols = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3]! >= 128) {
        rows[y]!++;
        cols[x]!++;
      }
    }
  }
  const first = (a: Uint32Array): number => a.findIndex((n) => n >= minRun);
  const last = (a: Uint32Array): number => {
    for (let i = a.length - 1; i >= 0; i--) if (a[i]! >= minRun) return i;
    return -1;
  };
  const y0 = first(rows), y1 = last(rows), x0 = first(cols), x1 = last(cols);
  if (y0 < 0 || x0 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

function crop(rgba: Uint8ClampedArray, w: number, box: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    out.set(rgba.subarray(((box.y + y) * w + box.x) * 4, ((box.y + y) * w + box.x + box.w) * 4), y * box.w * 4);
  }
  return out;
}

/**
 * Simple asset (monster / item / obstacle): one tight sprite, no rig, no
 * baked clips — motion and sparkle come from runtime effects. Crops to the
 * object at full resolution, then pixelizes so the LONGEST side = size
 * (a 32px rifle is ~32x12, not a 32x32 box of air).
 */
export function buildSimple(rgba: Uint8ClampedArray, w: number, h: number, spec: CharacterSpec): BuiltCharacter {
  // Same grid path as animations, so a later animation's base frame matches
  // this sprite pixel-for-pixel (and the artist's edits to it are kept).
  const render = { width: w, height: h, rgba };
  const g = renderOnGrid([render], gridFromBase(render, spec), spec);
  return {
    width: g.rect.w, height: g.rect.h,
    palette: g.palette.map((c) => [...c] as RGBA),
    layers: [{ name: "body", indices: g.frames[0]! }],
    rig: null,
    anims: {},
    warnings: [],
  };
}

const SCENE_COLORS: Record<CharacterSpec["style"], number> = { nes8: 16, chunky16: 32, gba: 40, hd: 48 };

/**
 * Cut scene: a full-bleed, opaque illustration. No key-out, no outline, no
 * rig. Center-crops the render to the exact aspect, then pixelizes to the
 * scene size with a richer palette than sprites. Index 0 stays reserved for
 * "clear" (layers treat it as transparent), so an opaque scene never loses
 * its first color.
 */
export function buildScene(rgba: Uint8ClampedArray, w: number, h: number, spec: CharacterSpec): BuiltCharacter {
  const { w: W, h: H } = sceneDims(spec);
  // Center crop to W:H.
  let cw = w, ch = Math.round((w * H) / W);
  if (ch > h) { ch = h; cw = Math.round((h * W) / H); }
  const x0 = Math.floor((w - cw) / 2), y0 = Math.floor((h - ch) / 2);
  const crop = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) crop.set(rgba.subarray(((y0 + y) * w + x0) * 4, ((y0 + y) * w + x0 + cw) * 4), y * cw * 4);
  for (let i = 3; i < crop.length; i += 4) crop[i] = 255; // scenes are opaque
  const px = pixelize(crop, cw, ch, { outW: W, outH: H, mode: "clean", maxColors: SCENE_COLORS[spec.style] });
  let palette = px.palette.map((c) => [...c] as RGBA);
  let indices = px.indices;
  if ((palette[0]![3] ?? 255) !== 0) {
    palette = [[0, 0, 0, 0], ...palette];
    indices = Uint8Array.from(indices, (v) => v + 1);
  }
  return { width: W, height: H, palette, layers: [{ name: "body", indices }], rig: null, anims: {}, warnings: [] };
}

/** Any kind: characters get rigged + animated, assets get a tight sprite,
 * cut scenes get a full-bleed illustration. */
export function buildAsset(rgba: Uint8ClampedArray, w: number, h: number, spec: CharacterSpec): BuiltCharacter {
  if (spec.kind === "scene") return buildScene(rgba, w, h, spec);
  return isRigged(spec.kind) ? buildCharacter(rgba, w, h, spec) : buildSimple(rgba, w, h, spec);
}

/** Full pipeline from a raw model render. */
export function buildCharacter(rgba: Uint8ClampedArray, w: number, h: number, spec: CharacterSpec): BuiltCharacter {
  const px = pixelizeForSpec(rgba, w, h, spec);
  const seg = spec.size < SEGMENT_SIZE ? pixelizeForSpec(rgba, w, h, { ...spec, size: SEGMENT_SIZE }) : px;
  return rigPixelized(px, spec, seg);
}

/** Bake one clip to RGBA frames (preview + export). */
export function bakeAnimation(
  c: Pick<BuiltCharacter, "width" | "height" | "palette" | "layers" | "rig">,
  clip: Clip,
): Uint8ClampedArray[] {
  const palette = makePalette(c.palette);
  const stack = makeLayerStack(c.width, c.height, palette);
  for (const l of c.layers) stack.addLayer(l.name).buffer.data.set(l.indices);
  const bones = c.rig?.bones ?? [];
  const bindings = c.rig?.bindings ?? [];
  return bakeClipFrames(stack, bones, bindings, clip, c.rig?.origin).map((flat) => {
    closePinholes(flat);
    return flat.toRGBA(palette);
  });
}
