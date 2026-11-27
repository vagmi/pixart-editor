import { describe, it, expect, vi } from "vitest";
import { encodePNGNode } from "@pixart/io/node";
import { mulberry32 } from "@pixart/core";
import { cleanupIsolated, downscaleArea, extractPalette, keyOutBackground, pixelize, addOutline } from "../src/index.js";
import { makeNanoBananaProvider, resolveModelId } from "../src/node.js";

describe("downscaleArea", () => {
  it("averages a 2x2 block", () => {
    const src = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0, 255]);
    const out = downscaleArea(src, 2, 2, 1, 1);
    expect([...out]).toEqual([64, 0, 0, 255]);
  });

  it("ignores transparent pixels in rgb, records coverage in alpha", () => {
    // Half red opaque, half transparent: rgb stays pure red, alpha ~50%.
    const src = new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255, 0, 0, 0, 0]);
    const out = downscaleArea(src, 2, 2, 1, 1);
    expect([...out]).toEqual([255, 0, 0, 128]);
  });
});

describe("extractPalette", () => {
  it("spends slots on distinct colors, not shades of the biggest area", () => {
    // 900 px of slightly varying pink + 4 px of cyan eyes.
    const px: number[] = [];
    for (let i = 0; i < 900; i++) px.push(240 + (i % 4), 175 + (i % 5), 180 + (i % 3), 255);
    for (let i = 0; i < 4; i++) px.push(40, 220, 230, 255);
    const pal = extractPalette(new Uint8ClampedArray(px), 4);
    expect(pal.some(([r, g, b]) => r < 80 && g > 200 && b > 200)).toBe(true);
  });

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

  it("never erodes a thin limb into transparency", () => {
    // 1px-wide column of alternating shades between transparent (0).
    const W = 3, H = 5;
    const idx = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) idx[y * W + 1] = y % 2 ? 2 : 3;
    const out = cleanupIsolated(idx, W, H, 0);
    for (let y = 0; y < H; y++) expect(out[y * W + 1]).not.toBe(0);
  });

  it("does not punch holes or fill gaps", () => {
    // Lone transparent pixel inside opaque stays a hole; lone opaque in clear stays.
    const hole = new Uint8Array([1, 1, 1, 1, 0, 1, 1, 1, 1]);
    expect(cleanupIsolated(hole, 3, 3, 0)[4]).toBe(0);
    const speck = new Uint8Array([0, 0, 0, 0, 5, 0, 0, 0, 0]);
    expect(cleanupIsolated(speck, 3, 3, 0)[4]).toBe(5);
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

  it("clean mode snaps semi-transparent to clear and compacts", () => {
    // 2x2: opaque red, semi-transparent red, opaque green, transparent.
    const src = new Uint8ClampedArray([255, 0, 0, 255, 255, 0, 0, 100, 0, 255, 0, 255, 0, 0, 0, 0]);
    const out = pixelize(src, 2, 2, { outW: 2, outH: 2, mode: "clean", cleanup: false });
    expect(out.palette[0]).toEqual([0, 0, 0, 0]);
    expect(out.palette.every((c, i) => i === 0 || (c[3] ?? 255) === 255)).toBe(true);
    const redrawn = Array.from(out.indices, (v) => out.palette[v]);
    expect(redrawn[1]).toEqual([0, 0, 0, 0]); // semi red -> clear
    expect(redrawn[0]).toEqual([255, 0, 0, 255]);
  });

  it("index 0 is transparent in every mode", () => {
    const src = new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255, 70, 80, 90, 255, 0, 0, 0, 0]);
    for (const mode of ["faithful", "clean"] as const) {
      const out = pixelize(src, 2, 2, { outW: 2, outH: 2, mode, cleanup: false });
      expect(out.palette[0]).toEqual([0, 0, 0, 0]);
    }
  });
});

describe("addOutline", () => {
  it("outlines silhouette edges, spares the interior", () => {
    // 3x3 solid block: 8 edge pixels outlined, center kept.
    const src = new Uint8ClampedArray(3 * 3 * 4).fill(255);
    const px = pixelize(src, 3, 3, { outW: 3, outH: 3, mode: "clean", cleanup: false });
    const before = px.palette.length;
    const out = addOutline(px);
    expect(out.palette.length).toBe(before + 1);
    expect(out.indices[4]).toBe(px.indices[4]); // center untouched
    expect(out.indices[0]).toBe(before); // corner outlined
    expect(out.indices[1]).toBe(before); // edge outlined
  });
});

describe("keyOutBackground", () => {
  /** 80x80 crimson-magenta backdrop; a dark-outlined ring whose INSIDE is a
   * red close to the backdrop (distance ~45, the squid failure), plus an
   * enclosed pocket of pure backdrop inside a second ring (tentacle gap). */
  function squidish(): Uint8ClampedArray {
    const W = 80;
    const bg = [203, 8, 102], red = [200, 30, 60], dark = [40, 10, 20];
    const px = new Uint8ClampedArray(W * W * 4);
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const d1 = Math.hypot(x - 25, y - 40), d2 = Math.hypot(x - 58, y - 40);
        let c = bg;
        if (d1 <= 14) c = d1 >= 12 ? dark : red;          // body: outline + red fill
        if (d2 <= 12) c = d2 >= 10 ? dark : d2 <= 6 ? bg : red; // ring with a bg pocket
        px.set([...c, 255], (y * W + x) * 4);
      }
    }
    return px;
  }

  it("keeps sprite colors that resemble the backdrop (edge-gated fill)", () => {
    const out = keyOutBackground(squidish(), 80, 80);
    const a = (x: number, y: number): number => out[(y * 80 + x) * 4 + 3]!;
    expect(a(2, 2)).toBe(0);      // outside backdrop removed
    expect(a(25, 40)).toBe(255);  // red body (close to backdrop) kept
    expect(a(18, 40)).toBe(255);
    expect(a(58, 40)).toBe(0);    // enclosed backdrop pocket removed
    expect(a(58, 31)).toBe(255);  // ring around the pocket kept
  });

  it("the old global key would have eaten the body (regression guard)", () => {
    const src = squidish();
    const p = (40 * 80 + 25) * 4;
    expect(Math.hypot(src[p]! - 203, src[p + 1]! - 8, src[p + 2]! - 102)).toBeLessThan(60);
  });

  it("survives a dark frame drawn around the render", () => {
    // 50x50 magenta, 2px black frame, blue subject in the middle.
    const W = 50;
    const src = new Uint8ClampedArray(W * W * 4);
    for (let y = 0; y < W; y++) {
      for (let x = 0; x < W; x++) {
        const frame = x < 2 || y < 2 || x >= W - 2 || y >= W - 2;
        const subject = x >= 20 && x < 30 && y >= 15 && y < 40;
        src.set(frame ? [10, 10, 10, 255] : subject ? [30, 30, 220, 255] : [214, 48, 122, 255], (y * W + x) * 4);
      }
    }
    const out = keyOutBackground(src, W, W);
    const a = (x: number, y: number): number => out[(y * W + x) * 4 + 3]!;
    expect(a(0, 0)).toBe(0); // frame gone
    expect(a(1, 25)).toBe(0);
    expect(a(10, 10)).toBe(0); // backdrop gone
    expect(a(25, 25)).toBe(255); // subject kept
  });

  it("keys the corner color transparent, spares the subject", () => {
    // Red backdrop, blue 2x2 subject center.
    const src = new Uint8ClampedArray(4 * 4 * 4);
    for (let i = 0; i < 16; i++) {
      src.set([200, 20, 20, 255], i * 4);
    }
    for (const [x, y] of [[1, 1], [2, 1], [1, 2], [2, 2]]) {
      src.set([30, 30, 220, 255], (y * 4 + x) * 4);
    }
    const out = keyOutBackground(src, 4, 4);
    expect([...out.slice(0, 4)]).toEqual([0, 0, 0, 0]);
    expect([...out.slice((1 * 4 + 1) * 4, (1 * 4 + 1) * 4 + 4)]).toEqual([30, 30, 220, 255]);
  });

  it("does not mutate the input", () => {
    const src = new Uint8ClampedArray([200, 20, 20, 255]);
    const out = keyOutBackground(src, 1, 1);
    expect(src[3]).toBe(255);
    expect(out[3]).toBe(0);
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
