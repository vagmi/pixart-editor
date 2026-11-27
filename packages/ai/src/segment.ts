// Quadruped leg segmentation: split a pixelized side-view sprite into
// paintable leg tracks + far/near masks + a pivot rig. Pure port of the
// pipeline proven in examples/lib/quadruped.mjs (pug, then cat with zero
// animal-specific tuning) so agents and the studio share one implementation.
// Works on indexed pixels: 0 = transparent, anything else = covered.
import type { BoneDef, SkinBinding, Vec } from "@pixart/rig";

export interface RunRow {
  y: number;
  s: number;
  e: number;
}

export interface LegTrack {
  rows: RunRow[];
  minY: number;
  maxY: number;
  minX: number;
  maxX: number;
  /** Center x of the seed run (side grouping). */
  cx: number;
}

/** Opaque runs of one row as [start, end] inclusive. */
export function rowRuns(indices: Uint8Array, W: number, y: number): [number, number][] {
  const runs: [number, number][] = [];
  let s = -1;
  for (let x = 0; x <= W; x++) {
    const opaque = x < W && indices[y * W + x] !== 0;
    if (opaque && s === -1) s = x;
    if (!opaque && s !== -1) {
      runs.push([s, x - 1]);
      s = -1;
    }
  }
  return runs;
}

interface Active {
  rows: RunRow[];
  fat: boolean;
}

/**
 * Legs = opaque runs that split below the widest row and reach the ground.
 * Each seed run at the split line is tracked downward through overlapping
 * runs; forks start clean rows (merged belly history never pollutes widths),
 * over-wide runs mark the track fat (chest, never a candidate).
 */
export function findLegs(indices: Uint8Array, W: number, H: number): { ySplit: number; legs: LegTrack[] } {
  let max = 0;
  let widest = 0;
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (indices[y * W + x] !== 0) n++;
    if (n > max) {
      max = n;
      widest = y;
    }
  }
  let ySplit = -1;
  for (let y = widest + 1; y < H; y++) {
    if (rowRuns(indices, W, y).length >= 2) {
      ySplit = y;
      break;
    }
  }
  if (ySplit === -1) throw new Error(`no leg split below row ${widest}. Fix: prompt needs separated legs with background gaps.`);

  const MAXW = W * 0.2;
  let active: Active[] = rowRuns(indices, W, ySplit).map(([s, e]) => ({ rows: [{ y: ySplit, s, e }], fat: e - s + 1 > MAXW }));
  const finished: Active[] = [];
  for (let y = ySplit + 1; y < H; y++) {
    const runs = rowRuns(indices, W, y);
    const next: Active[] = [];
    for (const leg of active) {
      const last = leg.rows[leg.rows.length - 1]!;
      const over = runs.filter(([s, e]) => s <= last.e && e >= last.s);
      if (over.length === 0) {
        finished.push(leg);
        continue;
      }
      if (over.length === 1) {
        const [s, e] = over[0]!;
        next.push({ rows: [...leg.rows, { y, s, e }], fat: leg.fat || e - s + 1 > MAXW });
      } else {
        // Keep the parent as a candidate too: when paws touch and separate
        // again near the ground, the parent IS the leg and the forks are
        // stubs (filtered by mass). A belly parent fails the filters.
        finished.push(leg);
        for (const [s, e] of over) next.push({ rows: [{ y, s, e }], fat: e - s + 1 > MAXW });
      }
    }
    active = next;
  }
  finished.push(...active);

  // Pivot overlap: a few rows above each leg's top (belly fur, hidden behind
  // the body at rest) so rotation never samples outside coverage.
  const y0 = Math.max(0, ySplit - Math.round(H * 0.02));
  // Ground = the sprite's own lowest row (models leave varying margins).
  let bottom = 0;
  for (let y = H - 1; y >= 0; y--) {
    if (rowRuns(indices, W, y).length > 0) {
      bottom = y;
      break;
    }
  }
  const groundY = bottom - Math.max(2, Math.round(H * 0.03));
  // A leg track can start on over-wide belly/chest rows at the split line:
  // trim those leading rows (they stay on the body) instead of discarding
  // the whole leg. Tracks that are wide all the way down are chest slabs.
  const medianWidth = (l: Active): number => {
    const ws = l.rows.map((r) => r.e - r.s + 1).sort((a, b) => a - b);
    return ws[Math.floor(ws.length / 2)]!;
  };
  // An overlapping near+far pair is legitimately ~25% of the canvas wide.
  const PAIRW = W * 0.25;
  const trimmed: Active[] = finished
    .map((l) => {
      let i = 0;
      while (i < l.rows.length && l.rows[i]!.e - l.rows[i]!.s + 1 > PAIRW) i++;
      return { ...l, rows: l.rows.slice(i) };
    })
    .filter((l) => l.rows.length > 0);
  return {
    ySplit,
    legs: trimmed
      .filter((l) => {
        const lastY = l.rows[l.rows.length - 1]!.y;
        const n = l.rows.reduce((a, r) => a + (r.e - r.s + 1), 0);
        return medianWidth(l) <= PAIRW && lastY >= groundY && n > W * H * 0.002;
      })
      .map((l) => {
        const top = l.rows[0]!;
        const rows = [...l.rows];
        for (let y = y0; y < top.y; y++) rows.unshift({ y, s: Math.max(0, top.s - 1), e: Math.min(W - 1, top.e + 1) });
        const xs = rows.flatMap((r) => [r.s, r.e]);
        return { rows, minY: y0, maxY: l.rows[l.rows.length - 1]!.y, minX: Math.min(...xs), maxX: Math.max(...xs), cx: (top.s + top.e) / 2 };
      }),
  };
}

/** Head side from top-half mass: more ink on one half = head there. */
export function detectFacingRight(indices: Uint8Array, W: number, H: number): boolean {
  const mass = (x0: number, x1: number): number => {
    let n = 0;
    for (let y = Math.floor(H * 0.17); y < Math.floor(H * 0.58); y++) {
      for (let x = x0; x < x1; x++) if (indices[y * W + x] !== 0) n++;
    }
    return n;
  };
  return mass(Math.floor(W / 2), W) >= mass(0, Math.floor(W / 2));
}

/** Drop fork-converged duplicates (identical run sequences). */
export function dedupeLegs(legs: LegTrack[]): LegTrack[] {
  const seen = new Set<string>();
  return legs.filter((l) => {
    const key = JSON.stringify(l.rows);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function widthOf(l: LegTrack): number {
  return l.maxX - l.minX + 1;
}

function xOverlap(a: LegTrack, b: LegTrack): number {
  return Math.max(0, Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX) + 1);
}

/**
 * Rear/front groups, outermost-first. A second leg joins only as a true
 * near/far pair (heavy x-overlap); a lone leg is shade-split later.
 * Throws Fix: when legs exist on one side only.
 */
export function groupSides(legs: LegTrack[], W: number, facesRight: boolean): { rear: LegTrack[]; front: LegTrack[] } {
  const unique = dedupeLegs(legs);
  const mid = W / 2;
  const pickSide = (cands: LegTrack[], isRear: boolean): LegTrack[] => {
    if (cands.length === 0) return [];
    const out = [...cands].sort((a, b) => {
      if (isRear === facesRight) return a.minX - b.minX;
      return b.maxX - a.maxX;
    });
    const [first, ...rest] = out as [LegTrack, ...LegTrack[]];
    const pair = rest.find((l) => xOverlap(l, first) > 0.4 * Math.min(widthOf(l), widthOf(first)));
    return pair ? [first, pair] : [first];
  };
  const rear = pickSide(unique.filter((c) => (facesRight ? c.cx < mid : c.cx >= mid)), true);
  const front = pickSide(unique.filter((c) => (facesRight ? c.cx >= mid : c.cx < mid)), false);
  if (rear.length === 0 || front.length === 0) {
    throw new Error(`legs only on one side. Fix: prompt needs two visible leg groups.`);
  }
  return { rear, front };
}

export type LuminanceAt = (x: number, y: number) => number | null;

function meanLum(leg: LegTrack, lum: LuminanceAt): number {
  let s = 0;
  let n = 0;
  for (const r of leg.rows) {
    for (let x = r.s; x <= r.e; x++) {
      const v = lum(x, r.y);
      if (v !== null) {
        s += v;
        n++;
      }
    }
  }
  return n === 0 ? 128 : s / n;
}

/**
 * Far/near masks (1 = member) for one side. A true pair splits by darkness
 * (darker = far); a lone leg shade-splits at its median luminance.
 */
export function splitSideMasks(side: LegTrack[], W: number, H: number, lum: LuminanceAt): { far: Uint8Array; near: Uint8Array } {
  const far = new Uint8Array(W * H);
  const near = new Uint8Array(W * H);
  if (side.length >= 2) {
    const ranked = [...side].sort((a, b) => meanLum(a, lum) - meanLum(b, lum));
    const paint = (leg: LegTrack, buf: Uint8Array): void => {
      for (const r of leg.rows) {
        for (let x = r.s; x <= r.e; x++) {
          // Pivot-overlap rows can extend past coverage: only claim opaque
          // pixels (mirrors the script's v !== 0 fill guard).
          if (lum(x, r.y) !== null) buf[r.y * W + x] = 1;
        }
      }
    };
    paint(ranked[0]!, far);
    for (const leg of ranked.slice(1)) paint(leg, near);
  } else {
    const leg = side[0]!;
    const lums: number[] = [];
    for (const r of leg.rows) {
      for (let x = r.s; x <= r.e; x++) {
        const v = lum(x, r.y);
        if (v !== null) lums.push(v);
      }
    }
    lums.sort((a, b) => a - b);
    const median = lums[Math.floor(lums.length / 2)] ?? 128;
    for (const r of leg.rows) {
      for (let x = r.s; x <= r.e; x++) {
        const v = lum(x, r.y);
        if (v === null) continue;
        (v < median ? far : near)[r.y * W + x] = 1;
      }
    }
  }
  return { far, near };
}

export interface QuadrupedSplit {
  /** Leg masks (1 = member). Composite the full sprite as `body` between the
   * far pair (indices 0–1) and the near pair (indices 2–3): far legs sit
   * behind the body, near legs in front. */
  layers: { name: string; mask: Uint8Array }[];
  bones: BoneDef[];
  bindings: SkinBinding[];
  ySplit: number;
  facesRight: boolean;
}

function unionBox(side: LegTrack[]): { x: number; y: number; w: number; h: number } {
  return {
    x: Math.min(...side.map((c) => c.minX)),
    y: Math.min(...side.map((c) => c.minY)),
    w: Math.max(...side.map((c) => c.maxX)) - Math.min(...side.map((c) => c.minX)) + 1,
    h: Math.max(...side.map((c) => c.maxY)) - Math.min(...side.map((c) => c.minY)) + 1,
  };
}

/**
 * Full split: tracks → sides → far/near masks → pivot rig. The body layer is
 * the caller compositing the full sprite unpunched; masks only carve legs.
 * `origin` is the bake origin (offsets are derived relative to it so the
 * geometry holds for any origin, not just top-left).
 */
export function splitQuadruped(
  indices: Uint8Array,
  W: number,
  H: number,
  lum: LuminanceAt,
  origin: Vec = { x: 0, y: 0 },
): QuadrupedSplit {
  if (indices.length !== W * H) throw new Error(`indices size mismatch. Fix: pass W*H indices.`);
  const { ySplit, legs } = findLegs(indices, W, H);
  if (legs.length === 0) throw new Error(`no legs detected. Fix: prompt needs clearly separated legs reaching the ground.`);
  const facesRight = detectFacingRight(indices, W, H);
  const { rear, front } = groupSides(legs, W, facesRight);
  const rearMasks = splitSideMasks(rear, W, H, lum);
  const frontMasks = splitSideMasks(front, W, H, lum);

  const rearBox = unionBox(rear);
  const frontBox = unionBox(front);
  // Pivot inset below the union-box top, in source pixels: matches the
  // script's S(2) = round(2*size/48) for a size x size sprite.
  const bob = Math.max(1, Math.round((2 * H) / 48));
  const hip: Vec = { x: rearBox.x + Math.floor(rearBox.w / 2), y: rearBox.y + bob };
  const shoulder: Vec = { x: frontBox.x + Math.floor(frontBox.w / 2), y: frontBox.y + bob };
  const chest: Vec = { x: Math.floor(W / 2), y: Math.floor(H * 0.54) };

  const bones: BoneDef[] = [
    { id: "torso", parent: null, restAngle: 0, length: 0, offset: { x: chest.x - origin.x, y: chest.y - origin.y }, minAngle: -0.15, maxAngle: 0.15 },
    { id: "legR", parent: "torso", restAngle: 0, length: 0, offset: { x: hip.x - chest.x, y: hip.y - chest.y }, minAngle: -0.4, maxAngle: 0.4 },
    { id: "legF", parent: "torso", restAngle: 0, length: 0, offset: { x: shoulder.x - chest.x, y: shoulder.y - chest.y }, minAngle: -0.4, maxAngle: 0.4 },
  ];
  return {
    ySplit,
    facesRight,
    layers: [
      { name: "legR_far", mask: rearMasks.far },
      { name: "legF_far", mask: frontMasks.far },
      { name: "legR_near", mask: rearMasks.near },
      { name: "legF_near", mask: frontMasks.near },
    ],
    bones,
    bindings: [
      { layer: "legR_far", bone: "legR" },
      { layer: "legR_near", bone: "legR" },
      { layer: "legF_far", bone: "legF" },
      { layer: "legF_near", bone: "legF" },
    ],
  };
}

export interface BipedSplit {
  /** Leg masks (1 = member): `leg_far` composites behind `body`, `leg_near`
   * in front. */
  layers: { name: string; mask: Uint8Array }[];
  /** Pixels to clear from the full sprite to form `body` (leg pixels
   * strictly below the crotch, where legs are separated by background — no
   * seam slit can open there). */
  punch: Uint8Array;
  bones: BoneDef[];
  bindings: SkinBinding[];
  /** First row where the legs are separate. */
  ySplit: number;
  facesRight: boolean;
}

interface UpTrack {
  /** Bottom-up rows. */
  rows: RunRow[];
  mergedAt: number | null;
  mergeRun: string | null;
}

/**
 * Legs of a side-view biped, traced from the ground upward: seed runs on the
 * lowest row band that holds >= 2 runs, follow each up through overlapping
 * runs until two tracks land on the same run (crotch). Arms hanging beside
 * the torso never connect to the ground tracks, so they are ignored.
 */
export function findBipedLegs(indices: Uint8Array, W: number, H: number): { ySplit: number; legs: LegTrack[] } {
  let bottom = -1;
  let top = -1;
  for (let y = 0; y < H; y++) {
    if (rowRuns(indices, W, y).length > 0) {
      if (top === -1) top = y;
      bottom = y;
    }
  }
  if (bottom === -1) throw new Error(`empty sprite. Fix: regenerate — nothing survived background key-out.`);
  const bboxH = bottom - top + 1;
  let seedY = -1;
  for (let y = bottom; y >= bottom - Math.max(2, Math.round(bboxH * 0.3)) && y >= top; y--) {
    if (rowRuns(indices, W, y).length >= 2) {
      seedY = y;
      break;
    }
  }
  if (seedY === -1) throw new Error(`legs touch or overlap near the ground. Fix: choose a walking pose with a visible gap between the legs.`);

  const tracks: UpTrack[] = rowRuns(indices, W, seedY).map(([s, e]) => ({ rows: [{ y: seedY, s, e }], mergedAt: null, mergeRun: null }));
  // Extend seeds downward to the ground first (feet may be a row or two
  // lower than the seed row on one side).
  for (const t of tracks) {
    for (let y = seedY + 1; y <= bottom; y++) {
      const last = t.rows[0]!;
      const over = rowRuns(indices, W, y).filter(([s, e]) => s <= last.e && e >= last.s);
      if (over.length !== 1) break;
      t.rows.unshift({ y, s: over[0]![0], e: over[0]![1] });
    }
  }
  // rows are bottom-up (descending y); the last row is the current top.

  for (let y = seedY - 1; y >= top; y--) {
    const runs = rowRuns(indices, W, y);
    const live = tracks.filter((t) => t.mergedAt === null && t.rows[t.rows.length - 1]!.y === y + 1);
    if (live.length === 0) break;
    const claims = new Map<string, UpTrack[]>();
    const step = new Map<UpTrack, [number, number]>();
    for (const t of live) {
      const last = t.rows[t.rows.length - 1]!;
      const over = runs.filter(([s, e]) => s <= last.e && e >= last.s);
      if (over.length === 0) continue; // track ends (e.g. a weapon tip)
      // Widest overlapping run = the body continuation.
      const run = over.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
      const key = `${run[0]}:${run[1]}`;
      claims.set(key, [...(claims.get(key) ?? []), t]);
      step.set(t, run);
    }
    for (const [key, ts] of claims) {
      if (ts.length >= 2) {
        for (const t of ts) {
          t.mergedAt = y;
          t.mergeRun = key;
        }
      } else {
        const t = ts[0]!;
        const [s, e] = step.get(t)!;
        t.rows.push({ y, s, e });
      }
    }
    if (tracks.some((t) => t.mergedAt !== null)) break;
  }

  const merged = tracks.filter((t) => t.mergedAt !== null);
  if (merged.length < 2) throw new Error(`could not find two legs joining at the hips. Fix: regenerate with legs clearly apart (walking pose).`);
  // Keep the merge group with the most leg pixels, then its two heaviest.
  const groups = new Map<string, UpTrack[]>();
  for (const t of merged) groups.set(t.mergeRun!, [...(groups.get(t.mergeRun!) ?? []), t]);
  const mass = (t: UpTrack): number => t.rows.reduce((a, r) => a + (r.e - r.s + 1), 0);
  const best = [...groups.values()].sort((a, b) => b.reduce((n, t) => n + mass(t), 0) - a.reduce((n, t) => n + mass(t), 0))[0]!;
  const two = [...best].sort((a, b) => mass(b) - mass(a)).slice(0, 2);
  const crotch = two[0]!.mergedAt!;
  const ySplit = crotch + 1;
  const overlap = Math.max(1, Math.round(bboxH * 0.04));
  const [ms, me] = two[0]!.mergeRun!.split(":").map(Number) as [number, number];

  const legs: LegTrack[] = two.map((t) => {
    const down = [...t.rows].sort((a, b) => a.y - b.y);
    const topRun = down[0]!;
    // Pivot overlap: a few hip rows above the split, clipped to the merged
    // run so the rotating leg never samples outside coverage.
    for (let y = ySplit - 1; y >= Math.max(top, ySplit - overlap); y--) {
      down.unshift({ y, s: Math.max(ms, topRun.s - 1), e: Math.min(me, topRun.e + 1) });
    }
    const xs = down.flatMap((r) => [r.s, r.e]);
    return { rows: down, minY: down[0]!.y, maxY: down[down.length - 1]!.y, minX: Math.min(...xs), maxX: Math.max(...xs), cx: (topRun.s + topRun.e) / 2 };
  });
  return { ySplit, legs };
}

/**
 * Full biped split: two legs (far = darker, behind body; near in front),
 * torso root + one hip pivot per leg. Arms stay on the body layer (v1).
 */
export function splitBiped(
  indices: Uint8Array,
  W: number,
  H: number,
  lum: LuminanceAt,
  origin: Vec = { x: 0, y: 0 },
): BipedSplit {
  if (indices.length !== W * H) throw new Error(`indices size mismatch. Fix: pass W*H indices.`);
  const { ySplit, legs } = findBipedLegs(indices, W, H);
  const facesRight = detectFacingRight(indices, W, H);
  const [far, near] = [...legs].sort((a, b) => meanLum(a, lum) - meanLum(b, lum)) as [LegTrack, LegTrack];
  const maskOf = (leg: LegTrack): Uint8Array => {
    const m = new Uint8Array(W * H);
    for (const r of leg.rows) for (let x = r.s; x <= r.e; x++) if (indices[r.y * W + x] !== 0) m[r.y * W + x] = 1;
    return m;
  };
  const farMask = maskOf(far);
  const nearMask = maskOf(near);
  const punch = new Uint8Array(W * H);
  for (let i = ySplit * W; i < W * H; i++) if (farMask[i] || nearMask[i]) punch[i] = 1;

  const hipOf = (leg: LegTrack): Vec => {
    const r = leg.rows.find((row) => row.y >= ySplit) ?? leg.rows[0]!;
    return { x: Math.floor((r.s + r.e) / 2), y: Math.max(0, ySplit - 1) };
  };
  const hipFar = hipOf(far);
  const hipNear = hipOf(near);
  const pelvis: Vec = { x: Math.floor((hipFar.x + hipNear.x) / 2), y: hipFar.y };
  const bones: BoneDef[] = [
    { id: "torso", parent: null, restAngle: 0, length: 0, offset: { x: pelvis.x - origin.x, y: pelvis.y - origin.y }, minAngle: -0.15, maxAngle: 0.15 },
    { id: "legFar", parent: "torso", restAngle: 0, length: 0, offset: { x: hipFar.x - pelvis.x, y: hipFar.y - pelvis.y }, minAngle: -0.6, maxAngle: 0.6 },
    { id: "legNear", parent: "torso", restAngle: 0, length: 0, offset: { x: hipNear.x - pelvis.x, y: hipNear.y - pelvis.y }, minAngle: -0.6, maxAngle: 0.6 },
  ];
  return {
    ySplit,
    facesRight,
    layers: [
      { name: "leg_far", mask: farMask },
      { name: "leg_near", mask: nearMask },
    ],
    punch,
    bones,
    bindings: [
      { layer: "leg_far", bone: "legFar" },
      { layer: "leg_near", bone: "legNear" },
    ],
  };
}
