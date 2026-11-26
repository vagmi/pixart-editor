import { describe, it, expect, vi } from "vitest";
import { encodePNGNode } from "@pixart/io/node";
import { mulberry32 } from "@pixart/core";
import { cleanupIsolated, downscaleArea, extractPalette, pixelize } from "../src/index.js";
import { makeNanoBananaProvider, resolveModelId } from "../src/node.js";

describe("downscaleArea", () => {
  it("averages a 2x2 block", () => {
    const src = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    const out = downscaleArea(src, 2, 2, 1, 1);
    expect([...out]).toEqual([64, 0, 0, 255]);
  });
});

describe("extractPalette", () => {
  it("returns most frequent colors first", () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255]);
    const pal = extractPalette(rgba, 4);
    expect(pal[0]).toEqual([255, 0, 0, 255]);
    expect(pal).toHaveLength(2);
  });
});

describe("cleanupIsolated", () => {
  it("removes a lone pixel", () => {
    const idx = new Uint8Array([1, 1, 1, 1, 2, 1, 1, 1, 1]);
    expect([...cleanupIsolated(idx, 3, 3)]).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it("keeps clusters", () => {
    const idx = new Uint8Array([2, 2, 1, 2, 2, 1, 1, 1, 1]);
    expect([...cleanupIsolated(idx, 3, 3)]).toEqual([...idx]);
  });
});

describe("pixelize", () => {
  it("is deterministic on noisy input", () => {
    const rng = mulberry32(5);
    const src = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < src.length; i++) src[i] = Math.floor(rng() * 256);
    const a = pixelize(src, 32, 32, { outW: 16, outH: 16, mode: "faithful" });
    const b = pixelize(src, 32, 32, { outW: 16, outH: 16, mode: "faithful" });
    expect(a.indices).toEqual(b.indices);
    expect(a.palette).toEqual(b.palette);
  });

  it("clean mode snaps to the project palette", () => {
    const src = new Uint8ClampedArray([250, 5, 5, 255, 5, 250, 5, 255, 5, 5, 250, 255, 250, 250, 250, 255]);
    const out = pixelize(src, 2, 2, {
      outW: 2,
      outH: 2,
      mode: "clean",
      cleanup: false,
      palette: [[0, 0, 0, 0], [255, 0, 0, 255], [0, 255, 0, 255]],
    });
    expect([...out.indices]).toEqual([1, 2, 1, 1]);
  });
});

describe("nano banana provider", () => {
  it("maps friendly names to gemini model ids", () => {
    expect(resolveModelId("nano-banana")).toBe("gemini-2.5-flash-image");
    expect(resolveModelId("nano-banana-pro")).toBe("gemini-3-pro-image");
    expect(resolveModelId("gemini-2.0-flash-preview-image-generation")).toBe("gemini-2.0-flash-preview-image-generation");
  });

  it("decodes inlineData from generateContent (mocked fetch)", async () => {
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
    const png = encodePNGNode(2, 2, rgba);
    let b64 = "";
    if (typeof Buffer !== "undefined") b64 = Buffer.from(png).toString("base64");
    let seenUrl = "";
    const fetchFn = vi.fn(async (url: string) => {
      seenUrl = url;
      return Response.json({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: b64 } }] } }] });
    }) as unknown as typeof fetch;
    const provider = makeNanoBananaProvider({ apiKey: "k", fetchFn });
    const img = await provider.generate({ prompt: "pug", width: 256, height: 256 });
    expect(seenUrl).toContain("gemini-2.5-flash-image:generateContent");
    expect(img.width).toBe(2);
    expect(img.rgba).toEqual(rgba);
    expect(fetchFn).toHaveBeenCalledOnce();
  });

  it("fails fast without key", () => {
    const env = process.env["GEMINI_API_KEY"];
    delete process.env["GEMINI_API_KEY"];
    expect(() => makeNanoBananaProvider({})).toThrowError(/Fix:/);
    if (env) process.env["GEMINI_API_KEY"] = env;
  });
});
