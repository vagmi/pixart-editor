// Workspace = a folder of characters, one subdir each. Shared by the
// `pixart create/pick/export` CLI and the studio server so agents and
// artists produce identical trees:
//
//   <ws>/<slug>/character.json        spec + compiled prompt + candidates
//   <ws>/<slug>/candidates/c0.png …   raw model renders (pick one)
//   <ws>/<slug>/sprite.pixart.json    layers + palette + rig + anims
//   <ws>/<slug>/layers/*.png
//   <ws>/<slug>/out/                  preview.png, <anim>.gif, <anim>-sheet/
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { RGBA } from "@pixart/core";
import { decodePNGNode, encodePNGNode } from "@pixart/io/node";
import { loadLayerPNG, readPixartJson, saveLayerPNG, writePixartJson, type PixartDoc } from "@pixart/io/project";
import { encodeGIF, packGrid } from "@pixart/export";
import { bakeAnimation, buildAsset, opaqueBounds, type BuiltCharacter } from "./build.js";
import { buildPrompt, describeSpec, slugify, validateSpec, type CharacterSpec } from "./character.js";
import { makeManifest, normalizeEffects, parseHexColor, phaserSnippet, type EffectId, type PhaserAnimation } from "./effects.js";
import { SEQUENCE_TEMPLATES, buildSequence, sequenceFramePrompt } from "./sequence.js";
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
  /** Last generated frame sequence (flipbook) and its raw renders. */
  sequence?: { name: string; template: string | null; instructions: string[]; fps: number; renders: string[] };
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

/** Append raw renders as candidates/cN.png. Returns their relative paths. */
export function saveCandidates(dir: string, images: GeneratedImage[]): string[] {
  const meta = readMeta(dir);
  if (!meta) throw new Error(`no character.json in ${dir}. Fix: run \`pixart create\` first.`);
  mkdirSync(join(dir, "candidates"), { recursive: true });
  const files = images.map((img, i) => {
    const file = `candidates/c${meta.candidates.length + i}.png`;
    writeFileSync(join(dir, file), encodePNGNode(img.width, img.height, img.rgba));
    return file;
  });
  meta.candidates.push(...files);
  writeJSON(join(dir, "character.json"), meta);
  return files;
}

/** Generate n candidates in parallel; failures are reported, not fatal. */
export async function generateCandidates(
  provider: ImageProvider,
  spec: CharacterSpec,
  n: number,
): Promise<{ images: GeneratedImage[]; errors: string[] }> {
  const prompt = buildPrompt(spec);
  const settled = await Promise.allSettled(
    Array.from({ length: n }, (_, i) => provider.generate({ prompt, width: 1024, height: 1024, seed: i })),
  );
  const images: GeneratedImage[] = [];
  const errors: string[] = [];
  for (const s of settled) {
    if (s.status === "fulfilled") images.push(s.value);
    else errors.push(s.reason instanceof Error ? s.reason.message : String(s.reason));
  }
  if (images.length === 0) throw new Error(errors[0] ?? `no candidates. Fix: retry.`);
  return { images, errors };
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
  writeBuilt(dir, built);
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

export interface SequenceOptions {
  /** Template id (explode, break, defeat, collect) … */
  template?: string;
  /** … or custom instructions, one per generated frame. */
  frames?: string[];
  /** Flipbook name (defaults to the template id or "sequence"). */
  name?: string;
  fps?: number;
}

/**
 * Generate a frame sequence for a picked asset: one image EDIT of the picked
 * render per instruction (parallel), then build aligned frames and write
 * them as layers + a flipbook. Replaces any previous sequence (v1 keeps one
 * flipbook per asset so every frame shares the sheet size).
 */
export async function makeSequence(dir: string, provider: ImageProvider, opts: SequenceOptions): Promise<{ name: string; frames: string[]; width: number; height: number; exported: string[]; errors: string[] }> {
  const meta = readMeta(dir);
  if (!meta) throw new Error(`no character.json in ${dir}. Fix: create the asset with \`pixart create\` first.`);
  if (meta.picked === null) throw new Error(`no candidate picked yet. Fix: \`pixart pick ${dir} <i>\` first — frames are edits of the picked image.`);
  const tpl = opts.template ? SEQUENCE_TEMPLATES.find((t) => t.id === opts.template) : undefined;
  if (opts.template && !tpl) throw new Error(`unknown template: ${opts.template}. Fix: use ${SEQUENCE_TEMPLATES.map((t) => t.id).join(", ")} or pass custom frames.`);
  const instructions = (opts.frames?.length ? opts.frames : tpl?.frames ?? []).map((f) => f.trim()).filter(Boolean);
  if (instructions.length === 0) throw new Error(`no frames to make. Fix: pass a template (explode, break, defeat, collect) or frame descriptions.`);
  if (instructions.length > 7) throw new Error(`too many frames (${instructions.length}). Fix: keep sequences to 7 generated frames or fewer.`);
  const name = (opts.name ?? tpl?.id ?? "sequence").replace(/[^a-z0-9_-]/gi, "").toLowerCase() || "sequence";
  const fps = opts.fps ?? tpl?.fps ?? 8;
  const spec = validateSpec(meta.spec);
  const referencePath = join(dir, meta.candidates[meta.picked]!);
  const reference = new Uint8Array(readFileSync(referencePath));
  const original = decodePNGNode(reference);
  const bg = estimateBackdrop(original.rgba, original.width, original.height);
  const backdropHex = "#" + bg.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");

  const settled = await Promise.allSettled(
    instructions.map((ins, i) => provider.generate({ prompt: sequenceFramePrompt(spec, ins, backdropHex), width: 1024, height: 1024, reference, seed: i })),
  );
  const errors = settled.flatMap((r, i) => (r.status === "rejected" ? [`frame ${i + 1}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`] : []));
  if (errors.length) throw new Error(`${errors[0]} Fix: retry — every frame is needed for a consistent sheet.`);
  const renders = settled.map((r) => (r as PromiseFulfilledResult<GeneratedImage>).value);
  mkdirSync(join(dir, "candidates"), { recursive: true });
  const rawFiles = renders.map((img, i) => {
    const f = `candidates/${name}_${i + 1}.png`;
    writeFileSync(join(dir, f), encodePNGNode(img.width, img.height, img.rgba));
    return f;
  });

  const seq = buildSequence([original, ...renders], spec);
  const frameNames = seq.frames.map((_, i) => `${name}_${i}`);
  const doc: PixartDoc = {
    version: 1, width: seq.width, height: seq.height, layers: [], palette: seq.palette,
    rig: null, anims: {}, flipbooks: { [name]: { fps, loop: false, frames: frameNames } },
  };
  seq.frames.forEach((indices, i) => {
    const file = saveLayerPNG(dir, frameNames[i]!, seq.width, seq.height, rgbaOf(indices, seq.palette));
    doc.layers.push({ name: frameNames[i]!, file });
  });
  writePixartJson(dir, doc);
  meta.sequence = { name, template: tpl?.id ?? null, instructions, fps, renders: [meta.candidates[meta.picked]!, ...rawFiles] };
  writeJSON(join(dir, "character.json"), meta);
  return { name, frames: frameNames, width: seq.width, height: seq.height, exported: exportCharacter(dir), errors: [] };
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
  const c = { width: doc.width, height: doc.height, palette, layers, rig: doc.rig };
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
      frames: frames.length, frameRate: fb.fps, repeat: fb.loop ? -1 : 0, autoplay: false,
    });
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
  written.unshift("out/preview.png", "out/sprite.png", "out/phaser.json", "out/phaser.js");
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
