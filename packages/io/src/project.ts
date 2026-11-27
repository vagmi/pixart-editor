// Project tree read/write (Node fs). The .pixart.json schema is the
// agent/human contract — keep it small, validated, with Fix: errors.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BoneDef, Clip, SkinBinding, Vec } from "@pixart/rig";
import { decodePNGNode, encodePNGNode } from "./node.js";

export type RGBAColor = [number, number, number, number?];

export interface PixartLayerRef {
  name: string;
  file: string;
}

export interface PixartRig {
  bones: BoneDef[];
  bindings: SkinBinding[];
  origin: Vec;
}

export interface PixartDoc {
  version: 1;
  width: number;
  height: number;
  layers: PixartLayerRef[];
  palette: RGBAColor[];
  rig: PixartRig | null;
  anims: Record<string, Clip>;
  /** Frame-by-frame sequences (e.g. explode: intact → hot → fireball →
   * debris). Each frame is a layer in `layers`; only one shows at a time. */
  flipbooks?: Record<string, Flipbook>;
}

export interface Flipbook {
  fps: number;
  loop: boolean;
  /** Layer names, in play order. */
  frames: string[];
  /** One-shot ending: hold the last frame, or return to rest. */
  end?: "hold" | "return";
}

export function blankDoc(width: number, height: number): PixartDoc {
  return { version: 1, width, height, layers: [], palette: [[0, 0, 0, 0]], rig: null, anims: {} };
}

export function writePixartJson(spriteDir: string, doc: PixartDoc): void {
  mkdirSync(spriteDir, { recursive: true });
  writeFileSync(join(spriteDir, "sprite.pixart.json"), JSON.stringify(doc, null, 2) + "\n");
}

export function readPixartJson(spriteDir: string): PixartDoc {
  const path = join(spriteDir, "sprite.pixart.json");
  let doc: PixartDoc;
  try {
    doc = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw new Error(`cannot read ${path}. Fix: run \`node bin/pixart.js init <dir>\` to scaffold a project.`);
  }
  if (doc.version !== 1) throw new Error(`unsupported version ${doc.version}. Fix: upgrade pixart-editor.`);
  if (!Number.isInteger(doc.width) || !Number.isInteger(doc.height))
    throw new Error(`${path} has bad dimensions. Fix: set integer width/height.`);
  doc.rig ??= null;
  doc.anims ??= {};
  validateRig(doc, path);
  validateAnims(doc, path);
  validateFlipbooks(doc, path);
  return doc;
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Structural rig check: dangling parents/bindings fail fast with Fix:. */
function validateRig(doc: PixartDoc, path: string): void {
  const rig = doc.rig;
  if (rig === null || rig === undefined) return;
  if (!Array.isArray(rig.bones)) throw new Error(`${path} rig.bones must be an array. Fix: define bones or set rig to null.`);
  const ids = new Set<string>();
  for (const b of rig.bones) {
    if (typeof b.id !== "string" || ids.has(b.id)) {
      throw new Error(`${path} has a duplicate or missing bone id. Fix: give every bone a unique string id.`);
    }
    ids.add(b.id);
    if (b.parent !== null && !rig.bones.some((o) => o.id === b.parent)) {
      throw new Error(`${path} bone ${b.id} has unknown parent ${b.parent}. Fix: add the parent bone first.`);
    }
    for (const f of ["restAngle", "length", "minAngle", "maxAngle"] as const) {
      if (!isFiniteNumber(b[f])) throw new Error(`${path} bone ${b.id} has bad ${f}. Fix: use a finite number.`);
    }
    if (b.offset !== undefined && (!isFiniteNumber(b.offset.x) || !isFiniteNumber(b.offset.y))) {
      throw new Error(`${path} bone ${b.id} has a bad offset. Fix: use { x, y } finite numbers.`);
    }
  }
  const layerNames = new Set(doc.layers.map((l) => l.name));
  for (const bd of rig.bindings ?? []) {
    if (!ids.has(bd.bone)) throw new Error(`${path} binds ${bd.layer} to unknown bone ${bd.bone}. Fix: bind to a bone id in the rig.`);
    if (!layerNames.has(bd.layer)) throw new Error(`${path} binds unknown layer ${bd.layer}. Fix: bind a layer listed in layers.`);
  }
  if (!rig.origin || !isFiniteNumber(rig.origin.x) || !isFiniteNumber(rig.origin.y)) {
    throw new Error(`${path} rig.origin must be { x, y }. Fix: set the rig origin in pixels.`);
  }
}

/** Clips must be dense frame lists over known bones (typos fail fast). */
function validateAnims(doc: PixartDoc, path: string): void {
  const ids = doc.rig ? new Set(doc.rig.bones.map((b) => b.id)) : new Set<string>();
  for (const [name, clip] of Object.entries(doc.anims ?? {})) {
    if (!clip || typeof clip.fps !== "number" || !Array.isArray(clip.frames)) {
      throw new Error(`${path} clip ${name} needs { fps, frames }. Fix: build it with makeClip.`);
    }
    for (const frame of clip.frames) {
      for (const id of Object.keys(frame)) {
        if (!ids.has(id)) throw new Error(`${path} clip ${name} poses unknown bone ${id}. Fix: pose a bone id in the rig.`);
      }
    }
  }
}

/** Flipbook frames must name existing layers. */
function validateFlipbooks(doc: PixartDoc, path: string): void {
  const names = new Set(doc.layers.map((l) => l.name));
  for (const [name, fb] of Object.entries(doc.flipbooks ?? {})) {
    if (!fb || typeof fb.fps !== "number" || !Array.isArray(fb.frames) || fb.frames.length === 0) {
      throw new Error(`${path} flipbook ${name} needs { fps, loop, frames: [layer…] }. Fix: regenerate it with \`pixart sequence\`.`);
    }
    for (const f of fb.frames) {
      if (!names.has(f)) throw new Error(`${path} flipbook ${name} uses unknown layer ${f}. Fix: list layer names from layers.`);
    }
  }
}

export function saveLayerPNG(spriteDir: string, name: string, width: number, height: number, rgba: Uint8ClampedArray): string {
  mkdirSync(join(spriteDir, "layers"), { recursive: true });
  const file = `layers/${name}.png`;
  writeFileSync(join(spriteDir, file), encodePNGNode(width, height, rgba));
  return file;
}

export function loadLayerPNG(spriteDir: string, file: string): { width: number; height: number; rgba: Uint8ClampedArray } {
  try {
    return decodePNGNode(new Uint8Array(readFileSync(join(spriteDir, file))));
  } catch {
    throw new Error(`cannot decode ${file}. Fix: re-export the layer; do not hand-edit layer PNGs.`);
  }
}
