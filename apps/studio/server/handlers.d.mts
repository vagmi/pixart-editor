export function resolveSpriteDir(raw: string): string;
export function ensureSpriteDir(raw: string): string;
export function findDocFile(dir: string): string;
export interface DocLike {
  version: number;
  width: number;
  height: number;
  [key: string]: unknown;
}
export function readProject(rawDir: string): { dir: string; docFile: string; doc: DocLike };
export function readLayerBytes(rawDir: string, rawFile: string): Uint8Array;
export function saveLayerPng(rawDir: string, name: string, width: number, height: number, rgbaB64: string): string;
export function saveDoc(rawDir: string, doc: DocLike): string;
export function generateImage(
  req: { prompt: string; model?: string },
  opts?: { fetchFn?: typeof fetch; apiKey?: string; endpoint?: string },
): Promise<{ pngB64: string; width: number; height: number }>;
export function resolveWorkspace(raw?: string): string;
export function workspace(rawWs?: string): { ws: string; characters: unknown[] };
export function character(rawDir: string): { dir: string; meta: unknown; doc: unknown; outFiles: string[] };
export function readCharacterFile(rawDir: string, rawFile: string): { bytes: Uint8Array; type: string };
export function enhance(spec: unknown): Promise<{ spec: unknown }>;
export function createCharacter(ws: string, spec: unknown, name?: string, model?: string): { slug: string; dir: string; prompt: string; spec: unknown };
export function addCandidate(dir: string): Promise<{ file: string }>;
export function pick(dir: string, index: number): { layers: string[]; anims: string[]; warnings: string[]; exported: string[] };
export function exportOut(dir: string): { exported: string[] };
export function updateEffects(dir: string, effects: string[], color?: string): { effects: string[]; color: string; exported: string[] };
export function animation(dir: string, opts: { template?: string; frames?: string[]; name?: string; fps?: number; loop?: boolean; end?: "hold" | "return" }): Promise<{ name: string; frames: string[]; width: number; height: number; exported: string[] }>;
export function deleteAnimation(dir: string, name: string): { removed: string; remaining: string[]; exported: string[] };
