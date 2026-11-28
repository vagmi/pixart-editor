// Node-side image providers (fetch + PNG decode). Browser support lands
// with async inflate; until then providers are agent/CLI-side.
//
// Nano Banana is Gemini's image model, so this adapter speaks the Gemini
// `generateContent` API. Key from GEMINI_API_KEY, endpoint override from
// GEMINI_ENDPOINT.
import { decodePNGNode } from "@pixart/io/node";
import type { GeneratedImage, GenerateRequest, ImageProvider } from "./pixelize.js";
import { buildEnhanceRequest, cleanDescription, validateSpec, type CharacterSpec } from "./character.js";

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

function bytesToB64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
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
          // Image editing: the reference image part goes before the text
          // (Gemini REST: inline_data { mime_type, data } + text).
          contents: [{
            parts: req.reference
              ? [{ inline_data: { mime_type: "image/png", data: bytesToB64(req.reference) } }, { text: req.prompt }]
              : [{ text: req.prompt }],
          }],
          generationConfig: {
            responseModalities: ["TEXT", "IMAGE"],
            imageConfig: { aspectRatio: req.aspectRatio ?? "1:1" },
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

/** Default text model for prompt enhancement (override: GEMINI_TEXT_MODEL). */
export const DEFAULT_TEXT_MODEL = "gemini-3.5-flash-lite";

export interface EnhanceOptions {
  apiKey?: string;
  model?: string;
  /** Full endpoint override (tests / proxies). */
  endpoint?: string;
  fetchFn?: typeof fetch;
}

/**
 * Enrich a spec's appearance with a fast text model. Returns a new spec
 * with `description` set; view/legs/backdrop stay pipeline-owned. Throws
 * with Fix: on failure — callers treat that as non-fatal and keep the spec.
 */
export async function enhanceSpec(raw: Partial<CharacterSpec>, opts: EnhanceOptions = {}): Promise<CharacterSpec> {
  const spec = validateSpec({ ...raw, description: undefined });
  const apiKey = opts.apiKey ?? process.env["GEMINI_API_KEY"];
  if (!apiKey) throw new Error(`missing API key. Fix: set GEMINI_API_KEY (or skip enhancement).`);
  const model = opts.model ?? process.env["GEMINI_TEXT_MODEL"] ?? DEFAULT_TEXT_MODEL;
  const endpoint = opts.endpoint ?? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const { system, user } = buildEnhanceRequest(spec);
  const res = await (opts.fetchFn ?? fetch)(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.8, maxOutputTokens: 512 }, // room for internal reasoning + the phrase
    }),
  });
  if (!res.ok) throw new Error(`enhance ${res.status} (${model}). Fix: check key/quota or set GEMINI_TEXT_MODEL.`);
  const body = (await res.json()) as GenerateContentResponse;
  if (body.error) throw new Error(`enhance error: ${body.error.message ?? "unknown"}. Fix: retry or skip enhancement.`);
  const text = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join(" ");
  const description = cleanDescription(text, spec.kind);
  if (description.length < 8) throw new Error(`enhance returned nothing usable. Fix: retry or skip enhancement.`);
  return { ...spec, description };
}

/**
 * Vision check: does this image contain text (letters, words, numbers,
 * logos, captions)? Uses the fast text model with the PNG as inline_data.
 * Cut scenes must have no typography; callers regenerate or flag on true.
 * Throws with Fix: on API failure (callers treat that as "unknown").
 */
export async function detectText(png: Uint8Array, opts: EnhanceOptions = {}): Promise<boolean> {
  const apiKey = opts.apiKey ?? process.env["GEMINI_API_KEY"];
  if (!apiKey) throw new Error(`missing API key. Fix: set GEMINI_API_KEY.`);
  const model = opts.model ?? process.env["GEMINI_TEXT_MODEL"] ?? DEFAULT_TEXT_MODEL;
  const endpoint = opts.endpoint ?? `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await (opts.fetchFn ?? fetch)(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{
        parts: [
          { inline_data: { mime_type: "image/png", data: bytesToB64(png) } },
          { text: "Does this image contain any readable text: letters, words, numbers, captions, titles, speech bubbles, signs with writing, logos or a watermark? Ignore pixel noise and abstract patterns. Answer with exactly one word: YES or NO." },
        ],
      }],
      // A tiny budget (we once used 4) can be spent before any answer is
      // emitted → finishReason MAX_TOKENS with no text. Leave real room.
      generationConfig: { temperature: 0, maxOutputTokens: 256 },
    }),
  });
  if (!res.ok) throw new Error(`text check ${res.status}. Fix: retry, or inspect candidates by eye.`);
  const body = (await res.json()) as GenerateContentResponse & { candidates?: { finishReason?: string }[] };
  const answer = (body.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim().toUpperCase();
  // Never read silence as "no text" — that made every image pass.
  if (/^\W*YES\b/.test(answer)) return true;
  if (/^\W*NO\b/.test(answer)) return false;
  throw new Error(`text check gave no answer (${body.candidates?.[0]?.finishReason ?? "empty"}). Fix: retry, or inspect candidates by eye.`);
}
