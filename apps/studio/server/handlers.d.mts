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
