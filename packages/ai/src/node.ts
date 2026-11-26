// Node-side image providers (fetch + PNG decode). Browser support lands
// with async inflate; until then providers are agent/CLI-side.
import { decodePNGNode } from "@pixart/io/node";
import type { GeneratedImage, GenerateRequest, ImageProvider } from "./pixelize.js";

export type NanoBananaModel = "nano-banana" | "nano-banana-pro";

export interface NanoBananaOptions {
  apiKey?: string;
  /** Required until the public endpoint is confirmed (see plan open Q2). */
  endpoint?: string;
  model?: NanoBananaModel;
  fetchFn?: typeof fetch;
}

function b64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Nano Banana adapter. Expects JSON `{ image: "<base64 png>", width, height }`.
 * Key from opts or NANOBANANA_API_KEY; endpoint from opts or NANOBANANA_ENDPOINT.
 */
export function makeNanoBananaProvider(opts: NanoBananaOptions = {}): ImageProvider {
  const model = opts.model ?? "nano-banana";
  const apiKey = opts.apiKey ?? process.env["NANOBANANA_API_KEY"];
  const endpoint = opts.endpoint ?? process.env["NANOBANANA_ENDPOINT"];
  if (!apiKey) throw new Error(`missing API key. Fix: set NANOBANANA_API_KEY or pass apiKey.`);
  if (!endpoint) throw new Error(`missing endpoint. Fix: set NANOBANANA_ENDPOINT or pass endpoint (public API shape TBD).`);
  const fetchFn = opts.fetchFn ?? fetch;

  return {
    name: model,
    async generate(req: GenerateRequest): Promise<GeneratedImage> {
      const res = await fetchFn(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model, prompt: req.prompt, width: req.width, height: req.height, seed: req.seed }),
      });
      if (!res.ok) throw new Error(`provider ${res.status}. Fix: check key/quota, or retry with a smaller size.`);
      const body = (await res.json()) as { image?: string; width?: number; height?: number };
      if (!body.image) throw new Error(`bad provider response (no image). Fix: confirm NANOBANANA_ENDPOINT shape.`);
      const png = b64ToBytes(body.image);
      const { width, height, rgba } = decodePNGNode(png);
      return { width, height, rgba };
    },
  };
}
