import test from "node:test";
import assert from "node:assert/strict";
import { makePixelBuffer, makePalette, makeLayerStack, mulberry32 } from "../src/index.js";

test("buffer get/set is clamped to bounds", () => {
  const buf = makePixelBuffer(4, 4);
  buf.set(1, 1, 3);
  assert.equal(buf.get(1, 1), 3);
  buf.set(-1, 0, 9);
  buf.set(99, 99, 9);
  assert.equal(buf.get(-1, 0), 0);
  assert.equal(buf.get(0, 0), 0);
});

test("fillRect + blit + flipHorizontal", () => {
  const buf = makePixelBuffer(4, 4);
  buf.fillRect(0, 0, 2, 2, 5);
  assert.equal(buf.get(1, 1), 5);
  assert.equal(buf.get(2, 2), 0);

  const src = makePixelBuffer(2, 2);
  src.fillRect(0, 0, 2, 2, 7);
  buf.blit(src, 2, 2);
  assert.equal(buf.get(3, 3), 7);

  const row = makePixelBuffer(3, 1);
  row.set(0, 0, 1);
  row.set(2, 0, 2);
  row.flipHorizontal();
  assert.equal(row.get(0, 0), 2);
  assert.equal(row.get(2, 0), 1);
});

test("palette add dedupes, nearest matches", () => {
  const pal = makePalette([[0, 0, 0, 0]]);
  const i = pal.add([255, 0, 0, 255]);
  assert.equal(pal.add([255, 0, 0, 255]), i);
  assert.equal(pal.nearestIndex([250, 10, 10, 255]), i);
  assert.equal(pal.nearestIndex([0, 0, 0, 0]), 0);
});

test("layer stack composites topmost opaque pixel", () => {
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
  assert.equal(stack.composite().get(0, 0), 2);
  head.visible = false;
  assert.equal(stack.composite().get(0, 0), 1);
});

test("move + remove layer", () => {
  const pal = makePalette([[0, 0, 0, 0]]);
  const stack = makeLayerStack(2, 2, pal);
  stack.addLayer("a");
  stack.addLayer("b");
  stack.moveLayer("b", 0);
  assert.equal(stack.layers[0].name, "b");
  stack.removeLayer("a");
  assert.equal(stack.layers.length, 1);
});

test("mulberry32 is deterministic", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  assert.equal(a(), b());
});
