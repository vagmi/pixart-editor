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
import { bakeAnimation, buildCharacter, type BuiltCharacter } from "./build.js";
import { buildPrompt, describeSpec, slugify, validateSpec, type CharacterSpec } from "./character.js";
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
  const built = buildCharacter(img.rgba, img.width, img.height, meta.spec);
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
  for (const name of names) {
    const clip = doc.anims[name]!;
    const frames = bakeAnimation(c, clip);
    if (name === names[0] || name === "idle") {
      writeFileSync(join(out, "preview.png"), encodePNGNode(doc.width, doc.height, frames[0]!));
    }
    const delayCs = Math.max(2, Math.round(100 / clip.fps));
    writeFileSync(join(out, `${name}.gif`), encodeGIF(frames.map((rgba) => ({ rgba, delayCs })), {
      width: doc.width, height: doc.height, palette, loop: 0,
    }));
    const { rgba, w, h, meta } = packGrid(frames.map((rgba, i) => ({ name: `${name}_${i}`, rgba, w: doc.width, h: doc.height })), Math.min(frames.length, 8));
    writeFileSync(join(out, `${name}-sheet.png`), encodePNGNode(w, h, rgba));
    writeJSON(join(out, `${name}-sheet.json`), { ...meta, image: `${name}-sheet.png`, fps: clip.fps, loop: clip.loop });
    written.push(`out/${name}.gif`, `out/${name}-sheet.png`, `out/${name}-sheet.json`);
  }
  if (names.length === 0) {
    const frames = bakeAnimation(c, { fps: 1, loop: true, frames: [{}] });
    writeFileSync(join(out, "preview.png"), encodePNGNode(doc.width, doc.height, frames[0]!));
  }
  written.unshift("out/preview.png");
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
      anims: doc ? Object.keys(doc.anims) : [],
      candidates: meta?.candidates.length ?? 0,
      picked: meta?.picked ?? null,
      preview,
      updatedAt: Math.max(0, ...mtimes),
    });
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}
