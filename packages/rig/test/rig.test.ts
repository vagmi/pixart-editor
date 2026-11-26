import { describe, it, expect } from "vitest";
import type { BoneDef } from "../src/index.js";
import { forwardKinematics, solveFABRIK, solveTwoBone, makeClip, poseAt } from "../src/index.js";

const ARM: BoneDef[] = [
  { id: "upper", parent: null, restAngle: 0, length: 10, minAngle: -Math.PI, maxAngle: Math.PI },
  { id: "fore", parent: "upper", restAngle: 0, length: 8, minAngle: -Math.PI, maxAngle: Math.PI },
  { id: "hand", parent: "fore", restAngle: 0, length: 4, minAngle: -Math.PI, maxAngle: Math.PI },
];

describe("forward kinematics", () => {
  it("extends along +x at rest", () => {
    const fk = forwardKinematics(ARM, {});
    expect(fk["upper"]!.tip).toEqual({ x: 10, y: 0 });
    expect(fk["hand"]!.tip.x).toBeCloseTo(22);
  });

  it("rotates clockwise with positive angle (y-down)", () => {
    const fk = forwardKinematics(ARM, { upper: Math.PI / 2 });
    expect(fk["upper"]!.tip.x).toBeCloseTo(0);
    expect(fk["upper"]!.tip.y).toBeCloseTo(10);
  });

  it("clamps deltas to joint limits", () => {
    const bones: BoneDef[] = [{ id: "b", parent: null, restAngle: 0, length: 5, minAngle: -0.5, maxAngle: 0.5 }];
    const fk = forwardKinematics(bones, { b: 10 });
    expect(fk["b"]!.angle).toBeCloseTo(0.5);
  });

  it("offsets sibling bases from the parent tip", () => {
    const bones: BoneDef[] = [
      { id: "root", parent: null, restAngle: 0, length: 0, minAngle: -1, maxAngle: 1 },
      { id: "a", parent: "root", restAngle: 0, length: 4, offset: { x: 10, y: 0 }, minAngle: -1, maxAngle: 1 },
      { id: "b", parent: "root", restAngle: 0, length: 4, offset: { x: 0, y: 6 }, minAngle: -1, maxAngle: 1 },
    ];
    const fk = forwardKinematics(bones, {}, { x: 5, y: 5 });
    expect(fk["a"]!.base).toEqual({ x: 15, y: 5 });
    expect(fk["b"]!.base).toEqual({ x: 5, y: 11 });
  });
});

describe("FABRIK", () => {
  it("converges on a reachable target", () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 18, y: 0 }, { x: 22, y: 0 }];
    const out = solveFABRIK(pts, [10, 8, 4], { x: 12, y: 9 });
    const tip = out[out.length - 1]!;
    expect(Math.hypot(tip.x - 12, tip.y - 9)).toBeLessThanOrEqual(0.5);
    expect(out[0]).toEqual({ x: 0, y: 0 }); // base pinned
  });

  it("stretches toward unreachable targets", () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 18, y: 0 }];
    const out = solveFABRIK(pts, [10, 8], { x: 100, y: 0 });
    const tip = out[out.length - 1]!;
    expect(tip.x).toBeCloseTo(18);
    expect(tip.y).toBeCloseTo(0);
  });

  it("snap gives integer joints", () => {
    const pts = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 18, y: 0 }];
    const out = solveFABRIK(pts, [10, 8], { x: 12, y: 7 }, { snap: true });
    for (const p of out) {
      expect(Number.isInteger(p.x)).toBe(true);
      expect(Number.isInteger(p.y)).toBe(true);
    }
  });
});

describe("two-bone", () => {
  it("reaches the target and reports reachable", () => {
    const s = solveTwoBone({ x: 0, y: 0 }, 10, 8, { x: 12, y: 5 });
    expect(s.reachable).toBe(true);
    expect(Math.hypot(s.tip.x - 12, s.tip.y - 5)).toBeLessThan(1e-6);
  });

  it("clamps beyond reach", () => {
    const s = solveTwoBone({ x: 0, y: 0 }, 10, 8, { x: 100, y: 0 });
    expect(s.reachable).toBe(false);
    expect(s.tip.x).toBeCloseTo(18);
  });
});

describe("clip sampler", () => {
  it("steps through frames and loops", () => {
    const clip = makeClip(2, [{ upper: 0 }, { upper: 1 }]);
    expect(poseAt(clip, 0)).toEqual({ upper: 0 });
    expect(poseAt(clip, 0.5)).toEqual({ upper: 1 });
    expect(poseAt(clip, 1.0)).toEqual({ upper: 0 }); // looped
  });

  it("clamps when loop is false", () => {
    const clip = makeClip(2, [{ upper: 0 }, { upper: 1 }], false);
    expect(poseAt(clip, 99)).toEqual({ upper: 1 });
    expect(poseAt(clip, -5)).toEqual({ upper: 0 });
  });
});
