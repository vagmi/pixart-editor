// Generic quadruped gait pipeline: generate -> pixelize -> outline -> auto
// leg detection (run-tracked columns that split below the belly) -> rig ->
// walk + gallop -> export. No per-animal constants; head side from top-half
// mass. Used by examples/*/gait.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeNanoBananaProvider } from "@pixart/ai/node";
import { pixelize, addOutline } from "@pixart/ai";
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

function rowRuns(indices, W, y) {
  const runs = [];
  let s = -1;
  for (let x = 0; x <= W; x++) {
    const o = x < W && indices[y * W + x] !== 0;
    if (o && s === -1) s = x;
    if (!o && s !== -1) { runs.push([s, x - 1]); s = -1; }
  }
  return runs;
}

/**
 * Legs = opaque runs that split below the widest row and reach the ground.
 * Each seed run at the split line is tracked downward through overlapping
 * runs; wide structures (chest, head) fail the width filter. Returns leg
 * masks with pixel lists — no fixed rects, works for any side-view
 * quadruped whose legs separate below the belly.
 */
function findLegs(indices, W, H, palette) {
  let max = 0, widest = 0;
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (indices[y * W + x] !== 0) n++;
    if (n > max) { max = n; widest = y; }
  }
  let ySplit = -1;
  for (let y = widest + 1; y < H; y++) {
    if (rowRuns(indices, W, y).length >= 2) { ySplit = y; break; }
  }
  if (ySplit === -1) throw new Error(`no leg split below row ${widest}. Fix: prompt needs separated legs with background gaps.`);
  // Track seed runs downward; a leg that overlaps several disjoint runs
  // forks (leg and chest part ways), a leg hitting an over-wide run is
  // marked fat (chest, never a candidate). Fresh forks start clean rows so
  // merged belly history never pollutes leg widths.
  const MAXW = W * 0.2;
  let active = rowRuns(indices, W, ySplit).map(([s, e]) => ({ rows: [{ y: ySplit, s, e }], fat: e - s + 1 > MAXW }));
  const finished = [];
  for (let y = ySplit + 1; y < H; y++) {
    const runs = rowRuns(indices, W, y);
    const next = [];
    for (const leg of active) {
      const last = leg.rows[leg.rows.length - 1];
      const over = runs.filter(([s, e]) => s <= last.e && e >= last.s);
      if (over.length === 0) { finished.push(leg); continue; }
      if (over.length === 1) {
        const [s, e] = over[0];
        next.push({ rows: [...leg.rows, { y, s, e }], fat: leg.fat || e - s + 1 > MAXW });
      } else {
        for (const [s, e] of over) next.push({ rows: [{ y, s, e }], fat: e - s + 1 > MAXW });
      }
    }
    active = next;
  }
  finished.push(...active);
  // Pivot overlap: a few rows above each leg's top (belly fur, hidden behind
  // the body at rest) so rotation never samples outside coverage.
  const y0 = Math.max(0, ySplit - Math.round(H * 0.02));
  return {
    ySplit,
    legs: finished
      .filter((l) => {
        const lastY = l.rows[l.rows.length - 1].y;
        const n = l.rows.reduce((a, r) => a + (r.e - r.s + 1), 0);
        return !l.fat && lastY >= H * 0.78 && n > W * H * 0.002;
      })
      .map((l) => {
        const top = l.rows[0];
        const rows = [...l.rows];
        for (let y = y0; y < top.y; y++) rows.unshift({ y, s: Math.max(0, top.s - 1), e: Math.min(W - 1, top.e + 1) });
        const xs = rows.flatMap((r) => [r.s, r.e]);
        return { rows, minY: y0, maxY: l.rows[l.rows.length - 1].y, minX: Math.min(...xs), maxX: Math.max(...xs), cx: (top.s + top.e) / 2 };
      }),
  };
}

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

  // Head side from top-half mass; rear = opposite.
  const mass = (x0, x1) => {
    let n = 0;
    for (let y = Math.floor(H * 0.17); y < Math.floor(H * 0.58); y++) for (let x = x0; x < x1; x++) if (px.indices[y * W + x] !== 0) n++;
    return n;
  };
  const facesRight = mass(Math.floor(W / 2), W) >= mass(0, Math.floor(W / 2));
  console.log(`[${label}] faces ${facesRight ? "right" : "left"}`);

  // Legs: run-tracked columns that split below the belly and reach ground.
  // Grouped by side (rear = away from head); up to 2 per side, darker = far.
  const { ySplit, legs } = findLegs(px.indices, W, H, palette);
  if (legs.length === 0) throw new Error(`[${label}] no legs detected. Fix: prompt needs clearly separated legs reaching the ground.`);
  // Dedupe: forks can converge on identical run sequences.
  const seen = new Set();
  const unique = legs.filter((l) => {
    const key = JSON.stringify(l.rows);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const mid = W / 2;
  const widthOf = (l) => l.maxX - l.minX + 1;
  const xOverlap = (a, b) => Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + 1);
  // Outermost first (anatomical legs over central chest fragments); a second
  // leg joins only as a true near/far pair (heavy x-overlap), else shade-split.
  const pickSide = (cands, isRear) => {
    if (cands.length === 0) return [];
    const out = [...cands].sort((a, b) => {
      if (isRear === facesRight) return a.minX - b.minX;
      return b.maxX - a.maxX;
    });
    // Outermost wins: rear on the tail side, front on the head side.
    const [first, ...rest] = out;
    const pair = rest.find((l) => xOverlap(l, first) > 0.4 * Math.min(widthOf(l), widthOf(first)));
    return pair ? [first, pair] : [first];
  };
  const rearSide = pickSide(unique.filter((c) => (facesRight ? c.cx < mid : c.cx >= mid)), true);
  const frontSide = pickSide(unique.filter((c) => (facesRight ? c.cx >= mid : c.cx < mid)), false);
  if (rearSide.length === 0 || frontSide.length === 0) {
    throw new Error(`[${label}] legs only on one side. Fix: prompt needs two visible leg groups.`);
  }
  console.log(`[${label}] split row ${ySplit}, legs rear=${rearSide.length} front=${frontSide.length}`);
  for (const l of [...rearSide, ...frontSide]) console.log(`  leg x${l.minX}-${l.maxX} y${l.minY}-${l.maxY} cx=${l.cx.toFixed(0)} rows=${l.rows.length} first=${JSON.stringify(l.rows.slice(0, 3))}`);

  const legLuminance = (leg) => {
    let s = 0, n = 0;
    for (const r of leg.rows) for (let x = r.s; x <= r.e; x++) {
      const v = px.indices[r.y * W + x];
      if (v === 0) continue;
      const [rr, gg, bb] = palette.get(v);
      s += 0.299 * rr + 0.587 * gg + 0.114 * bb;
      n++;
    }
    return n === 0 ? 128 : s / n;
  };
  const legMedian = (leg) => {
    const lums = [];
    for (const r of leg.rows) for (let x = r.s; x <= r.e; x++) {
      const v = px.indices[r.y * W + x];
      if (v === 0) continue;
      const [rr, gg, bb] = palette.get(v);
      lums.push(0.299 * rr + 0.587 * gg + 0.114 * bb);
    }
    lums.sort((a, b) => a - b);
    return lums[Math.floor(lums.length / 2)] ?? 128;
  };
  const fillFrom = (buf, leg, take) => {
    for (const r of leg.rows) for (let x = r.s; x <= r.e; x++) {
      const v = px.indices[r.y * W + x];
      if (v !== 0 && take(v)) buf.set(x, r.y, v);
    }
  };
  const toBuffers = (side) => {
    const far = makePixelBuffer(W, H, 0), near = makePixelBuffer(W, H, 0);
    if (side.length >= 2) {
      const ranked = [...side].sort((a, b) => legLuminance(a) - legLuminance(b));
      fillFrom(far, ranked[0], () => true);
      for (const leg of ranked.slice(1)) fillFrom(near, leg, () => true);
    } else {
      const median = legMedian(side[0]);
      fillFrom(far, side[0], (v) => {
        const [r, g, b] = palette.get(v);
        return 0.299 * r + 0.587 * g + 0.114 * b < median;
      });
      fillFrom(near, side[0], (v) => {
        const [r, g, b] = palette.get(v);
        return 0.299 * r + 0.587 * g + 0.114 * b >= median;
      });
    }
    return { far, near };
  };
  const unionBox = (side) => ({
    x: Math.min(...side.map((c) => c.minX)),
    y: Math.min(...side.map((c) => c.minY)),
    w: Math.max(...side.map((c) => c.maxX)) - Math.min(...side.map((c) => c.minX)) + 1,
    h: Math.max(...side.map((c) => c.maxY)) - Math.min(...side.map((c) => c.minY)) + 1,
  });
  const rear = toBuffers(rearSide), front = toBuffers(frontSide);
  const rearBox = unionBox(rearSide), frontBox = unionBox(frontSide);
  const HIP = { x: rearBox.x + Math.floor(rearBox.w / 2), y: rearBox.y + S(2) };
  const SHOULDER = { x: frontBox.x + Math.floor(frontBox.w / 2), y: frontBox.y + S(2) };
  const CHEST = { x: Math.floor(W / 2), y: Math.floor(H * 0.54) };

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
  addBuf("legR_far", rear.far);
  addBuf("legF_far", front.far);
  addBuf("body", (() => {
    const b = makePixelBuffer(W, H, 0);
    b.data.set(px.indices);
    return b;
  })());
  addBuf("legR_near", rear.near);
  addBuf("legF_near", front.near);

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
