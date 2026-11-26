// Typed fetch client for the studio dev-server API. PixartDoc is mirrored
// here (not imported from @pixart/io/project) because that module pulls in
// node:fs, which must never enter the browser bundle.
import { decodePNGbrowser } from "@pixart/io/browser";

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
