import { describe, expect, it } from "vitest";
import {
  detectFacingRight,
  findLegs,
  groupSides,
  rowRuns,
  splitQuadruped,
  splitSideMasks,
} from "../src/segment.js";

/** 20x20 synthetic quadruped: body rows 4–8 full width, head mass right,
// two legs (cols 5–6, cols 13–14) rows 9–18 reaching the ground. */
function quadruped(): { indices: Uint8Array; W: number; H: number } {
  const W = 20;
  const H = 20;
  const indices = new Uint8Array(W * H);
  const fill = (x0: number, x1: number, y0: number, y1: number, v: number): void => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) indices[y * W + x] = v;
  };
  fill(2, 17, 4, 8, 1); // belly
  fill(12, 17, 2, 5, 1); // head mass (right)
  fill(5, 6, 9, 18, 2); // rear leg
  fill(13, 14, 9, 18, 3); // front leg
  return { indices, W, H };
}

describe("rowRuns", () => {
  it("finds opaque runs", () => {
    const { indices, W } = quadruped();
    expect(rowRuns(indices, W, 5)).toEqual([[2, 17]]);
    expect(rowRuns(indices, W, 12)).toEqual([[5, 6], [13, 14]]);
    expect(rowRuns(indices, W, 0)).toEqual([]);
  });
});

describe("findLegs", () => {
  it("tracks two legs to the ground", () => {
    const { indices, W, H } = quadruped();
    const { ySplit, legs } = findLegs(indices, W, H);
    expect(ySplit).toBe(9);
    expect(legs).toHaveLength(2);
    expect(legs.every((l) => l.maxY === 18)).toBe(true);
  });

  it("drops fat chest branches", () => {
    const { indices, W, H } = quadruped();
    // Widen the rear leg into a chest-like slab for rows 9–12.
    for (let y = 9; y <= 12; y++) for (let x = 5; x <= 10; x++) indices[y * W + x] = 2;
    const { legs } = findLegs(indices, W, H);
    expect(legs.every((l) => l.maxX - l.minX + 1 <= W * 0.2)).toBe(true);
  });

  it("throws Fix: with no split", () => {
    const indices = new Uint8Array(10 * 10).fill(1);
    expect(() => findLegs(indices, 10, 10)).toThrowError(/Fix:/);
  });
});

describe("facing + grouping", () => {
  it("detects head side and groups rear/front", () => {
    const { indices, W, H } = quadruped();
    const facesRight = detectFacingRight(indices, W, H);
    expect(facesRight).toBe(true);
    const { legs } = findLegs(indices, W, H);
    const { rear, front } = groupSides(legs, W, facesRight);
    expect(rear).toHaveLength(1);
    expect(front).toHaveLength(1);
    expect(rear[0]!.cx).toBeLessThan(front[0]!.cx);
  });

  it("throws Fix: when one side is empty", () => {
    const W = 20;
    const H = 20;
    const indices = new Uint8Array(W * H);
    for (let y = 4; y <= 8; y++) for (let x = 2; x <= 17; x++) indices[y * W + x] = 1;
    for (let y = 9; y <= 18; y++) for (let x = 5; x <= 6; x++) indices[y * W + x] = 2;
    for (let y = 9; y <= 12; y++) for (let x = 13; x <= 14; x++) indices[y * W + x] = 3;
    const { legs } = findLegs(indices, W, H);
    expect(legs).toHaveLength(1);
    expect(() => groupSides(legs, W, true)).toThrowError(/Fix:/);
  });
});

describe("splitSideMasks", () => {
  it("shade-splits a lone leg at the median", () => {
    const { indices, W, H } = quadruped();
    const { legs } = findLegs(indices, W, H);
    const lum = (x: number, y: number): number | null => {
      const v = indices[y * W + x]!;
      return v === 0 ? null : v * 40;
    };
    const { far, near } = splitSideMasks([legs[0]!], W, H, lum);
    const count = (m: Uint8Array): number => m.reduce((a, b) => a + b, 0);
    // Leg value 2 -> lum 80 everywhere: below median? all equal -> median 80,
    // strict < puts nothing far, everything near.
    expect(count(far)).toBe(0);
    expect(count(near)).toBeGreaterThan(0);
  });
});

describe("splitQuadruped", () => {
  it("returns leg masks + pivot rig end to end", () => {
    const { indices, W, H } = quadruped();
    const lum = (x: number, y: number): number | null => {
      const v = indices[y * W + x]!;
      return v === 0 ? null : 100 + v * 10;
    };
    const split = splitQuadruped(indices, W, H, lum);
    expect(split.facesRight).toBe(true);
    expect(split.layers.map((l) => l.name)).toEqual(["legR_far", "legF_far", "legR_near", "legF_near"]);
    expect(split.bones.map((b) => b.id)).toEqual(["torso", "legR", "legF"]);
    expect(split.bindings).toHaveLength(4);
    const covered = new Uint8Array(W * H);
    for (const l of split.layers) for (let i = 0; i < covered.length; i++) covered[i] ||= l.mask[i]!;
    // Every leg pixel is claimed by exactly one mask.
    for (let i = 0; i < covered.length; i++) {
      const inLegRow = Math.floor(i / W) >= 9 && indices[i] !== 0;
      if (inLegRow) expect(covered[i]).toBe(1);
    }
  });

  it("rejects size mismatches with Fix-worthy errors", () => {
    expect(() => splitQuadruped(new Uint8Array(4), 3, 3, () => 100)).toThrowError(/mismatch/);
  });
});
