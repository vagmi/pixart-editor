// Generic quadruped gait pipeline: generate -> pixelize -> outline -> auto
// leg detection (run-tracked columns that split below the belly) -> rig ->
// walk + gallop -> export. No per-animal constants; head side from top-half
// mass. Used by examples/*/gait.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeNanoBananaProvider } from "@pixart/ai/node";
import { pixelize, addOutline, splitQuadruped } from "@pixart/ai";
import { makeLayerStack, makePixelBuffer, makePalette, closePinholes } from "@pixart/core";
import { decodePNGNode, encodePNGNode } from "@pixart/io/node";
import { bakeClip, bakePose, makeClip } from "@pixart/rig";
import { writeFramesPNG, writeGIF, writeSheet } from "@pixart/export/node";

function keyBackground(img) {
  const keyed = new Uint8ClampedArray(img.rgba);
  const w = img.width, h = img.height;
  const seed = [0, 0, 0];
  for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
    const k = (y * w + x) * 4;
    seed[0] += keyed[k] / 4; seed[1] += keyed[k + 1] / 4; seed[2] += keyed[k + 2] / 4;
  }
  const TOL2 = 60 * 60;
  for (let i = 0; i < keyed.length; i += 4) {
    const dr = keyed[i] - seed[0], dg = keyed[i + 1] - seed[1], db = keyed[i + 2] - seed[2];
    if (dr * dr + dg * dg + db * db < TOL2) keyed[i] = keyed[i + 1] = keyed[i + 2] = keyed[i + 3] = 0;
  }
  return keyed;
}

// Leg segmentation lives in @pixart/ai (splitQuadruped) — same code the
// studio generate panel uses. This script keeps only the gait bake/export.

export async function runGait({ label, prompt, outDir, size = 128, withBg = false }) {
  const K = size / 48;
  const S = (v) => Math.round(v * K);
  mkdirSync(outDir, { recursive: true });

  let img;
  const sourcePath = join(outDir, "source.png");
  if (existsSync(sourcePath) && process.env["FORCE_REGEN"] !== "1") {
    console.log(`[${label}] using cached source.png`);
    img = decodePNGNode(new Uint8Array(readFileSync(sourcePath)));
  } else {
    const provider = makeNanoBananaProvider({ model: "nano-banana" });
    console.log(`[${label}] generating...`);
    img = await provider.generate({ prompt, width: 1024, height: 1024 });
    writeFileSync(sourcePath, Buffer.from(encodePNGNode(img.width, img.height, img.rgba)));
  }

  let px = pixelize(keyBackground(img), img.width, img.height, { outW: size, outH: size, mode: "clean", maxColors: 20 });
  px = addOutline(px);
  console.log(`[${label}] pixelized: ${px.width}x${px.height}, palette: ${px.palette.length}`);
  const palette = makePalette(px.palette);
  const W = px.width, H = px.height;

  // Legs: run-tracked columns that split below the belly and reach ground.
  // Grouped by side (rear = away from head); up to 2 per side, darker = far.
  const lumAt = (x, y) => {
    const v = px.indices[y * W + x];
    if (v === 0) return null;
    const [r, g, b] = palette.get(v);
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };
  let split;
  try {
    split = splitQuadruped(px.indices, W, H, lumAt);
  } catch (e) {
    throw new Error(`[${label}] ${e.message}`);
  }
  const { ySplit, facesRight } = split;
  console.log(`[${label}] faces ${facesRight ? "right" : "left"}`);
  console.log(`[${label}] split row ${ySplit}`);
  for (const l of split.layers) {
    let n = 0, minX = W, maxX = -1, minY = H, maxY = -1;
    for (let i = 0; i < l.mask.length; i++) {
      if (!l.mask[i]) continue;
      n++;
      const x = i % W, y = Math.floor(i / W);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    console.log(`  leg ${l.name} x${minX}-${maxX} y${minY}-${maxY} pixels=${n}`);
  }
  const maskBuf = (mask) => {
    const b = makePixelBuffer(W, H, 0);
    for (let i = 0; i < mask.length; i++) if (mask[i] && px.indices[i] !== 0) b.data[i] = px.indices[i];
    return b;
  };
  const [rFar, fFar, rNear, fNear] = split.layers.map((l) => maskBuf(l.mask));

  const stack = makeLayerStack(W, H, palette);
  const addBuf = (name, buf) => {
    const l = stack.addLayer(name);
    l.buffer.data.set(buf.data);
    return l;
  };
  if (withBg) {
    for (const c of [[111, 168, 220, 255], [141, 190, 230, 255], [173, 213, 240, 255], [255, 255, 255, 255], [220, 235, 245, 255], [255, 220, 90, 255], [255, 240, 170, 255], [125, 190, 95, 255], [93, 164, 73, 255], [74, 138, 60, 255]]) palette.add(c);
    addBuf("bg", paintBG(palette, W, H, S));
  }
  addBuf("legR_far", rFar);
  addBuf("legF_far", fFar);
  addBuf("body", (() => {
    const b = makePixelBuffer(W, H, 0);
    b.data.set(px.indices);
    return b;
  })());
  addBuf("legR_near", rNear);
  addBuf("legF_near", fNear);

  const { bones, bindings: legBindings } = split;
  const bindings = [
    legBindings[0],
    legBindings[1],
    { layer: "body", bone: "torso" },
    legBindings[2],
    legBindings[3],
  ];

  const bakeFrames = (clip, origins) =>
    bakeClip(clip).map((pose, i) => {
      const flat = bakePose(stack, bones, {}, pose, bindings, origins[i]);
      closePinholes(flat);
      return { name: `f${i}`, rgba: flat.toRGBA(palette), w: flat.width, h: flat.height };
    });

  const N = 8;
  const walkPoses = [], walkOrigins = [];
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    walkPoses.push({ torso: 0.03 * Math.sin(t + Math.PI / 2), legF: 0.16 * Math.sin(t), legR: 0.16 * Math.sin(t + Math.PI) });
    walkOrigins.push({ x: 0, y: -Math.round(K * ((Math.sin(2 * t) + 1) / 2)) });
  }
  const gallopPoses = [], gallopOrigins = [];
  const flight = [0, -1, -2, -3, -2, -1, 0, 0].map((v) => Math.round(v * K));
  for (let i = 0; i < N; i++) {
    const t = (2 * Math.PI * i) / N;
    gallopPoses.push({ torso: 0.1 * Math.sin(t - 0.7), legF: 0.3 * Math.sin(t), legR: 0.3 * Math.sin(t - 1.4) });
    gallopOrigins.push({ x: 0, y: flight[i] });
  }
  const walk = bakeFrames(makeClip(8, walkPoses), walkOrigins);
  const gallop = bakeFrames(makeClip(12, gallopPoses), gallopOrigins);

  const dir = join(outDir, "gait");
  writeGIF(dir, "walk.gif", walk.map((f) => ({ rgba: f.rgba, delayCs: 12 })), { width: W, height: H, palette: palette.colors(), loop: 0 });
  writeGIF(dir, "gallop.gif", gallop.map((f) => ({ rgba: f.rgba, delayCs: 8 })), { width: W, height: H, palette: palette.colors(), loop: 0 });
  writeSheet(join(dir, "walk-sheet"), walk, 4);
  writeSheet(join(dir, "gallop-sheet"), gallop, 4);
  writeFramesPNG(join(dir, "walk-frames"), "walk", walk);
  writeFramesPNG(join(dir, "gallop-frames"), "gallop", gallop);
  console.log(`[${label}] done: gait/walk.gif gait/gallop.gif (+ sheets, frames)`);
}

function paintBG(palette, W, H, S) {
  const bgRGBA = (x, y) => {
    if (y >= S(36)) return [93, 164, 73, 255];
    if (y < S(12)) return [111, 168, 220, 255];
    if (y < S(25)) return [141, 190, 230, 255];
    return [173, 213, 240, 255];
  };
  const buf = makePixelBuffer(W, H, 0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) buf.set(x, y, palette.nearestIndex(bgRGBA(x, y)));
  for (let y = S(2); y <= S(5); y++) for (let x = S(2); x <= S(5); x++) buf.set(x, y, palette.nearestIndex([255, 220, 90, 255]));
  buf.set(S(3), S(3), palette.nearestIndex([255, 240, 170, 255]));
  buf.set(S(4), S(3), palette.nearestIndex([255, 240, 170, 255]));
  buf.set(S(3), S(4), palette.nearestIndex([255, 240, 170, 255]));
  const cloud = (x0, y0, w) => {
    for (let x = x0; x < x0 + w; x++) {
      buf.set(x, y0, palette.nearestIndex([255, 255, 255, 255]));
      buf.set(x, y0 + 1, palette.nearestIndex([255, 255, 255, 255]));
    }
    buf.set(x0, y0, palette.nearestIndex([220, 235, 245, 255]));
    buf.set(x0 + w - 1, y0, palette.nearestIndex([220, 235, 245, 255]));
    for (let x = x0 + 1; x < x0 + w - 1; x++) buf.set(x, y0 + 2, palette.nearestIndex([220, 235, 245, 255]));
  };
  cloud(S(8), S(8), S(8));
  cloud(S(32), S(13), S(10));
  for (let x = 0; x < W; x++) buf.set(x, S(36), palette.nearestIndex([125, 190, 95, 255]));
  let s = 1234567;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = S(37); y < H; y++) for (let x = 0; x < W; x++) if (rnd() < 0.09) buf.set(x, y, palette.nearestIndex([74, 138, 60, 255]));
  return buf;
}
