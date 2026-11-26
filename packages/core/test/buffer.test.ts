import { describe, it, expect } from "vitest";
import { makePixelBuffer, makePalette, makeLayerStack, mulberry32, closePinholes } from "../src/index.js";

describe("pixel buffer", () => {
  it("get/set clamps to bounds", () => {
    const buf = makePixelBuffer(4, 4);
    buf.set(1, 1, 3);
    expect(buf.get(1, 1)).toBe(3);
    buf.set(-1, 0, 9);
    buf.set(99, 99, 9);
    expect(buf.get(-1, 0)).toBe(0);
    expect(buf.get(0, 0)).toBe(0);
  });

  it("fillRect + blit + flipHorizontal", () => {
    const buf = makePixelBuffer(4, 4);
    buf.fillRect(0, 0, 2, 2, 5);
    expect(buf.get(1, 1)).toBe(5);
    expect(buf.get(2, 2)).toBe(0);

    const src = makePixelBuffer(2, 2);
    src.fillRect(0, 0, 2, 2, 7);
    buf.blit(src, 2, 2);
    expect(buf.get(3, 3)).toBe(7);

    const row = makePixelBuffer(3, 1);
    row.set(0, 0, 1);
    row.set(2, 0, 2);
    row.flipHorizontal();
    expect(row.get(0, 0)).toBe(2);
    expect(row.get(2, 0)).toBe(1);
  });
});

describe("palette", () => {
  it("add dedupes, nearest matches", () => {
    const pal = makePalette([[0, 0, 0, 0]]);
    const i = pal.add([255, 0, 0, 255]);
    expect(pal.add([255, 0, 0, 255])).toBe(i);
    expect(pal.nearestIndex([250, 10, 10, 255])).toBe(i);
    expect(pal.nearestIndex([0, 0, 0, 0])).toBe(0);
  });
});

describe("layer stack", () => {
  it("composites topmost opaque pixel", () => {
    const pal = makePalette([
      [0, 0, 0, 0],
      [255, 0, 0, 255],
      [0, 255, 0, 255],
    ]);
    const stack = makeLayerStack(2, 2, pal);
    const body = stack.addLayer("body");
    body.buffer.set(0, 0, 1);
    const head = stack.addLayer("head");
    head.buffer.set(0, 0, 2);
    expect(stack.composite().get(0, 0)).toBe(2);
    head.visible = false;
    expect(stack.composite().get(0, 0)).toBe(1);
  });

  it("move + remove layer", () => {
    const pal = makePalette([[0, 0, 0, 0]]);
    const stack = makeLayerStack(2, 2, pal);
    stack.addLayer("a");
    stack.addLayer("b");
    stack.moveLayer("b", 0);
    expect(stack.layers[0].name).toBe("b");
    stack.removeLayer("a");
    expect(stack.layers).toHaveLength(1);
  });
});

describe("rng", () => {
  it("mulberry32 is deterministic", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect(a()).toBe(b());
  });
});

describe("closePinholes", () => {
  it("fills fully-enclosed transparent pixels", () => {
    const buf = makePixelBuffer(3, 3, 1);
    buf.set(1, 1, 0);
    closePinholes(buf);
    expect(buf.get(1, 1)).toBe(1);
  });

  it("leaves silhouette and genuine gaps alone", () => {
    const buf = makePixelBuffer(4, 1, 0);
    buf.set(0, 0, 1);
    buf.set(3, 0, 1);
    closePinholes(buf);
    expect([...buf.data]).toEqual([1, 0, 0, 1]);
  });
});
