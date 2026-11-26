import { describe, it, expect } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PNG } from "pngjs";
import { mulberry32 } from "@pixart/core";
import { decodePNGNode, encodePNGNode } from "../src/node.js";
import { blankDoc, loadLayerPNG, readPixartJson, saveLayerPNG, writePixartJson } from "../src/project.js";

function pattern(w: number, h: number, seed: number): Uint8ClampedArray {
  const rng = mulberry32(seed);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < out.length; i++) out[i] = Math.floor(rng() * 256);
  return out;
}

describe("png codec", () => {
  for (const [w, h] of [[1, 1], [3, 5], [16, 16], [31, 17]]) {
    it(`round-trips ${w}x${h}`, () => {
      const rgba = pattern(w, h, 7);
      const bytes = encodePNGNode(w, h, rgba);
      expect(bytes[0]).toBe(137);
      const back = decodePNGNode(bytes);
      expect(back.width).toBe(w);
      expect(back.height).toBe(h);
      expect(back.rgba).toEqual(rgba);
    });
  }

  it("is byte-stable for the same input", () => {
    const rgba = pattern(8, 8, 99);
    expect(encodePNGNode(8, 8, rgba)).toEqual(encodePNGNode(8, 8, rgba));
  });

  it("rejects non-PNG with a Fix", () => {
    expect(() => decodePNGNode(new Uint8Array([1, 2, 3]))).toThrowError(/Fix:/);
  });

  it("decodes RGB (no alpha) as opaque", () => {
    const p = new PNG({ width: 2, height: 2, colorType: 2 });
    Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]).copy(p.data);
    const back = decodePNGNode(new Uint8Array(PNG.sync.write(p)));
    expect(back.width).toBe(2);
    expect([...back.rgba]).toEqual([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]);
  });
});

describe("project tree", () => {
  it("writes and reads back doc + layer", () => {
    const dir = mkdtempSync(join(tmpdir(), "pixart-"));
    const doc = blankDoc(16, 16);
    const rgba = pattern(16, 16, 3);
    const file = saveLayerPNG(dir, "body", 16, 16, rgba);
    doc.layers.push({ name: "body", file });
    writePixartJson(dir, doc);

    const back = readPixartJson(dir);
    expect(back.layers).toHaveLength(1);
    expect(loadLayerPNG(dir, back.layers[0]!.file).rgba).toEqual(rgba);
  });

  it("missing doc throws a Fix", () => {
    expect(() => readPixartJson(join(tmpdir(), "pixart-nope"))).toThrowError(/Fix:/);
  });
});
