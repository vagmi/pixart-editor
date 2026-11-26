// Project tree read/write (Node fs). The .pixart.json schema is the
// agent/human contract — keep it small, validated, with Fix: errors.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decodePNGNode, encodePNGNode } from "./node.js";

export type RGBAColor = [number, number, number, number?];

export interface PixartLayerRef {
  name: string;
  file: string;
}

export interface PixartDoc {
  version: 1;
  width: number;
  height: number;
  layers: PixartLayerRef[];
  palette: RGBAColor[];
  rig: null;
  anims: Record<string, unknown>;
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
  return doc;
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
