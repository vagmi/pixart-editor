import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RGBA } from "@pixart/core";
import { packGrid, encodeGIF, toIndices } from "../src/index.js";
import { writeFramesPNG, writeGIF, writeSheet } from "../src/node.js";
import { decodePNGNode } from "@pixart/io/node";

/** Independent textbook GIF/LZW decoder — validates the encoder for real. */
function decodeGifIndices(gif: Uint8Array): { width: number; height: number; frames: Uint8Array[]; minCode: number } {
  let p = 6; // skip header
  const width = gif[p]! | (gif[p + 1]! << 8);
  const height = gif[p + 2]! | (gif[p + 3]! << 8);
  p += 4;
  const packed = gif[p]!;
  const gct = (packed & 0x80) !== 0;
  const gctSize = 2 << (packed & 0x07);
  p += 3;
  if (gct) p += gctSize * 3;
  const frames: Uint8Array[] = [];
  let minCode = 2;
  while (p < gif.length) {
    const b = gif[p]!;
    if (b === 0x3b) break;
    if (b === 0x21) {
      const label = gif[p + 1]!;
      p += 2;
      if (label === 0xf9) {
        p += 6; // GCE: size + 4 bytes + terminator
      } else {
        p++; // extension size
        const size = gif[p - 1]!;
        p += size;
        while (gif[p] !== 0) p += gif[p]! + 1;
        p++;
      }
      continue;
    }
    if (b === 0x2c) {
      p += 10; // descriptor (w/h assumed full frame)
      minCode = gif[p++]!;
      const data: number[] = [];
      while (gif[p] !== 0) {
        const n = gif[p++]!;
        for (let i = 0; i < n; i++) data.push(gif[p++]!);
      }
      p++; // terminator
      frames.push(lzwDecode(new Uint8Array(data), minCode, width * height));
      continue;
    }
    throw new Error(`unexpected byte ${b} at ${p}`);
  }
  return { width, height, frames, minCode };
}

function lzwDecode(data: Uint8Array, minCode: number, expectLen: number): Uint8Array {
  let bitPos = 0;
  const read = (width: number): number => {
    let code = 0;
    for (let i = 0; i < width; i++) {
      const byte = data[Math.floor(bitPos / 8)] ?? 0;
      code |= ((byte >> (bitPos % 8)) & 1) << i;
      bitPos++;
    }
    return code;
  };
  const clear = 1 << minCode;
  const eoi = clear + 1;
  let width = minCode + 1;
  let dict: number[][] = [];
  const reset = (): void => {
    dict = [];
    for (let i = 0; i < clear; i++) dict.push([i]);
    dict.push([]); dict.push([]); // clear, eoi
    width = minCode + 1;
  };
  reset();
  const out: number[] = [];
  let prev: number[] | null = null;
  for (;;) {
    const code = read(width);
    if (code === clear) { reset(); prev = null; continue; }
    if (code === eoi) break;
    let entry: number[];
    if (code < dict.length && dict[code]) {
      entry = dict[code]!;
    } else if (prev && code === dict.length) {
      entry = [...prev, prev[0]!]; // KwKwK case
    } else {
      throw new Error(`bad code ${code}`);
    }
    out.push(...entry);
    if (prev) {
      dict.push([...prev, entry[0]!]);
      // Bump when the next free code no longer fits: matches the encoder,
      // which bumps right after assigning code (1 << width).
      if (dict.length >= 1 << width && width < 12) width++;
    }
    prev = entry;
    if (out.length > expectLen + 16) throw new Error(`runaway decode`);
  }
  return new Uint8Array(out.slice(0, expectLen));
}

const PAL: RGBA[] = [[0, 0, 0, 0], [255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255]];

function frame4(pattern: number[]): { rgba: Uint8ClampedArray; delayCs: number } {
  const rgba = new Uint8ClampedArray(16 * 4);
  pattern.forEach((pi, i) => {
    const c = PAL[pi]!;
    rgba.set([c[0], c[1], c[2], c[3] ?? 255], i * 4);
  });
  return { rgba, delayCs: 10 };
}

describe("toIndices", () => {
  it("never maps opaque pixels to transparent entries", () => {
    const pal: RGBA[] = [[0, 0, 0, 0], [0, 0, 0, 255], [255, 0, 0, 255]];
    // Pure black, fully opaque: ties transparent at RGB distance 0, must win opaque.
    expect(toIndices(new Uint8ClampedArray([0, 0, 0, 255]), pal)).toEqual(new Uint8Array([1]));
    expect(toIndices(new Uint8ClampedArray([0, 0, 0, 0]), pal)).toEqual(new Uint8Array([0]));
    expect(toIndices(new Uint8ClampedArray([250, 5, 5, 255]), pal)).toEqual(new Uint8Array([2]));
  });
});

describe("packGrid", () => {
  it("lays frames out and records meta", () => {
    const f = (n: string) => ({ name: n, rgba: new Uint8ClampedArray(2 * 2 * 4).fill(7), w: 2, h: 2 });
    const { w, h, meta } = packGrid([f("a"), f("b"), f("c")], 2);
    expect([w, h]).toEqual([4, 4]);
    expect(meta.frames.map((m) => [m.name, m.x, m.y])).toEqual([["a", 0, 0], ["b", 2, 0], ["c", 0, 2]]);
  });
});

describe("encodeGIF", () => {
  it("round-trips through an independent decoder", () => {
    const frames = [frame4([1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1, 2, 3, 1]), frame4(new Array(16).fill(2))];
    const gif = encodeGIF(frames, { width: 4, height: 4, palette: PAL, loop: 0 });
    expect([gif[0], gif[1], gif[2]]).toEqual([0x47, 0x49, 0x46]); // GIF
    expect(gif[gif.length - 1]).toBe(0x3b);
    const dec = decodeGifIndices(gif);
    expect(dec.width).toBe(4);
    expect(dec.frames).toHaveLength(2);
    expect([...dec.frames[0]!]).toEqual([...toIndices(frames[0]!.rgba, PAL)]);
    expect([...dec.frames[1]!]).toEqual(new Array(16).fill(2));
  });

  it("is deterministic", () => {
    const frames = [frame4([1, 1, 2, 2, 3, 3, 1, 1, 2, 2, 3, 3, 1, 1, 2, 2])];
    const opts = { width: 4, height: 4, palette: PAL };
    expect(encodeGIF(frames, opts)).toEqual(encodeGIF(frames, opts));
  });
});

describe("node writers", () => {
  it("writes sheet png + json and decodes", () => {
    const dir = mkdtempSync(join(tmpdir(), "px-sheet-"));
    const f = (n: string, v: number) => ({ name: n, rgba: new Uint8ClampedArray(4 * 4 * 4).fill(v), w: 4, h: 4 });
    const meta = writeSheet(dir, [f("a", 9), f("b", 10)], 2);
    expect(meta.frames).toHaveLength(2);
    const png = decodePNGNode(new Uint8Array(readFileSync(join(dir, "sheet.png"))));
    expect([png.width, png.height]).toEqual([8, 4]);
  });

  it("writes gif + frame sequence", () => {
    const dir = mkdtempSync(join(tmpdir(), "px-exp-"));
    const frames = [frame4(new Array(16).fill(1)), frame4(new Array(16).fill(3))];
    writeGIF(dir, "anim.gif", frames, { width: 4, height: 4, palette: PAL });
    expect(readFileSync(join(dir, "anim.gif"))[0]).toBe(0x47);
    const paths = writeFramesPNG(dir, "frame", frames.map((f, i) => ({ name: String(i), rgba: f.rgba, w: 4, h: 4 })));
    expect(paths).toHaveLength(2);
  });
});
