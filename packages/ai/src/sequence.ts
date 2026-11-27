// Named frame animations (flipbooks): attack, taunt, hurt, defeat, explode…
// Every generated frame is an image-model EDIT of the picked render
// (reference image), so the subject keeps its style, scale and position.
//
// Registration: all animations of one asset share a GRID — a fixed scale `k`
// (output px per source px) and origin (ox, oy) in the picked render's
// coordinates. A frame's pixels land on grid cells, so attack and defeat line
// up exactly and switching animations in-game never jitters. Each animation
// covers a grid rect (its frames' union box); the asset canvas is the union
// of all rects, and existing frames are PADDED (not re-rendered) when a new
// animation needs more room, so pixel edits survive.
import type { RGBA } from "@pixart/core";
import { backdropFor, isRigged, type CharacterKind, type CharacterSpec } from "./character.js";
import { extractPalette, keyOutBackground, addOutline, downscaleArea, pixelize, type Pixelized } from "./pixelize.js";
import { opaqueBounds } from "./build.js";

export type AnimationEnd = "hold" | "return";

export interface SequenceTemplate {
  id: string;
  label: string;
  blurb: string;
  kinds: CharacterKind[];
  /** Instructions per generated frame (frame 0 = the base sprite). Keyed
   * by kind where the action differs (a monster bites, a knight swings). */
  frames: Partial<Record<CharacterKind | "default", string[]>>;
  fps: number;
  loop: boolean;
  /** After a one-shot: hold the last frame (defeat) or return to rest. */
  end: AnimationEnd;
}

const LIVING: CharacterKind[] = ["humanoid", "quadruped", "monster"];

export const SEQUENCE_TEMPLATES: SequenceTemplate[] = [
  {
    id: "attack", label: "Attack", blurb: "Wind-up, strike, recover", kinds: LIVING, fps: 10, loop: false, end: "return",
    frames: {
      humanoid: [
        "winding up an attack: weapon or fist pulled back, body coiled, weight on the back foot",
        "mid-attack: lunging forward and swinging the weapon (or punching) with a bright white motion arc in front",
        "recovering after the attack: weapon following through low, body leaning forward",
      ],
      quadruped: [
        "crouching low, about to pounce, ears back, teeth bared",
        "lunging forward mid-pounce with jaws wide open, front paws reaching out",
        "landing after the pounce, head low, front paws planted",
      ],
      default: [
        "rearing back, about to strike, looking aggressive",
        "lunging forward to strike with its main weapon (mouth, claws, tentacles or blade), a white impact arc in front",
        "pulling back after the strike, still aggressive",
      ],
    },
  },
  {
    id: "taunt", label: "Taunt", blurb: "Mocking gesture, loops nicely", kinds: LIVING, fps: 6, loop: false, end: "return",
    frames: {
      humanoid: [
        "taunting: one hand on hip, the other beckoning 'come on', smug grin",
        "taunting: laughing with head tilted back, shoulders shaking",
      ],
      quadruped: [
        "taunting: front paws stretched down, rear up in a playful bow, tail wagging",
        "taunting: barking (or roaring) with mouth open, chest puffed",
      ],
      default: [
        "taunting: puffing itself up bigger with a mocking grin",
        "taunting: roaring or cackling with mouth wide open, wiggling",
      ],
    },
  },
  {
    id: "hurt", label: "Hurt", blurb: "Quick flinch on taking damage", kinds: LIVING, fps: 10, loop: false, end: "return",
    frames: {
      default: [
        "it is hit: flinching backward with eyes squeezed shut and a white impact flash on its body",
        "recoiling from the hit, slightly off balance, wincing",
      ],
    },
  },
  {
    id: "defeat", label: "Defeat", blurb: "Falls or vanishes, holds the last frame", kinds: LIVING, fps: 8, loop: false, end: "hold",
    frames: {
      humanoid: [
        "staggering backward after a big hit, eyes closed, arms flung out",
        "falling backward toward the ground, weapon slipping from the hand",
        "knocked out, lying flat on the ground on its back, eyes as X marks",
      ],
      quadruped: [
        "yelping and staggering after a big hit, eyes squeezed shut",
        "collapsing sideways toward the ground, legs buckling",
        "knocked out, lying on its side on the ground, eyes as X marks",
      ],
      default: [
        "it is hurt: flinching back with squinted eyes and a white impact flash on its body",
        "it is vanishing: dissolving into a round puff of smoke and small stars, the body barely visible",
        "only a tiny remnant is left on the ground (a small puddle or a few bits), the creature is gone",
      ],
    },
  },
  {
    id: "jump", label: "Jump", blurb: "Crouch, airborne, land", kinds: ["humanoid", "quadruped"], fps: 8, loop: false, end: "return",
    frames: {
      default: [
        "crouching down, about to jump",
        "in the air mid-jump, legs tucked, body stretched upward",
        "landing from the jump, knees bent to absorb the impact",
      ],
    },
  },
  {
    id: "cast", label: "Cast spell", blurb: "Gathers glowing energy, releases it", kinds: ["humanoid"], fps: 8, loop: false, end: "return",
    frames: {
      default: [
        "raising both hands, gathering a small glowing ball of magic energy between them",
        "thrusting the hands forward, releasing a bright burst of magic energy",
      ],
    },
  },
  {
    id: "explode", label: "Explode", blurb: "Glows red-hot, bursts, leaves debris", kinds: ["obstacle", "item"], fps: 8, loop: false, end: "hold",
    frames: {
      default: [
        "it is about to explode: glowing red-hot and orange, bulging, with bright cracks and a few sparks",
        "it is exploding: a big round fireball burst of orange, yellow and white flame with flying fragments, the object mostly hidden inside the blast",
        "it has exploded: only scorched broken pieces and twisted fragments lying flat on the ground where it stood, with a little smoke",
      ],
    },
  },
  {
    id: "break", label: "Break apart", blurb: "Cracks, splinters, pile of pieces", kinds: ["obstacle", "item"], fps: 8, loop: false, end: "hold",
    frames: {
      default: [
        "it is cracked and damaged, with visible splits, dents and a few small chips flying off",
        "it is breaking apart: pieces separating and flying outward mid-air",
        "it is destroyed: a small pile of broken pieces lying flat on the ground where it stood",
      ],
    },
  },
  {
    id: "collect", label: "Collect", blurb: "Sparkle burst when picked up", kinds: ["item"], fps: 12, loop: false, end: "hold",
    frames: {
      default: [
        "it is flashing bright white with a ring of sparkles around it",
        "it has turned into a burst of small sparkles and stars, the object itself almost gone",
      ],
    },
  },
  {
    id: "activate", label: "Activate", blurb: "Powers up / opens (turrets, chests, doors)", kinds: ["obstacle"], fps: 8, loop: false, end: "hold",
    frames: {
      default: [
        "it is starting to activate: lights turning on, parts beginning to move or open",
        "it is fully activated: open or powered up, glowing lights, ready",
      ],
    },
  },
];

export function templatesFor(kind: CharacterKind): SequenceTemplate[] {
  return SEQUENCE_TEMPLATES.filter((t) => t.kinds.includes(kind));
}

export function templateFrames(t: SequenceTemplate, kind: CharacterKind): string[] {
  return [...(t.frames[kind] ?? t.frames.default ?? [])];
}

/** Edit prompt for one frame. Locks style, framing and the key-out backdrop. */
export function sequenceFramePrompt(spec: CharacterSpec, instruction: string, backdropHex?: string): string {
  // Name the backdrop the ORIGINAL render actually has (it may predate the
  // current backdrop rule); fall back to the rule for new renders.
  const backdrop = backdropHex ? `background of exactly this color (${backdropHex.toUpperCase()})` : backdropFor(spec).phrase;
  return [
    "Edit this pixel-art game sprite.",
    "Keep the exact same character or object, art style, outline thickness, colors, scale and camera angle,",
    "keep it in the same place in the frame (feet or base on the same ground line),",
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

/** Output-px per source-px + origin, in the base render's coordinates. */
export interface Grid {
  k: number;
  ox: number;
  oy: number;
  /** Base render size; other renders are normalized to it. */
  w0: number;
  h0: number;
}

/** A rectangle of grid cells (output pixels). */
export interface Rect {
  x0: number;
  y0: number;
  w: number;
  h: number;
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

/** Crop with out-of-bounds = transparent. */
function cropPadded(rgba: Uint8ClampedArray, w: number, h: number, x0: number, y0: number, cw: number, ch: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) {
    const sy = y0 + y;
    if (sy < 0 || sy >= h) continue;
    for (let x = 0; x < cw; x++) {
      const sx = x0 + x;
      if (sx < 0 || sx >= w) continue;
      out.set(rgba.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * cw + x) * 4);
    }
  }
  return out;
}

const MAX_COLORS: Record<CharacterSpec["style"], number> = { nes8: 14, chunky16: 24, gba: 28, hd: 36 };

/**
 * The grid for an asset, from its picked render. Characters use the whole
 * frame (matches pixelizeForSpec: size x size); simple assets use the tight
 * object box (matches buildSimple: longest side = size - 2, 1px pad).
 */
export function gridFromBase(base: RenderInput, spec: CharacterSpec): Grid {
  if (isRigged(spec.kind)) return { k: spec.size / base.width, ox: 0, oy: 0, w0: base.width, h0: base.height };
  const keyed = keyOutBackground(base.rgba, base.width, base.height);
  const b0 = opaqueBounds(keyed, base.width, base.height);
  if (!b0) throw new Error(`nothing left after background removal. Fix: pick another candidate.`);
  return { k: Math.max(1, spec.size - 2) / Math.max(b0.w, b0.h), ox: b0.x, oy: b0.y, w0: base.width, h0: base.height };
}

export interface GridFrames {
  /** Where the frames sit, in grid cells (includes the 1px outline pad). */
  rect: Rect;
  palette: RGBA[];
  /** Indexed frames, rect.w x rect.h, sharing `palette`. */
  frames: Uint8Array[];
}

/**
 * Render frames onto the grid: union object box → grid cells → crop the
 * matching source region of every frame → pixelize with one shared palette
 * (seeded with `basePalette` so existing colors are reused) → outline.
 * `fullFrame` (characters) renders the whole canvas region instead of the
 * union box so rest pose and actions share the character's full frame.
 */
export function renderOnGrid(renders: RenderInput[], grid: Grid, spec: CharacterSpec, basePalette: RGBA[] = [], fullFrame?: Rect): GridFrames {
  if (renders.length === 0) throw new Error(`no frames. Fix: generate at least one frame.`);
  const keyed = renders.map((r) => keyOutBackground(resize(r, grid.w0, grid.h0), grid.w0, grid.h0));
  let cx0: number, cy0: number, cx1: number, cy1: number;
  const boxes = keyed.map((k) => opaqueBounds(k, grid.w0, grid.h0)).filter((b): b is NonNullable<typeof b> => !!b);
  if (boxes.length === 0 && !fullFrame) throw new Error(`frames came back empty after background removal. Fix: regenerate.`);
  if (boxes.length) {
    cx0 = Math.floor((Math.min(...boxes.map((b) => b.x)) - grid.ox) * grid.k);
    cy0 = Math.floor((Math.min(...boxes.map((b) => b.y)) - grid.oy) * grid.k);
    cx1 = Math.ceil((Math.max(...boxes.map((b) => b.x + b.w)) - grid.ox) * grid.k);
    cy1 = Math.ceil((Math.max(...boxes.map((b) => b.y + b.h)) - grid.oy) * grid.k);
  } else {
    cx0 = fullFrame!.x0; cy0 = fullFrame!.y0; cx1 = cx0 + fullFrame!.w; cy1 = cy0 + fullFrame!.h;
  }
  if (fullFrame) {
    cx0 = Math.min(cx0, fullFrame.x0 + 1); cy0 = Math.min(cy0, fullFrame.y0 + 1);
    cx1 = Math.max(cx1, fullFrame.x0 + fullFrame.w - 1); cy1 = Math.max(cy1, fullFrame.y0 + fullFrame.h - 1);
  }
  const iw = Math.max(1, cx1 - cx0);
  const ih = Math.max(1, cy1 - cy0);
  const sx0 = Math.round(grid.ox + cx0 / grid.k);
  const sy0 = Math.round(grid.oy + cy0 / grid.k);
  const sw = Math.max(1, Math.round(iw / grid.k));
  const sh = Math.max(1, Math.round(ih / grid.k));
  const crops = keyed.map((kd) => cropPadded(kd, grid.w0, grid.h0, sx0, sy0, sw, sh));

  // One palette for all frames: existing colors first, then what's new.
  const small = crops.map((c) => downscaleArea(c, sw, sh, iw, ih));
  const all = new Uint8ClampedArray(small.reduce((n, s) => n + s.length, 0));
  let o = 0;
  for (const s of small) { all.set(s, o); o += s.length; }
  const extracted = extractPalette(all, MAX_COLORS[spec.style]);
  const shared = mergeColors(basePalette, extracted);

  const pxs: Pixelized[] = crops.map((c) => {
    const px = pixelize(c, sw, sh, { outW: iw, outH: ih, mode: "clean", palette: shared });
    const PW = iw + 2, PH = ih + 2;
    const padded = new Uint8Array(PW * PH);
    for (let y = 0; y < ih; y++) padded.set(px.indices.subarray(y * iw, (y + 1) * iw), (y + 1) * PW + 1);
    return addOutline({ width: PW, height: PH, indices: padded, palette: px.palette });
  });
  const u = unifyPalettes(pxs, basePalette);
  return { rect: { x0: cx0 - 1, y0: cy0 - 1, w: iw + 2, h: ih + 2 }, palette: u.palette, frames: u.frames };
}

/** Existing palette + only the genuinely NEW colors: an extracted color
 * within `snap` (RGB distance) of one we already have reuses it, so adding
 * animations doesn't bloat the palette with near-duplicates. */
export function mergeColors(base: RGBA[], add: RGBA[], snap = 20): RGBA[] {
  const out: RGBA[] = base.length ? base.map((c) => [...c] as RGBA) : [[0, 0, 0, 0]];
  for (const c of add) {
    if ((c[3] ?? 255) < 128) continue;
    const close = out.some((o) => (o[3] ?? 255) >= 128 && (o[0] - c[0]) ** 2 + (o[1] - c[1]) ** 2 + (o[2] - c[2]) ** 2 < snap * snap);
    if (!close) out.push([c[0], c[1], c[2], 255]);
  }
  return out;
}

export interface SequenceFrames {
  width: number;
  height: number;
  palette: RGBA[];
  frames: Uint8Array[];
}

/** Merge per-frame palettes (clean mode compacts each one) into one,
 * seeded with `base` (existing doc palette keeps its indices). */
export function unifyPalettes(pxs: Pixelized[], base: RGBA[] = []): SequenceFrames {
  const key = (c: RGBA): string => (c[3] ?? 255) < 128 ? "clear" : `${c[0]},${c[1]},${c[2]}`;
  const palette: RGBA[] = [[0, 0, 0, 0]];
  const index = new Map<string, number>([["clear", 0]]);
  for (const c of base) {
    const kk = key(c);
    if (!index.has(kk)) { index.set(kk, palette.length); palette.push([c[0], c[1], c[2], 255]); }
  }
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
  if (palette.length > 256) throw new Error(`animations need ${palette.length} colors. Fix: use a lower-color style (8-bit) or fewer animations.`);
  return { width: pxs[0]!.width, height: pxs[0]!.height, palette, frames };
}

/** One-shot convenience (tests, simple callers): base + edits on a fresh grid. */
export function buildSequence(renders: RenderInput[], spec: CharacterSpec): SequenceFrames {
  if (renders.length === 0) throw new Error(`no frames. Fix: pass the original render first.`);
  const grid = gridFromBase(renders[0]!, spec);
  const g = renderOnGrid(renders, grid, spec);
  return { width: g.rect.w, height: g.rect.h, palette: g.palette, frames: g.frames };
}
