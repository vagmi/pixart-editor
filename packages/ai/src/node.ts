// Node-side image providers (fetch + PNG decode). Browser support lands
// with async inflate; until then providers are agent/CLI-side.
//
// Nano Banana is Gemini's image model, so this adapter speaks the Gemini
// `generateContent` API. Key from GEMINI_API_KEY, endpoint override from
// GEMINI_ENDPOINT.
import { decodePNGNode } from "@pixart/io/node";
import type { GeneratedImage, GenerateRequest, ImageProvider } from "./pixelize.js";

const MODEL_IDS: Record<string, string> = {
  "nano-banana": "gemini-2.5-flash-image",
  "nano-banana-pro": "gemini-3-pro-image",
};

export function resolveModelId(model: string): string {
  return MODEL_IDS[model] ?? model;
}

export interface NanoBananaOptions {
  apiKey?: string;
  /** Full endpoint override. Defaults to the Gemini generateContent URL. */
  endpoint?: string;
  /** "nano-banana" (default), "nano-banana-pro", or a raw Gemini model id. */
  model?: string;
  fetchFn?: typeof fetch;
}

function b64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface GenerateContentResponse {
  candidates?: { content?: { parts?: { text?: string; inlineData?: { mimeType?: string; data?: string } }[] } }[];
  error?: { message?: string };
}

/**
 * Nano Banana (Gemini image) adapter. Key from opts or GEMINI_API_KEY;
 * endpoint from opts, GEMINI_ENDPOINT, or the default generateContent URL.
 * Returns decoded RGBA — ready for `pixelize()`.
 */
export function makeNanoBananaProvider(opts: NanoBananaOptions = {}): ImageProvider {
  const modelId = resolveModelId(opts.model ?? "nano-banana");
  const apiKey = opts.apiKey ?? process.env["GEMINI_API_KEY"];
  const endpoint =
    opts.endpoint ??
    process.env["GEMINI_ENDPOINT"] ??
    `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
  if (!apiKey) throw new Error(`missing API key. Fix: set GEMINI_API_KEY or pass apiKey.`);
  const fetchFn = opts.fetchFn ?? fetch;

  return {
    name: modelId,
    async generate(req: GenerateRequest): Promise<GeneratedImage> {
      const res = await fetchFn(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          contents: [{ parts: [{ text: req.prompt }] }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
            imageConfig: { aspectRatio: "1:1" },
          },
        }),
      });
      if (!res.ok) throw new Error(`provider ${res.status}. Fix: check key/quota, or retry with a simpler prompt.`);
      const body = (await res.json()) as GenerateContentResponse;
      if (body.error) throw new Error(`provider error: ${body.error.message ?? "unknown"}. Fix: simplify the prompt and retry.`);
      const parts = body.candidates?.[0]?.content?.parts ?? [];
      const img = parts.find((p) => p.inlineData?.data)?.inlineData;
      if (!img?.data) throw new Error(`no image in response. Fix: prompt must ask for an image (e.g. "game sprite of ...").`);
      const { width, height, rgba } = decodePNGNode(b64ToBytes(img.data));
      return { width, height, rgba };
    },
  };
}
