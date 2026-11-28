import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPrompt, cleanDescription, describeSpec, guessSpec, sceneDims, validateSpec } from "../src/character.js";
import { buildScene } from "../src/build.js";
import { detectText } from "../src/node.js";
import { generateCandidates, makeAnimation, pickCandidate, readMeta, saveCandidates, startCharacter } from "../src/workspace.js";
import type { GenerateRequest, ImageProvider } from "../src/pixelize.js";

describe("scene spec", () => {
  it("defaults to a 320x180 widescreen; aspects map to sizes", () => {
    const s = validateSpec({ kind: "scene" });
    expect(s).toMatchObject({ kind: "scene", size: 320, aspect: "16:9", subject: "village-dawn" });
    expect(sceneDims(s)).toEqual({ w: 320, h: 180 });
    expect(sceneDims({ size: 320, aspect: "9:16" })).toEqual({ w: 180, h: 320 });
    expect(sceneDims({ size: 256, aspect: "1:1" })).toEqual({ w: 256, h: 256 });
    expect(() => validateSpec({ kind: "scene", aspect: "4:3" as never })).toThrowError(/Fix:/);
    expect(() => validateSpec({ kind: "scene", size: 1024 })).toThrowError(/Fix:/);
    expect(validateSpec({ kind: "item", aspect: "16:9" }).aspect).toBeUndefined();
  });
  it("prompt is full-bleed, aspect-aware and aggressively text-free (no key-out backdrop)", () => {
    const p = buildPrompt(validateSpec({ kind: "scene", subject: "two knights dueling on a rope bridge", aspect: "9:16" }));
    expect(p).toContain("pixel-art illustration of two knights dueling on a rope bridge");
    expect(p).toContain("tall 9:16 portrait composition");
    expect(p).toMatch(/absolutely no text: no letters, no words.*no speech bubbles.*no watermark/);
    expect(p).not.toMatch(/#FF00FF|#00FF00|background \(#/);
    expect(describeSpec(validateSpec({ kind: "scene", subject: "campfire" }))).toBe("320×180 16-bit widescreen cut scene — campfire at night");
  });
  it("quick-create recognises scenes and frame shape", () => {
    expect(guessSpec("a cut scene of two knights dueling on a bridge at sunset")).toEqual({ kind: "scene", subject: "two knights dueling on a bridge at sunset", aspect: "16:9" });
    expect(guessSpec("a tall portrait scene of a lighthouse in a storm")).toMatchObject({ kind: "scene", aspect: "9:16" });
    expect(guessSpec("square cutscene: hero wakes up")).toMatchObject({ kind: "scene", aspect: "1:1" });
    expect(guessSpec("a cute pug").kind).toBe("quadruped"); // unchanged
  });
  it("scene descriptions keep background content", () => {
    expect(cleanDescription("a lonely tower, a burning city in the background, pixel art style", "scene"))
      .toBe("a lonely tower, a burning city in the background");
  });
});

describe("buildScene", () => {
  it("center-crops to the aspect, pixelizes opaque, keeps index 0 = clear", () => {
    // 400x300 (4:3): left half red, right half blue, a white band in the middle rows.
    const W = 400, H = 300;
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = y > 140 && y < 160 ? [255, 255, 255] : x < W / 2 ? [200, 30, 30] : [30, 40, 200];
      rgba.set([...c, 255], (y * W + x) * 4);
    }
    const b = buildScene(rgba, W, H, validateSpec({ kind: "scene", size: 192 }));
    expect([b.width, b.height]).toEqual([192, 108]);
    expect(b.palette[0]).toEqual([0, 0, 0, 0]);
    const idx = b.layers[0]!.indices;
    expect(idx.every((v) => v !== 0)).toBe(true); // fully opaque
    expect(b.rig).toBeNull();
  });
});

function solid(w: number, h: number): { width: number; height: number; rgba: Uint8ClampedArray } {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([40, 90, 160, 255], i * 4);
  return { width: w, height: h, rgba };
}

describe("text check on candidates", () => {
  it("passes the aspect to the model; regenerates once when text is found, then flags", async () => {
    const seen: GenerateRequest[] = [];
    const provider: ImageProvider = { name: "fake", generate: async (r) => { seen.push(r); return solid(32, 18); } };
    const spec = validateSpec({ kind: "scene", aspect: "9:16" });
    let calls = 0;
    const firstHasText = await generateCandidates(provider, spec, 1, { checkText: async () => calls++ === 0 });
    expect(firstHasText.flags).toEqual([[]]);
    expect(seen.length).toBe(2); // regenerated once
    expect(seen.every((r) => r.aspectRatio === "9:16")).toBe(true);

    const always = await generateCandidates(provider, spec, 2, { checkText: async () => true });
    expect(always.flags).toEqual([["text"], ["text"]]);
    const broken = await generateCandidates(provider, spec, 1, { checkText: async () => { throw new Error("429"); } });
    expect(broken.flags).toEqual([[]]); // unknown is not "text"

    const sprites = await generateCandidates(provider, validateSpec({ kind: "item" }), 1);
    expect(seen[seen.length - 1]!.aspectRatio).toBe("1:1");
    expect(sprites.flags).toEqual([[]]);
  });

  it("detectText sends the image and reads YES/NO", async () => {
    let body: { contents: { parts: Record<string, unknown>[] }[] } | null = null;
    const answer = (a: string) => (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: a }] } }] }));
    }) as unknown as typeof fetch;
    expect(await detectText(new Uint8Array([1, 2, 3]), { apiKey: "k", fetchFn: answer("YES") })).toBe(true);
    expect(body!.contents[0]!.parts[0]).toEqual({ inline_data: { mime_type: "image/png", data: "AQID" } });
    expect(await detectText(new Uint8Array([1]), { apiKey: "k", fetchFn: answer(" no\n") })).toBe(false);
    const fail = (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch;
    await expect(detectText(new Uint8Array([1]), { apiKey: "k", fetchFn: fail })).rejects.toThrow(/Fix:/);
    // Regression: MAX_TOKENS with no parts must be an error, not "no text".
    const silent = (async () => new Response(JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: {} }] }))) as unknown as typeof fetch;
    await expect(detectText(new Uint8Array([1]), { apiKey: "k", fetchFn: silent })).rejects.toThrow(/no answer \(MAX_TOKENS\).*Fix:/);
  });
});

describe("scene workspace", () => {
  it("create → pick → export: opaque sprite, show<Name>() code, flags saved, no animations", async () => {
    const { dir, meta } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-scene-")), { kind: "scene", subject: "rainy-city", size: 256, aspect: "16:9" });
    const provider: ImageProvider = { name: "fake", generate: async () => solid(1344, 768) };
    const { images, flags } = await generateCandidates(provider, meta.spec, 2, { checkText: async () => true });
    const files = saveCandidates(dir, images, flags);
    expect(readMeta(dir)!.flags).toEqual({ [files[0]!]: ["text"], [files[1]!]: ["text"] });
    pickCandidate(dir, 0);
    const doc = JSON.parse(readFileSync(join(dir, "sprite.pixart.json"), "utf8"));
    expect([doc.width, doc.height]).toEqual([256, 144]);
    const js = readFileSync(join(dir, "out/phaser.js"), "utf8");
    const slug = dir.split("/").pop()!;
    const name = slug.replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, __, c: string) => c.toUpperCase());
    expect(js).toContain(`export function show${name}(scene)`);
    expect(js).toContain("Math.min(cam.width / 256, cam.height / 144)");
    expect(js).not.toContain("enableFilters");
    await expect(makeAnimation(dir, provider, { template: "attack" })).rejects.toThrow(/stills.*Fix:/);
  });
});
