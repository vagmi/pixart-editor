// Typed fetch client for the studio dev-server API. PixartDoc is mirrored
// here (not imported from @pixart/io/project) because that module pulls in
// node:fs, which must never enter the browser bundle. Rig *types* come from
// @pixart/rig, which is pure and browser-safe.
import { decodePNGbrowser } from "@pixart/io/browser";
import type { BoneDef, Clip, SkinBinding, Vec } from "@pixart/rig";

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
  flipbooks?: Record<string, { fps: number; loop: boolean; frames: string[]; end?: "hold" | "return" }>;
}

async function parse(res: Response): Promise<{ ok: boolean; error?: string } & Record<string, unknown>> {
  const body = (await res.json()) as { ok: boolean; error?: string };
  if (!body.ok) throw new Error(body.error ?? `request failed. Fix: retry.`);
  return body;
}

export async function loadProject(dir: string): Promise<{ doc: PixartDoc; docFile: string }> {
  const res = await fetch(`/api/project?dir=${encodeURIComponent(dir)}`);
  const body = (await parse(res)) as unknown as { doc: PixartDoc; docFile: string };
  return { doc: body.doc, docFile: body.docFile };
}

export async function loadLayer(dir: string, file: string): Promise<{ width: number; height: number; rgba: Uint8ClampedArray }> {
  const res = await fetch(`/api/layer?dir=${encodeURIComponent(dir)}&file=${encodeURIComponent(file)}`);
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `cannot load ${file}. Fix: re-export the layer.`);
  }
  return decodePNGbrowser(new Uint8Array(await res.arrayBuffer()));
}

function rgbaToB64(rgba: Uint8ClampedArray): string {
  let s = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < rgba.length; i += CHUNK) {
    s += String.fromCharCode(...rgba.subarray(i, i + CHUNK));
  }
  return btoa(s);
}

export async function saveLayer(dir: string, name: string, width: number, height: number, rgba: Uint8ClampedArray): Promise<string> {
  const res = await fetch("/api/save-layer", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ dir, name, width, height, rgbaB64: rgbaToB64(rgba) }),
  });
  const body = (await parse(res)) as unknown as { file: string };
  return body.file;
}

export async function saveDoc(dir: string, doc: PixartDoc): Promise<void> {
  const res = await fetch("/api/save-doc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ dir, doc }),
  });
  await parse(res);
}

export async function generateImage(prompt: string, model = "nano-banana"): Promise<{ pngB64: string; width: number; height: number }> {
  const res = await fetch("/api/generate", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt, model }),
  });
  const body = (await parse(res)) as unknown as { pngB64: string; width: number; height: number };
  if (typeof body.pngB64 !== "string") throw new Error(`bad generate response. Fix: retry.`);
  return body;
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// --- Workspace API (gallery / create / candidates / character) -----------
import type { CharacterSpec } from "@pixart/ai";

export interface CharacterSummary {
  slug: string;
  dir: string;
  name: string;
  description: string;
  kind: "humanoid" | "quadruped" | "monster" | "item" | "obstacle" | "scene" | null;
  width: number | null;
  height: number | null;
  anims: string[];
  candidates: number;
  picked: number | null;
  effects: string[];
  effectColor: string | null;
  preview: string | null;
  updatedAt: number;
}

export interface CharacterMeta {
  name: string;
  spec: CharacterSpec;
  prompt: string;
  model?: string;
  candidates: string[];
  picked: number | null;
  warnings?: string[];
  sequence?: { name: string; template: string | null; instructions: string[]; fps: number; renders: string[] };
  animations?: Record<string, { template: string | null; instructions: string[]; fps: number; loop: boolean; end: "hold" | "return"; renders: string[] }>;
  flags?: Record<string, string[]>;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (await parse(res)) as unknown as T;
}

export async function getWorkspace(ws: string): Promise<{ ws: string; characters: CharacterSummary[] }> {
  return (await parse(await fetch(`/api/workspace?ws=${encodeURIComponent(ws)}`))) as unknown as { ws: string; characters: CharacterSummary[] };
}

export async function getCharacter(dir: string): Promise<{ dir: string; meta: CharacterMeta | null; doc: PixartDoc | null; outFiles: string[] }> {
  return (await parse(await fetch(`/api/character?dir=${encodeURIComponent(dir)}`))) as unknown as { dir: string; meta: CharacterMeta | null; doc: PixartDoc | null; outFiles: string[] };
}

/** URL for an image inside a character dir; `v` busts the browser cache. */
export function fileUrl(dir: string, file: string, v: number | string = ""): string {
  return `/api/file?dir=${encodeURIComponent(dir)}&file=${encodeURIComponent(file)}${v === "" ? "" : `&v=${v}`}`;
}

export const enhanceSpecApi = (spec: Partial<CharacterSpec>): Promise<{ spec: CharacterSpec }> => post("/api/enhance", { spec });
export const createCharacterApi = (ws: string, spec: CharacterSpec, name?: string, model?: string): Promise<{ slug: string; dir: string; prompt: string }> =>
  post("/api/create", { ws, spec, name, model });
export const addCandidateApi = (dir: string): Promise<{ file: string }> => post("/api/candidate", { dir });
export const pickApi = (dir: string, index: number): Promise<{ layers: string[]; anims: string[]; warnings: string[]; exported: string[] }> =>
  post("/api/pick", { dir, index });
export interface AnimationRequest { template?: string; frames?: string[]; name?: string; fps?: number; loop?: boolean; end?: "hold" | "return" }
export const animationApi = (dir: string, opts: AnimationRequest): Promise<{ name: string; frames: string[]; width: number; height: number; exported: string[] }> =>
  post("/api/animation", { dir, ...opts });
export const removeAnimationApi = (dir: string, name: string): Promise<{ removed: string; remaining: string[] }> =>
  post("/api/animation/remove", { dir, name });
export const effectsApi = (dir: string, effects: string[], color?: string): Promise<{ effects: string[]; color: string; exported: string[] }> =>
  post("/api/effects", { dir, effects, color });
export async function fileText(dir: string, file: string): Promise<string> {
  const res = await fetch(fileUrl(dir, file, Date.now()));
  if (!res.ok) throw new Error(`cannot read ${file}. Fix: re-export.`);
  return res.text();
}
export const exportApi = (dir: string): Promise<{ exported: string[] }> => post("/api/export", { dir });
