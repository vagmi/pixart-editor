// IK solvers. v0.1: unconstrained FABRIK for n-bone chains + analytic
// 2-bone with limit clamping. Joint-limited FABRIK is a later slice —
// callers clamp via clampDelta after converting positions back to angles.
import type { Vec } from "./rig.js";

export interface SolveOptions {
  tolerance?: number;
  maxIters?: number;
  /** Round joints to integers (avoids pixel shimmer). */
  snap?: boolean;
}

function dist(a: Vec, b: Vec): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * FABRIK on a joint chain. points[0] is pinned at the chain base;
 * lengths[i] is the segment from points[i] to points[i+1].
 * Returns new joint positions (same length as input).
 */
export function solveFABRIK(points: Vec[], lengths: number[], target: Vec, opts: SolveOptions = {}): Vec[] {
  const { tolerance = 0.5, maxIters = 32, snap = false } = opts;
  if (points.length !== lengths.length + 1) throw new Error(`points/lengths mismatch. Fix: lengths must have one fewer entry than points.`);
  const pts = points.map((p) => ({ ...p }));
  const base = { ...pts[0] };
  const total = lengths.reduce((a, b) => a + b, 0);

  if (dist(base, target) >= total) {
    for (let i = 0; i < lengths.length; i++) {
      const d = dist(pts[i], target) || 1;
      const t = lengths[i] / d;
      pts[i + 1] = { x: pts[i].x + (target.x - pts[i].x) * t, y: pts[i].y + (target.y - pts[i].y) * t };
    }
  } else {
    for (let iter = 0; iter < maxIters; iter++) {
      pts[pts.length - 1] = { ...target }; // forward
      for (let i = pts.length - 2; i >= 0; i--) {
        const d = dist(pts[i], pts[i + 1]) || 1;
        const t = lengths[i] / d;
        pts[i] = { x: pts[i + 1].x + (pts[i].x - pts[i + 1].x) * t, y: pts[i + 1].y + (pts[i].y - pts[i + 1].y) * t };
      }
      pts[0] = { ...base }; // backward
      for (let i = 0; i < lengths.length; i++) {
        const d = dist(pts[i], pts[i + 1]) || 1;
        const t = lengths[i] / d;
        pts[i + 1] = { x: pts[i].x + (pts[i + 1].x - pts[i].x) * t, y: pts[i].y + (pts[i + 1].y - pts[i].y) * t };
      }
      if (dist(pts[pts.length - 1], target) <= tolerance) break;
    }
  }
  if (snap) for (const p of pts) {
    p.x = Math.round(p.x);
    p.y = Math.round(p.y);
  }
  return pts;
}

export interface TwoBoneSolution {
  /** Absolute angles (radians) for bone1, bone2. */
  angles: [number, number];
  /** Tip position actually reached. */
  tip: Vec;
  reachable: boolean;
}

/** Analytic 2-bone IK. Clamps to reach; elbow-down (clockwise) default. */
export function solveTwoBone(base: Vec, l1: number, l2: number, target: Vec, elbowUp = false): TwoBoneSolution {
  const toTarget = Math.hypot(target.x - base.x, target.y - base.y) || 1e-6;
  const clamped = Math.min(toTarget, l1 + l2);
  const reachable = toTarget <= l1 + l2;
  const dir = Math.atan2(target.y - base.y, target.x - base.x);
  const cosElbow = Math.max(-1, Math.min(1, (l1 * l1 + l2 * l2 - clamped * clamped) / (2 * l1 * l2)));
  const elbow = Math.acos(cosElbow);
  const cosShoulder = Math.max(-1, Math.min(1, (l1 * l1 + clamped * clamped - l2 * l2) / (2 * l1 * clamped)));
  const shoulder = Math.acos(cosShoulder);
  const s = elbowUp ? 1 : -1;
  const a1 = dir + s * shoulder;
  const a2 = a1 + (elbowUp ? -(Math.PI - elbow) : Math.PI - elbow);
  const tip = { x: base.x + Math.cos(dir) * clamped, y: base.y + Math.sin(dir) * clamped };
  return { angles: [a1, a2], tip, reachable };
}
