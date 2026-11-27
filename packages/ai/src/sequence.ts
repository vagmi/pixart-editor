// Frame sequences (flipbooks) for simple assets: an explosive drum goes
// intact → red-hot → fireball → debris. Frame 0 is the picked render; every
// other frame is an image-model EDIT of that render (reference image), so the
// object keeps its style, scale and position. buildSequence() then treats all
// frames as one unit: one union crop box, frame 0's scale, one shared
// palette — so the sheet lines up and the intact sprite keeps its size.
import type { RGBA } from "@pixart/core";
import { backdropFor, type CharacterKind, type CharacterSpec } from "./character.js";
import { extractPalette, keyOutBackground, addOutline, downscaleArea, pixelize, type Pixelized } from "./pixelize.js";
import { opaqueBounds } from "./build.js";

export interface SequenceTemplate {
  id: string;
  label: string;
  blurb: string;
  kinds: CharacterKind[];
  /** One instruction per generated frame (frame 0 = the original). */
  frames: string[];
  fps: number;
}

export const SEQUENCE_TEMPLATES: SequenceTemplate[] = [
  {
    id: "explode", label: "Explode", blurb: "Glows red-hot, bursts into a fireball, leaves debris",
    kinds: ["obstacle", "item"], fps: 8,
    frames: [
      "it is about to explode: glowing red-hot and orange, bulging, with bright cracks and a few sparks",
      "it is exploding: a big round fireball burst of orange, yellow and white flame with flying fragments, the object mostly hidden inside the blast",
      "it has exploded: only scorched broken pieces and twisted fragments lying flat on the ground where it stood, with a little smoke",
    ],
  },
  {
    id: "break", label: "Break apart", blurb: "Cracks, splinters, ends as a pile of pieces",
    kinds: ["obstacle", "item"], fps: 8,
    frames: [
      "it is cracked and damaged, with visible splits, dents and a few small chips flying off",
      "it is breaking apart: pieces separating and flying outward mid-air",
      "it is destroyed: a small pile of broken pieces lying flat on the ground where it stood",
    ],
  },
  {
    id: "defeat", label: "Defeat", blurb: "Hurt flinch, vanishing puff, small remains",
    kinds: ["monster"], fps: 8,
    frames: [
      "it is hurt: flinching back with squinted eyes and a white impact flash on its body",
      "it is vanishing: dissolving into a round puff of smoke and small stars, the body barely visible",
      "only a tiny remnant is left on the ground (a small puddle or a few bits), the creature is gone",
    ],
  },
  {
    id: "collect", label: "Collect", blurb: "Sparkle burst when picked up",
    kinds: ["item"], fps: 12,
    frames: [
      "it is flashing bright white with a ring of sparkles around it",
      "it has turned into a burst of small sparkles and stars, the object itself almost gone",
    ],
  },
];

export function templatesFor(kind: CharacterKind): SequenceTemplate[] {
  return SEQUENCE_TEMPLATES.filter((t) => t.kinds.includes(kind));
}

/** Edit prompt for one frame. Locks style, framing and the key-out backdrop. */
export function sequenceFramePrompt(spec: CharacterSpec, instruction: string, backdropHex?: string): string {
  // Name the backdrop the ORIGINAL render actually has (it may predate the
  // current backdrop rule); fall back to the rule for new renders.
  const backdrop = backdropHex ? `background of exactly this color (${backdropHex.toUpperCase()})` : backdropFor(spec).phrase;
  return [
    "Edit this pixel-art game sprite.",
    "Keep the exact same art style, outline thickness, colors, scale, camera angle and position in the frame,",
    `and keep the same solid flat ${backdrop} filling the rest of the image.`,
    `Change only this: ${instruction.trim().replace(/\.$/, "")}.`,
    "One single sprite, no text, no border, no ground line, no shadow, square composition.",
  ].join(" ");
}

export interface RenderInput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface SequenceFrames {
  width: number;
  height: number;
  palette: RGBA[];
  /** Indexed frames (0 = transparent), same size, shared palette. */
  frames: Uint8Array[];
}

/** Nearest-neighbor resample of an RGBA render to (w, h). */
function resize(src: RenderInput, w: number, h: number): Uint8ClampedArray {
  if (src.width === w && src.height === h) return src.rgba;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w));
      out.set(src.rgba.subarray((sy * src.width + sx) * 4, (sy * src.width + sx) * 4 + 4), (y * w + x) * 4);
    }
  }
  return out;
}

function crop(rgba: Uint8ClampedArray, w: number, box: { x: number; y: number; w: number; h: number }): Uint8ClampedArray {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) out.set(rgba.subarray(((box.y + y) * w + box.x) * 4, ((box.y + y) * w + box.x + box.w) * 4), y * box.w * 4);
  return out;
}

const MAX_COLORS: Record<CharacterSpec["style"], number> = { nes8: 14, chunky16: 24, gba: 28, hd: 36 };

/**
 * Renders (frame 0 = original) → aligned indexed frames. Edits keep the
 * composition, so absolute positions are trusted (after normalizing each
 * render to frame 0's resolution); the union box holds every frame, and
 * frame 0's object sets the scale so the intact sprite stays `spec.size`.
 */
export function buildSequence(renders: RenderInput[], spec: CharacterSpec): SequenceFrames {
  if (renders.length === 0) throw new Error(`no frames. Fix: pass the original render first.`);
  const W = renders[0]!.width;
  const H = renders[0]!.height;
  const keyed = renders.map((r) => keyOutBackground(resize(r, W, H), W, H));
  const boxes = keyed.map((k, i) => {
    const b = opaqueBounds(k, W, H);
    if (!b && i === 0) throw new Error(`nothing left after background removal. Fix: pick another candidate.`);
    return b;
  });
  const b0 = boxes[0]!;
  const present = boxes.filter((b): b is NonNullable<typeof b> => !!b);
  const ux0 = Math.min(...present.map((b) => b.x));
  const uy0 = Math.min(...present.map((b) => b.y));
  const ux1 = Math.max(...present.map((b) => b.x + b.w));
  const uy1 = Math.max(...present.map((b) => b.y + b.h));
  const U = { x: ux0, y: uy0, w: ux1 - ux0, h: uy1 - uy0 };
  const k = Math.max(1, spec.size - 2) / Math.max(b0.w, b0.h);
  const outW = Math.max(1, Math.round(U.w * k));
  const outH = Math.max(1, Math.round(U.h * k));

  // One palette for the whole sheet: extracted from all frames together.
  const small = keyed.map((kd) => downscaleArea(crop(kd, W, U), U.w, U.h, outW, outH));
  const all = new Uint8ClampedArray(small.reduce((n, s) => n + s.length, 0));
  let o = 0;
  for (const s of small) { all.set(s, o); o += s.length; }
  const shared = extractPalette(all, MAX_COLORS[spec.style]);

  const pxs: Pixelized[] = keyed.map((kd) => {
    const px = pixelize(crop(kd, W, U), U.w, U.h, { outW, outH, mode: "clean", palette: shared });
    const PW = outW + 2;
    const PH = outH + 2;
    const padded = new Uint8Array(PW * PH);
    for (let y = 0; y < outH; y++) padded.set(px.indices.subarray(y * outW, (y + 1) * outW), (y + 1) * PW + 1);
    return addOutline({ width: PW, height: PH, indices: padded, palette: px.palette });
  });
  return unifyPalettes(pxs);
}

/** Merge per-frame palettes (clean mode compacts each one) into one. */
export function unifyPalettes(pxs: Pixelized[]): SequenceFrames {
  const key = (c: RGBA): string => (c[3] ?? 255) < 128 ? "clear" : `${c[0]},${c[1]},${c[2]}`;
  const palette: RGBA[] = [[0, 0, 0, 0]];
  const index = new Map<string, number>([["clear", 0]]);
  const frames = pxs.map((px) => {
    const remap = px.palette.map((c) => {
      const kk = key(c);
      let i = index.get(kk);
      if (i === undefined) {
        i = palette.length;
        index.set(kk, i);
        palette.push([c[0], c[1], c[2], 255]);
      }
      return i;
    });
    return Uint8Array.from(px.indices, (v) => remap[v]!);
  });
  if (palette.length > 256) throw new Error(`sequence needs ${palette.length} colors. Fix: use a lower-color style (8-bit) or fewer frames.`);
  return { width: pxs[0]!.width, height: pxs[0]!.height, palette, frames };
}
