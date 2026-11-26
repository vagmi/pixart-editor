// Gaits: slice leg layers from the pug sprite, shade-split far/near for
// occlusion, rig, and bake walk + gallop loops.
// Run from repo root: `node examples/pug/gait.mjs` (reuses out/source.png).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeNanoBananaProvider } from "@pixart/ai/node";
import { pixelize } from "@pixart/ai";
import { makeLayerStack, makePixelBuffer, makePalette, closePinholes } from "@pixart/core";
import { decodePNGNode, encodePNGNode } from "@pixart/io/node";
import { bakeClip, bakePose, makeClip, poseAt } from "@pixart/rig";
import { writeFramesPNG, writeGIF, writeSheet } from "@pixart/export/node";

const OUT = new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const PROMPT =
  "16-bit pixel-art style game sprite of a cute fawn pug dog standing in side view facing right, " +
  "all four paws visible, curled tail, big eyes, centered on a solid flat magenta background (#FF00FF), " +
  "no shadow, no text, square composition";

// 1. Source: cached or generated.
let img;
const sourcePath = join(OUT, "source.png");
if (existsSync(sourcePath)) {
  console.log("using cached source.png");
  img = decodePNGNode(new Uint8Array(readFileSync(sourcePath)));
} else {
  const provider = makeNanoBananaProvider({ model: "nano-banana" });
  console.log("generating pug...");
  img = await provider.generate({ prompt: PROMPT, width: 1024, height: 1024 });
  writeFileSync(sourcePath, Buffer.from(encodePNGNode(img.width, img.height, img.rgba)));
}

// 2. Key out background (seed from corners).
const keyed = new Uint8ClampedArray(img.rgba);
{
  const w = img.width;
  const h = img.height;
  const seed = [0, 0, 0];
  for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) {
    const k = (y * w + x) * 4;
    seed[0] += keyed[k] / 4; seed[1] += keyed[k + 1] / 4; seed[2] += keyed[k + 2] / 4;
  }
  const TOL2 = 60 * 60;
  for (let i = 0; i < keyed.length; i += 4) {
    const dr = keyed[i] - seed[0];
    const dg = keyed[i + 1] - seed[1];
    const db = keyed[i + 2] - seed[2];
    if (dr * dr + dg * dg + db * db < TOL2) {
      keyed[i] = 0; keyed[i + 1] = 0; keyed[i + 2] = 0; keyed[i + 3] = 0;
    }
  }
}

// 3. Pixelize. Clean mode snaps alpha to binary, compacts the palette, and
// guarantees index 0 is the only transparent value (bake's clear index).
const px = pixelize(keyed, img.width, img.height, { outW: 48, outH: 48, mode: "clean", maxColors: 16 });
console.log(`pixelized: ${px.width}x${px.height}, palette: ${px.palette.length}`);
const palette = makePalette(px.palette);
const W = px.width;
const H = px.height;

// Painted backdrop (static layers, composited under the pug). Colors are
// appended to the project palette so baked frames index them exactly.
{
  const SKY = [[111, 168, 220, 255], [141, 190, 230, 255], [173, 213, 240, 255]];
  for (const c of [...SKY, [255, 255, 255, 255], [220, 235, 245, 255], [255, 220, 90, 255], [125, 190, 95, 255], [93, 164, 73, 255], [74, 138, 60, 255]]) palette.add(c);
}
const bgRGBA = (x, y) => {
  if (y >= 36) return [93, 164, 73, 255]; // ground base (lip + speckles below)
  if (y < 12) return [111, 168, 220, 255];
  if (y < 25) return [141, 190, 230, 255];
  return [173, 213, 240, 255];
};
const paintBG = () => {
  const buf = makePixelBuffer(W, H, 0);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      buf.set(x, y, palette.nearestIndex(bgRGBA(x, y)));
    }
  }
  // sun top-left
  for (let y = 2; y <= 5; y++) for (let x = 2; x <= 5; x++) buf.set(x, y, palette.nearestIndex([255, 220, 90, 255]));
  buf.set(3, 3, palette.nearestIndex([255, 240, 170, 255]));
  buf.set(4, 3, palette.nearestIndex([255, 240, 170, 255]));
  buf.set(3, 4, palette.nearestIndex([255, 240, 170, 255]));
  // clouds: two flat blobs with shaded underbellies
  const cloud = (x0, y0, w) => {
    for (let x = x0; x < x0 + w; x++) {
      buf.set(x, y0, palette.nearestIndex([255, 255, 255, 255]));
      buf.set(x, y0 + 1, palette.nearestIndex([255, 255, 255, 255]));
    }
    buf.set(x0, y0, palette.nearestIndex([220, 235, 245, 255]));
    buf.set(x0 + w - 1, y0, palette.nearestIndex([220, 235, 245, 255]));
    for (let x = x0 + 1; x < x0 + w - 1; x++) buf.set(x, y0 + 2, palette.nearestIndex([220, 235, 245, 255]));
  };
  cloud(8, 8, 8);
  cloud(32, 13, 10);
  // grass lip + seeded speckles
  for (let x = 0; x < W; x++) buf.set(x, 36, palette.nearestIndex([125, 190, 95, 255]));
  let s = 1234567;
  const rnd = () => (s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let y = 37; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (rnd() < 0.09) buf.set(x, y, palette.nearestIndex([74, 138, 60, 255]));
    }
  }
  return buf;
};
// 4. Leg blocks. The model doesn't always honor "facing right", so detect the
// head side (top-half mass) and mirror the cut lines if it faces left.
// Each block is shade-split: darker half = far-side leg (behind body).
const mass = (x0, x1) => {
  let n = 0;
  for (let y = 8; y < 28; y++) for (let x = x0; x < x1; x++) if (px.indices[y * W + x] !== 0) n++;
  return n;
};
const facesRight = mass(24, 48) >= mass(0, 24);
console.log(`faces ${facesRight ? "right" : "left"}`);
const mx = (x) => (facesRight ? x : W - 1 - x);
const block = (x, y, w, h) => ({ x: Math.min(mx(x), mx(x + w - 1)), y, w, h });
// Leg blocks start at y28, just below the belly/tail overlap: everything
// above stays body, so the tail can never be sliced into a leg layer and
// detach. Pivots sit 1px into the block; the seam hides in solid belly fur
// where both sides barely move.
// Leg coverage starts 2px above the pivot (rows hidden behind the body);
// the punched hole starts AT the pivot row. Rotating about the pivot then
// always maps hole pixels into solid leg, so no slit opens at the seam.
const REAR = block(10, 27, 10, 20);
const FRONT = block(28, 27, 10, 20);
const REAR_HOLE = block(10, 29, 10, 17);
const FRONT_HOLE = block(28, 29, 10, 17);
const HIP = { x: mx(15), y: 29 };
const SHOULDER = { x: mx(32), y: 29 };
const CHEST = { x: 24, y: 26 };

function luminanceAt(idx, x, y) {
  const [r, g, b] = palette.get(idx[y * W + x]);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function splitBlock(rect) {
  const lums = [];
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const v = px.indices[y * W + x];
      if (v !== 0) lums.push(luminanceAt(px.indices, x, y));
    }
  }
  lums.sort((a, b) => a - b);
  const median = lums[Math.floor(lums.length / 2)] ?? 128;
  const far = makePixelBuffer(W, H, 0);
  const near = makePixelBuffer(W, H, 0);
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const v = px.indices[y * W + x];
      if (v === 0) continue;
      (luminanceAt(px.indices, x, y) < median ? far : near).set(x, y, v);
    }
  }
  return { far, near };
}

const rear = splitBlock(REAR);
const front = splitBlock(FRONT);

const stack = makeLayerStack(W, H, palette);
const addBuf = (name, buf) => {
  const l = stack.addLayer(name);
  l.buffer.data.set(buf.data);
  return l;
};
addBuf("bg", paintBG());
addBuf("legR_far", rear.far);
addBuf("legF_far", front.far);
addBuf("body", (() => {
  const b = makePixelBuffer(W, H, 0);
  b.data.set(px.indices);
  // Punch leg-shaped holes: leg pixels live only in the leg layers behind.
  // The hole starts at the pivot row while leg coverage extends 2px above
  // it, so rotation never opens a slit at the seam.
  for (const r of [REAR_HOLE, FRONT_HOLE]) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (b.get(x, y) !== 0) b.set(x, y, 0);
      }
    }
  }
  return b;
})());
addBuf("legR_near", rear.near);
addBuf("legF_near", front.near);

// 5. Rig: torso pitches about the chest; legs swing about hip/shoulder.
// Offsets are static; bob rides along via the per-frame origin.
const bones = [
  { id: "torso", parent: null, restAngle: 0, length: 0, offset: { ...CHEST }, minAngle: -0.15, maxAngle: 0.15 },
  { id: "legR", parent: "torso", restAngle: 0, length: 0, offset: { x: HIP.x - CHEST.x, y: HIP.y - CHEST.y }, minAngle: -0.4, maxAngle: 0.4 },
  { id: "legF", parent: "torso", restAngle: 0, length: 0, offset: { x: SHOULDER.x - CHEST.x, y: SHOULDER.y - CHEST.y }, minAngle: -0.4, maxAngle: 0.4 },
];
const bindings = [
  { layer: "legR_far", bone: "legR" },
  { layer: "legR_near", bone: "legR" },
  { layer: "body", bone: "torso" },
  { layer: "legF_far", bone: "legF" },
  { layer: "legF_near", bone: "legF" },
];

const bakeFrames = (clip, origins) =>
  bakeClip(clip).map((pose, i) => {
    const flat = bakePose(stack, bones, {}, pose, bindings, origins[i]);
    closePinholes(flat);
    return { name: `f${i}`, rgba: flat.toRGBA(palette), w: flat.width, h: flat.height };
  });

// Walk: lateral pair alternation + 2x body bob.
const N = 8;
const walkPoses = [];
const walkOrigins = [];
for (let i = 0; i < N; i++) {
  const t = (2 * Math.PI * i) / N;
  walkPoses.push({ torso: 0.03 * Math.sin(t + Math.PI / 2), legF: 0.16 * Math.sin(t), legR: 0.16 * Math.sin(t + Math.PI) });
  walkOrigins.push({ x: 0, y: -Math.round((Math.sin(2 * t) + 1) / 2) });
}
const walkClip = makeClip(8, walkPoses);

// Gallop: big synchronized sweep, rear phase-lagged, pitch + flight bob.
const gallopPoses = [];
const gallopOrigins = [];
const flight = [0, -1, -2, -3, -2, -1, 0, 0];
for (let i = 0; i < N; i++) {
  const t = (2 * Math.PI * i) / N;
  gallopPoses.push({ torso: 0.1 * Math.sin(t - 0.7), legF: 0.3 * Math.sin(t), legR: 0.3 * Math.sin(t - 1.4) });
  gallopOrigins.push({ x: 0, y: flight[i] });
}
const gallopClip = makeClip(12, gallopPoses);

const walk = bakeFrames(walkClip, walkOrigins);
const gallop = bakeFrames(gallopClip, gallopOrigins);

// 6. Export.
const dir = join(OUT, "gait");
writeGIF(dir, "walk.gif", walk.map((f) => ({ rgba: f.rgba, delayCs: 12 })), {
  width: W, height: H, palette: palette.colors(), loop: 0,
});
writeGIF(dir, "gallop.gif", gallop.map((f) => ({ rgba: f.rgba, delayCs: 8 })), {
  width: W, height: H, palette: palette.colors(), loop: 0,
});
writeSheet(join(dir, "walk-sheet"), walk, 4);
writeSheet(join(dir, "gallop-sheet"), gallop, 4);
writeFramesPNG(join(dir, "walk-frames"), "walk", walk);
writeFramesPNG(join(dir, "gallop-frames"), "gallop", gallop);
console.log("done: gait/walk.gif gait/gallop.gif (+ sheets, frames)");
