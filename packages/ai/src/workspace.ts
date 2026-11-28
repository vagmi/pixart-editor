// Workspace = a folder of characters, one subdir each. Shared by the
// `pixart create/pick/export` CLI and the studio server so agents and
// artists produce identical trees:
//
//   <ws>/<slug>/character.json        spec + compiled prompt + candidates
//   <ws>/<slug>/candidates/c0.png …   raw model renders (pick one)
//   <ws>/<slug>/sprite.pixart.json    layers + palette + rig + anims
//   <ws>/<slug>/layers/*.png
//   <ws>/<slug>/out/                  preview.png, <anim>.gif, <anim>-sheet/
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RGBA } from "@pixart/core";
import { decodePNGNode, encodePNGNode } from "@pixart/io/node";
import { loadLayerPNG, readPixartJson, saveLayerPNG, writePixartJson, type PixartDoc } from "@pixart/io/project";
import { encodeGIF, packGrid } from "@pixart/export";
import { bakeAnimation, buildAsset, opaqueBounds, type BuiltCharacter } from "./build.js";
import { buildPrompt, describeSpec, isRigged, slugify, validateSpec, type CharacterSpec } from "./character.js";
import { makeManifest, normalizeEffects, parseHexColor, phaserSnippet, phaserTypes, type EffectId, type PhaserAnimation } from "./effects.js";
import { SEQUENCE_TEMPLATES, gridFromBase, renderOnGrid, sequenceFramePrompt, templateFrames, type AnimationEnd, type Grid, type Rect } from "./sequence.js";
import { estimateBackdrop } from "./pixelize.js";
import type { GeneratedImage, ImageProvider } from "./pixelize.js";

export interface CharacterMeta {
  version: 1;
  name: string;
  spec: CharacterSpec;
  prompt: string;
  model?: string;
  createdAt: string;
  candidates: string[];
  picked: number | null;
  warnings?: string[];
  /** @deprecated single sequence (session 3); migrated into `animations`. */
  sequence?: { name: string; template: string | null; instructions: string[]; fps: number; renders: string[] };
  /** Registration shared by every flipbook animation (see sequence.ts). */
  grid?: Grid;
  /** Doc pixel (0,0) = grid cell (x0, y0). */
  canvas?: { x0: number; y0: number };
  /** Layer used as frame 0 of every animation (rest pose / intact). */
  baseLayer?: string;
  /** Named flipbook animations and the raw renders they came from. */
  animations?: Record<string, AnimationMeta>;
  /** Per-candidate warnings, e.g. { "candidates/c2.png": ["text"] }. */
  flags?: Record<string, string[]>;
}

export interface AnimationMeta {
  template: string | null;
  instructions: string[];
  fps: number;
  loop: boolean;
  end: AnimationEnd;
  /** Raw edit renders (frame 1..n), relative to the asset dir. */
  renders: string[];
}

export interface CharacterSummary {
  slug: string;
  dir: string;
  name: string;
  description: string;
  kind: CharacterSpec["kind"] | null;
  width: number | null;
  height: number | null;
  anims: string[];
  candidates: number;
  picked: number | null;
  /** Runtime effects from the spec. */
  effects: string[];
  effectColor: string | null;
  /** Relative to dir, when present. */
  preview: string | null;
  updatedAt: number;
}

function writeJSON(path: string, v: unknown): void {
  writeFileSync(path, JSON.stringify(v, null, 2) + "\n");
}

export function readMeta(dir: string): CharacterMeta | null {
  const p = join(dir, "character.json");
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, "utf8")) as CharacterMeta;
  } catch {
    throw new Error(`cannot read ${p}. Fix: delete it and re-run \`pixart create\`.`);
  }
}

function uniqueSlug(ws: string, base: string): string {
  let slug = base;
  for (let i = 2; existsSync(join(ws, slug)); i++) slug = `${base}-${i}`;
  return slug;
}

/** Create `<ws>/<slug>/character.json` for a spec. Returns the new dir. */
export function startCharacter(ws: string, raw: Partial<CharacterSpec>, opts: { name?: string; model?: string } = {}): { slug: string; dir: string; meta: CharacterMeta } {
  const spec = validateSpec(raw);
  const root = resolve(ws);
  mkdirSync(root, { recursive: true });
  const name = opts.name?.trim() || [spec.subject, spec.details].filter(Boolean).join(" ");
  const slug = uniqueSlug(root, slugify(name));
  const dir = join(root, slug);
  mkdirSync(join(dir, "candidates"), { recursive: true });
  const meta: CharacterMeta = {
    version: 1, name, spec, prompt: buildPrompt(spec), model: opts.model,
    createdAt: new Date().toISOString(), candidates: [], picked: null,
  };
  writeJSON(join(dir, "character.json"), meta);
  return { slug, dir, meta };
}

/** Append raw renders as candidates/cN.png. Returns their relative paths.
 * `flags[i]` records problems with render i (e.g. ["text"]). */
export function saveCandidates(dir: string, images: GeneratedImage[], flags: string[][] = []): string[] {
  const meta = readMeta(dir);
  if (!meta) throw new Error(`no character.json in ${dir}. Fix: run \`pixart create\` first.`);
  mkdirSync(join(dir, "candidates"), { recursive: true });
  const files = images.map((img, i) => {
    const file = `candidates/c${meta.candidates.length + i}.png`;
    writeFileSync(join(dir, file), encodePNGNode(img.width, img.height, img.rgba));
    if (flags[i]?.length) meta.flags = { ...(meta.flags ?? {}), [file]: flags[i]! };
    return file;
  });
  meta.candidates.push(...files);
  writeJSON(join(dir, "character.json"), meta);
  return files;
}

export interface CandidateOptions {
  /** Returns true when the image contains text (cut scenes must not). A
   * flagged render is regenerated once, then kept with a "text" flag. */
  checkText?: (img: GeneratedImage) => Promise<boolean>;
}

/** Generate n candidates in parallel; failures are reported, not fatal. */
export async function generateCandidates(
  provider: ImageProvider,
  spec: CharacterSpec,
  n: number,
  opts: CandidateOptions = {},
): Promise<{ images: GeneratedImage[]; errors: string[]; flags: string[][] }> {
  const prompt = buildPrompt(spec);
  const aspectRatio = spec.kind === "scene" ? spec.aspect ?? "16:9" : "1:1";
  const hasText = async (img: GeneratedImage): Promise<boolean> => {
    if (!opts.checkText) return false;
    try { return await opts.checkText(img); } catch { return false; } // unknown ≠ text
  };
  const one = async (seed: number): Promise<{ img: GeneratedImage; flags: string[] }> => {
    let img = await provider.generate({ prompt, width: 1024, height: 1024, seed, aspectRatio });
    if (await hasText(img)) {
      img = await provider.generate({ prompt, width: 1024, height: 1024, seed: seed + 1000, aspectRatio });
      if (await hasText(img)) return { img, flags: ["text"] };
    }
    return { img, flags: [] };
  };
  const settled = await Promise.allSettled(Array.from({ length: n }, (_, i) => one(i)));
  const images: GeneratedImage[] = [];
  const flags: string[][] = [];
  const errors: string[] = [];
  for (const s of settled) {
    if (s.status === "fulfilled") { images.push(s.value.img); flags.push(s.value.flags); }
    else errors.push(s.reason instanceof Error ? s.reason.message : String(s.reason));
  }
  if (images.length === 0) throw new Error(errors[0] ?? `no candidates. Fix: retry.`);
  return { images, errors, flags };
}

function rgbaOf(indices: Uint8Array, palette: RGBA[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(indices.length * 4);
  for (let i = 0; i < indices.length; i++) {
    const [r, g, b, a = 255] = palette[indices[i]!] ?? [0, 0, 0, 0];
    out.set([r, g, b, indices[i] === 0 ? 0 : a], i * 4);
  }
  return out;
}

/** Write a built character as sprite.pixart.json + layers/. */
export function writeBuilt(dir: string, built: BuiltCharacter): PixartDoc {
  const doc: PixartDoc = {
    version: 1, width: built.width, height: built.height,
    layers: [], palette: built.palette, rig: built.rig, anims: built.anims,
  };
  for (const l of built.layers) {
    const file = saveLayerPNG(dir, l.name, built.width, built.height, rgbaOf(l.indices, built.palette));
    doc.layers.push({ name: l.name, file });
  }
  writePixartJson(dir, doc);
  return doc;
}

/** Turn candidate i into the character: build, write, export. */
export function pickCandidate(dir: string, index: number): { built: BuiltCharacter; exported: string[] } {
  const meta = readMeta(dir);
  if (!meta) throw new Error(`no character.json in ${dir}. Fix: run \`pixart create\` first.`);
  const file = meta.candidates[index];
  if (!file) throw new Error(`no candidate ${index} (have ${meta.candidates.length}). Fix: pick 0..${meta.candidates.length - 1}.`);
  const img = decodePNGNode(new Uint8Array(readFileSync(join(dir, file))));
  const built = buildAsset(img.rgba, img.width, img.height, validateSpec(meta.spec));
  // Animations are edits of the PREVIOUS picked image: they no longer match,
  // so a re-pick clears them (and their layer files) along with the grid.
  let oldLayers: string[] = [];
  try { oldLayers = readPixartJson(dir).layers.map((l) => l.file); } catch { /* first pick */ }
  const doc = writeBuilt(dir, built);
  const keep = new Set(doc.layers.map((l) => l.file));
  for (const f of oldLayers) if (!keep.has(f)) rmSync(join(dir, f), { force: true });
  delete meta.grid;
  delete meta.canvas;
  delete meta.baseLayer;
  delete meta.animations;
  delete meta.sequence;
  meta.picked = index;
  meta.warnings = built.warnings;
  writeJSON(join(dir, "character.json"), meta);
  return { built, exported: exportCharacter(dir) };
}

function indicesOf(rgba: Uint8ClampedArray, palette: RGBA[]): Uint8Array {
  const key = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;
  const lut = new Map<number, number>();
  palette.forEach((c, i) => {
    if (i !== 0 && (c[3] ?? 255) >= 128 && !lut.has(key(c[0], c[1], c[2]))) lut.set(key(c[0], c[1], c[2]), i);
  });
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    if (rgba[i * 4 + 3]! < 128) continue;
    const k = key(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
    let v = lut.get(k);
    if (v === undefined) {
      // Edited off-palette: nearest opaque entry.
      let best = Infinity;
      palette.forEach((c, p) => {
        if (p === 0) return;
        const d = (c[0] - rgba[i * 4]!) ** 2 + (c[1] - rgba[i * 4 + 1]!) ** 2 + (c[2] - rgba[i * 4 + 2]!) ** 2;
        if (d < best) {
          best = d;
          v = p;
        }
      });
      lut.set(k, v ?? 0);
    }
    out[i] = v ?? 0;
  }
  return out;
}

export interface AnimationOptions {
  /** Template id (attack, taunt, hurt, defeat, jump, cast, explode, break, collect, activate) … */
  template?: string;
  /** … or custom instructions, one per generated frame. */
  frames?: string[];
  /** Animation name (defaults to the template id, else "custom"). */
  name?: string;
  fps?: number;
  loop?: boolean;
  end?: AnimationEnd;
}
/** @deprecated use AnimationOptions */
export type SequenceOptions = AnimationOptions;

export function animationName(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 24);
}

/** In-memory canvas: every layer as RGBA at the doc size, positioned on the grid. */
interface Canvas {
  x0: number;
  y0: number;
  w: number;
  h: number;
  order: string[];
  layers: Map<string, Uint8ClampedArray>;
}

function loadCanvas(dir: string, doc: PixartDoc, origin: { x0: number; y0: number }): Canvas {
  const layers = new Map<string, Uint8ClampedArray>();
  for (const l of doc.layers) layers.set(l.name, loadLayerPNG(dir, l.file).rgba);
  return { x0: origin.x0, y0: origin.y0, w: doc.width, h: doc.height, order: doc.layers.map((l) => l.name), layers };
}

/** Grow the canvas to include `rect`, padding every layer (edits survive).
 * Returns the shift applied to existing content (for the rig origin). */
function growCanvas(cv: Canvas, rect: Rect): { dx: number; dy: number } {
  const nx0 = Math.min(cv.x0, rect.x0), ny0 = Math.min(cv.y0, rect.y0);
  const nx1 = Math.max(cv.x0 + cv.w, rect.x0 + rect.w), ny1 = Math.max(cv.y0 + cv.h, rect.y0 + rect.h);
  const nw = nx1 - nx0, nh = ny1 - ny0;
  const dx = cv.x0 - nx0, dy = cv.y0 - ny0;
  if (nw === cv.w && nh === cv.h) return { dx: 0, dy: 0 };
  for (const [name, rgba] of cv.layers) {
    const out = new Uint8ClampedArray(nw * nh * 4);
    for (let y = 0; y < cv.h; y++) out.set(rgba.subarray(y * cv.w * 4, (y + 1) * cv.w * 4), ((y + dy) * nw + dx) * 4);
    cv.layers.set(name, out);
  }
  Object.assign(cv, { x0: nx0, y0: ny0, w: nw, h: nh });
  return { dx, dy };
}

function placeOnCanvas(cv: Canvas, rect: Rect, indices: Uint8Array, palette: RGBA[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cv.w * cv.h * 4);
  const ox = rect.x0 - cv.x0, oy = rect.y0 - cv.y0;
  for (let y = 0; y < rect.h; y++) {
    for (let x = 0; x < rect.w; x++) {
      const v = indices[y * rect.w + x]!;
      if (!v) continue;
      const c = palette[v]!;
      out.set([c[0], c[1], c[2], 255], ((y + oy) * cv.w + x + ox) * 4);
    }
  }
  return out;
}

function saveCanvas(dir: string, doc: PixartDoc, cv: Canvas): void {
  const keep = new Set(cv.order);
  for (const l of doc.layers) if (!keep.has(l.name)) rmSync(join(dir, l.file), { force: true });
  doc.width = cv.w;
  doc.height = cv.h;
  doc.layers = cv.order.map((name) => ({ name, file: saveLayerPNG(dir, name, cv.w, cv.h, cv.layers.get(name)!) }));
}

function shiftRig(doc: PixartDoc, d: { dx: number; dy: number }): void {
  if (doc.rig && (d.dx || d.dy)) doc.rig.origin = { x: doc.rig.origin.x + d.dx, y: doc.rig.origin.y + d.dy };
}

/** Render frames for one animation onto the canvas and register it. */
function addFrames(
  cv: Canvas, doc: PixartDoc, meta: CharacterMeta, spec: CharacterSpec, name: string,
  renders: GeneratedImage[], anim: AnimationMeta,
): string[] {
  const g = renderOnGrid(renders, meta.grid!, spec, doc.palette as RGBA[]);
  doc.palette = g.palette;
  shiftRig(doc, growCanvas(cv, g.rect));
  // Replace this animation's old frames (never the shared base).
  const old = new RegExp(`^${name}_\\d+$`);
  cv.order = cv.order.filter((l) => !old.test(l) || l === meta.baseLayer);
  for (const l of [...cv.layers.keys()]) if (old.test(l) && l !== meta.baseLayer) cv.layers.delete(l);
  const names = g.frames.map((_, i) => `${name}_${i + 1}`);
  g.frames.forEach((indices, i) => {
    cv.layers.set(names[i]!, placeOnCanvas(cv, g.rect, indices, g.palette));
    cv.order.push(names[i]!);
  });
  doc.flipbooks = { ...(doc.flipbooks ?? {}), [name]: { fps: anim.fps, loop: anim.loop, end: anim.end, frames: [meta.baseLayer!, ...names] } };
  meta.animations = { ...(meta.animations ?? {}), [name]: anim };
  return [meta.baseLayer!, ...names];
}

/**
 * First animation on an asset: set up the grid, the canvas origin and the
 * base frame. Simple assets keep their `body` pixels when they match the
 * grid (pixel edits survive); characters get a `base` layer = rest pose.
 * Session-3 single-sequence assets are migrated from their saved raw
 * renders (no API calls).
 */
function ensureBase(dir: string, meta: CharacterMeta, doc: PixartDoc, spec: CharacterSpec, original: GeneratedImage): Canvas {
  if (meta.grid && meta.canvas && meta.baseLayer) return loadCanvas(dir, doc, meta.canvas);
  meta.grid = gridFromBase(original, spec);
  if (isRigged(spec.kind)) {
    const cv = loadCanvas(dir, doc, { x0: 0, y0: 0 });
    const flip = new Set(Object.values(doc.flipbooks ?? {}).flatMap((f) => f.frames));
    const palette = doc.palette as RGBA[];
    const rigLayers = doc.layers.filter((l) => !flip.has(l.name)).map((l) => ({ name: l.name, indices: indicesOf(cv.layers.get(l.name)!, palette) }));
    const rest = bakeAnimation({ width: doc.width, height: doc.height, palette, layers: rigLayers, rig: doc.rig }, { fps: 1, loop: true, frames: [{}] })[0]!;
    cv.layers.set("base", rest);
    if (!cv.order.includes("base")) cv.order.push("base");
    meta.baseLayer = "base";
    meta.canvas = { x0: 0, y0: 0 };
    return cv;
  }
  const g = renderOnGrid([original], meta.grid, spec, doc.palette as RGBA[]);
  const legacy = meta.sequence;
  const body = doc.layers.length === 1 && !doc.flipbooks && doc.width === g.rect.w && doc.height === g.rect.h ? doc.layers[0]!.name : null;
  const cv: Canvas = { x0: g.rect.x0, y0: g.rect.y0, w: g.rect.w, h: g.rect.h, order: [], layers: new Map() };
  if (body) {
    cv.layers.set(body, loadLayerPNG(dir, doc.layers[0]!.file).rgba);
    cv.order.push(body);
    meta.baseLayer = body;
  } else {
    doc.palette = g.palette;
    cv.layers.set("base", placeOnCanvas(cv, g.rect, g.frames[0]!, g.palette));
    cv.order.push("base");
    meta.baseLayer = "base";
    doc.flipbooks = {};
  }
  meta.canvas = { x0: cv.x0, y0: cv.y0 };
  if (legacy) {
    // Session-3 sequence: rebuild from its raw renders on the new grid.
    const renders = legacy.renders.slice(1).map((f) => decodePNGNode(new Uint8Array(readFileSync(join(dir, f)))));
    addFrames(cv, doc, meta, spec, legacy.name, renders, {
      template: legacy.template, instructions: legacy.instructions, fps: legacy.fps, loop: false,
      end: SEQUENCE_TEMPLATES.find((t) => t.id === legacy.template)?.end ?? "hold", renders: legacy.renders.slice(1),
    });
    delete meta.sequence;
  }
  return cv;
}

/**
 * Add (or regenerate) ONE named animation — attack, taunt, defeat… — without
 * touching the others. Frames are image EDITS of the picked render (parallel)
 * rendered on the asset's shared grid; the canvas grows (padding existing
 * frames) if this action needs more room.
 */
export async function makeAnimation(dir: string, provider: ImageProvider, opts: AnimationOptions): Promise<{ name: string; frames: string[]; width: number; height: number; exported: string[] }> {
  const meta = readMeta(dir);
  if (!meta) throw new Error(`no character.json in ${dir}. Fix: create the asset with \`pixart create\` first.`);
  if (meta.picked === null) throw new Error(`no candidate picked yet. Fix: \`pixart pick ${dir} <i>\` first — frames are edits of the picked image.`);
  const spec = validateSpec(meta.spec);
  if (spec.kind === "scene") throw new Error(`cut scenes are stills in v1. Fix: create another scene for the next story beat.`);
  const tpl = opts.template ? SEQUENCE_TEMPLATES.find((t) => t.id === opts.template) : undefined;
  if (opts.template && !tpl) throw new Error(`unknown template: ${opts.template}. Fix: use ${SEQUENCE_TEMPLATES.map((t) => t.id).join(", ")} or pass custom frames.`);
  const instructions = (opts.frames?.length ? opts.frames : tpl ? templateFrames(tpl, spec.kind) : []).map((f) => f.trim()).filter(Boolean);
  if (instructions.length === 0) throw new Error(`no frames to make. Fix: pass a template or frame descriptions.`);
  if (instructions.length > 7) throw new Error(`too many frames (${instructions.length}). Fix: keep animations to 7 generated frames or fewer.`);
  const name = animationName(opts.name ?? tpl?.id ?? "custom");
  if (!name) throw new Error(`bad animation name. Fix: use letters, digits, - or _.`);
  let doc = readPixartJson(dir);
  if (doc.anims[name]) throw new Error(`"${name}" is already a rig clip. Fix: pick another name (e.g. ${name}2).`);
  if (name === meta.baseLayer || name === "base" || name === "body") throw new Error(`"${name}" is reserved. Fix: pick another name.`);

  const reference = new Uint8Array(readFileSync(join(dir, meta.candidates[meta.picked]!)));
  const original = decodePNGNode(reference);
  const bg = estimateBackdrop(original.rgba, original.width, original.height);
  const backdropHex = "#" + bg.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

  // Paid step first, before touching disk, so a failure leaves nothing half-written.
  const settled = await Promise.allSettled(
    instructions.map((ins, i) => provider.generate({ prompt: sequenceFramePrompt(spec, ins, backdropHex), width: 1024, height: 1024, reference, seed: i })),
  );
  const errors = settled.flatMap((r, i) => (r.status === "rejected" ? [`frame ${i + 1}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`] : []));
  if (errors.length) throw new Error(`${errors[0]} Fix: retry — every frame is needed for a consistent animation.`);
  const renders = settled.map((r) => (r as PromiseFulfilledResult<GeneratedImage>).value);
  mkdirSync(join(dir, "candidates"), { recursive: true });
  const rawFiles = renders.map((img, i) => {
    const f = `candidates/${name}_${i + 1}.png`;
    writeFileSync(join(dir, f), encodePNGNode(img.width, img.height, img.rgba));
    return f;
  });

  doc = readPixartJson(dir);
  const cv = ensureBase(dir, meta, doc, spec, original);
  const frames = addFrames(cv, doc, meta, spec, name, renders, {
    template: tpl?.id ?? null, instructions,
    fps: opts.fps ?? tpl?.fps ?? 8, loop: opts.loop ?? tpl?.loop ?? false, end: opts.end ?? tpl?.end ?? "return",
    renders: rawFiles,
  });
  meta.canvas = { x0: cv.x0, y0: cv.y0 };
  saveCanvas(dir, doc, cv);
  writePixartJson(dir, doc);
  writeJSON(join(dir, "character.json"), meta);
  return { name, frames, width: doc.width, height: doc.height, exported: exportCharacter(dir) };
}

/** @deprecated alias of makeAnimation (now additive, no longer replaces others). */
export const makeSequence = makeAnimation;

/** Delete one animation (its frames; the base and other animations stay). */
export function removeAnimation(dir: string, name: string): { removed: string; remaining: string[]; exported: string[] } {
  const meta = readMeta(dir);
  const doc = readPixartJson(dir);
  const fb = doc.flipbooks?.[name];
  if (!meta || !fb) throw new Error(`no animation "${name}". Fix: \`pixart animate ${dir} --list\` to see names.`);
  const shared = new Set(Object.entries(doc.flipbooks ?? {}).filter(([n]) => n !== name).flatMap(([, f]) => f.frames));
  if (meta.baseLayer) shared.add(meta.baseLayer);
  const drop = new Set(fb.frames.filter((f) => !shared.has(f)));
  for (const l of doc.layers) if (drop.has(l.name)) rmSync(join(dir, l.file), { force: true });
  doc.layers = doc.layers.filter((l) => !drop.has(l.name));
  delete doc.flipbooks![name];
  if (meta.animations) delete meta.animations[name];
  writePixartJson(dir, doc);
  writeJSON(join(dir, "character.json"), meta);
  return { removed: name, remaining: Object.keys(doc.flipbooks ?? {}), exported: exportCharacter(dir) };
}

/** Change runtime effects (no regeneration, no re-pick): updates
 * character.json and re-exports phaser.json / phaser.js. */
export function setEffects(dir: string, effects: EffectId[] | string, color?: string): { effects: EffectId[]; color: string; exported: string[] } {
  const meta = readMeta(dir);
  if (!meta) throw new Error(`no character.json in ${dir}. Fix: effects need a spec — create the asset with \`pixart create\`.`);
  meta.spec.effects = normalizeEffects(effects);
  meta.spec.effectColor = parseHexColor(color ?? meta.spec.effectColor);
  writeJSON(join(dir, "character.json"), meta);
  return { effects: meta.spec.effects, color: meta.spec.effectColor, exported: exportCharacter(dir) };
}

/** Re-bake every anim from what is on disk → out/. Re-run after edits. */
export function exportCharacter(dir: string): string[] {
  const doc = readPixartJson(dir);
  const palette = doc.palette as RGBA[];
  const layers = doc.layers.map((l) => ({ name: l.name, indices: indicesOf(loadLayerPNG(dir, l.file).rgba, palette) }));
  // Flipbook frames are shown one at a time; rig clips composite the rest.
  const flipFrames = new Set(Object.values(doc.flipbooks ?? {}).flatMap((f) => f.frames));
  const rigLayers = layers.filter((l) => !flipFrames.has(l.name));
  const c = { width: doc.width, height: doc.height, palette, layers: rigLayers.length ? rigLayers : layers.slice(0, 1), rig: doc.rig };
  const out = join(dir, "out");
  mkdirSync(out, { recursive: true });
  const written: string[] = [];
  const names = Object.keys(doc.anims);
  const animations: PhaserAnimation[] = [];
  let still: Uint8ClampedArray | null = null;
  for (const name of names) {
    const clip = doc.anims[name]!;
    const frames = bakeAnimation(c, clip);
    if (name === names[0] || name === "idle") still = frames[0]!;
    const delayCs = Math.max(2, Math.round(100 / clip.fps));
    writeFileSync(join(out, `${name}.gif`), encodeGIF(frames.map((rgba) => ({ rgba, delayCs })), {
      width: doc.width, height: doc.height, palette, loop: 0,
    }));
    const { rgba, w, h, meta } = packGrid(frames.map((rgba, i) => ({ name: `${name}_${i}`, rgba, w: doc.width, h: doc.height })), Math.min(frames.length, 8));
    writeFileSync(join(out, `${name}-sheet.png`), encodePNGNode(w, h, rgba));
    writeJSON(join(out, `${name}-sheet.json`), { ...meta, image: `${name}-sheet.png`, fps: clip.fps, loop: clip.loop });
    written.push(`out/${name}.gif`, `out/${name}-sheet.png`, `out/${name}-sheet.json`);
    animations.push({
      key: name, sheet: `${name}-sheet.png`, frameWidth: doc.width, frameHeight: doc.height,
      frames: frames.length, frameRate: clip.fps, repeat: clip.loop ? -1 : 0,
    });
  }
  // Flipbooks: frames are layers shown one at a time (no compositing).
  const layerRGBA = (name: string): Uint8ClampedArray => rgbaOf(layers.find((l) => l.name === name)!.indices, palette);
  for (const [name, fb] of Object.entries(doc.flipbooks ?? {})) {
    const frames = fb.frames.map(layerRGBA);
    if (!still) still = frames[0]!;
    const delayCs = Math.max(2, Math.round(100 / fb.fps));
    // Preview GIF always loops (so it animates in galleries); a one-shot
    // flipbook holds its last frame longer to read as "the end".
    writeFileSync(join(out, `${name}.gif`), encodeGIF(frames.map((rgba, i) => ({ rgba, delayCs: !fb.loop && i === frames.length - 1 ? delayCs * 6 : delayCs })), {
      width: doc.width, height: doc.height, palette, loop: 0,
    }));
    const { rgba, w, h, meta } = packGrid(frames.map((rgba, i) => ({ name: `${name}_${i}`, rgba, w: doc.width, h: doc.height })), frames.length);
    writeFileSync(join(out, `${name}-sheet.png`), encodePNGNode(w, h, rgba));
    writeJSON(join(out, `${name}-sheet.json`), { ...meta, image: `${name}-sheet.png`, fps: fb.fps, loop: fb.loop });
    written.push(`out/${name}.gif`, `out/${name}-sheet.png`, `out/${name}-sheet.json`);
    animations.push({
      key: name, sheet: `${name}-sheet.png`, frameWidth: doc.width, frameHeight: doc.height,
      frames: frames.length, frameRate: fb.fps, repeat: fb.loop ? -1 : 0, autoplay: false, end: fb.end ?? "hold",
    });
  }
  // Drop exports of animations that no longer exist.
  const live = new Set(animations.map((a) => a.key));
  for (const f of readdirSync(out)) {
    const m = /^(.+?)(\.gif|-sheet\.png|-sheet\.json)$/.exec(f);
    if (m && !live.has(m[1]!)) rmSync(join(out, f), { force: true });
  }
  if (!still) still = bakeAnimation(c, { fps: 1, loop: true, frames: [{}] })[0]!;
  writeFileSync(join(out, "preview.png"), encodePNGNode(doc.width, doc.height, still));
  writeFileSync(join(out, "sprite.png"), encodePNGNode(doc.width, doc.height, still));

  // Phaser 4 manifest + paste-ready code (effects come from the spec).
  const spec = readMeta(dir)?.spec;
  const box = opaqueBounds(still, doc.width, doc.height, 1) ?? { x: 0, y: 0, w: doc.width, h: doc.height };
  const manifest = makeManifest({
    key: dir.split(/[\\/]/).filter(Boolean).pop() ?? "asset",
    kind: spec?.kind ?? "sprite",
    width: doc.width, height: doc.height,
    body: { width: box.w, height: box.h, offsetX: box.x, offsetY: box.y },
    animations,
    effects: spec?.effects,
    color: spec?.effectColor,
  });
  writeJSON(join(out, "phaser.json"), manifest);
  writeFileSync(join(out, "phaser.js"), phaserSnippet(manifest));
  writeFileSync(join(out, "phaser.d.ts"), phaserTypes(manifest));
  written.unshift("out/preview.png", "out/sprite.png", "out/phaser.json", "out/phaser.js", "out/phaser.d.ts");
  return written;
}

/** Gallery listing: every subdir with character.json or sprite.pixart.json. */
export function listCharacters(ws: string): CharacterSummary[] {
  const root = resolve(ws);
  if (!existsSync(root)) return [];
  const out: CharacterSummary[] = [];
  for (const slug of readdirSync(root)) {
    const dir = join(root, slug);
    if (slug.startsWith(".") || !statSync(dir).isDirectory()) continue;
    const hasDoc = existsSync(join(dir, "sprite.pixart.json"));
    const meta = readMeta(dir);
    if (!meta && !hasDoc) continue;
    let doc: PixartDoc | null = null;
    try {
      doc = hasDoc ? readPixartJson(dir) : null;
    } catch {
      doc = null;
    }
    const preview = existsSync(join(dir, "out", "preview.png")) ? "out/preview.png" : null;
    const mtimes = [join(dir, "character.json"), join(dir, "sprite.pixart.json")].filter(existsSync).map((p) => statSync(p).mtimeMs);
    out.push({
      slug, dir,
      name: meta?.name ?? slug,
      description: meta ? describeSpec(meta.spec) : `${doc?.width}x${doc?.height} sprite`,
      kind: meta?.spec.kind ?? null,
      width: doc?.width ?? null, height: doc?.height ?? null,
      anims: doc ? [...Object.keys(doc.anims), ...Object.keys(doc.flipbooks ?? {})] : [],
      candidates: meta?.candidates.length ?? 0,
      picked: meta?.picked ?? null,
      effects: meta?.spec.effects ?? [],
      effectColor: meta?.spec.effectColor ?? null,
      preview,
      updatedAt: Math.max(0, ...mtimes),
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}
