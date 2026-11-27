import { describe, expect, it } from "vitest";
import { makeClip } from "@pixart/rig";
import { bakeAnimation, rigPixelized } from "../src/build.js";
import { findBipedLegs, splitBiped } from "../src/segment.js";
import type { Pixelized } from "../src/pixelize.js";

/** 24x24 side-view biped: head 9–14 x 1–5, torso 8–15 x 6–13 with arms
 * hanging beside it (cols 6 and 17, rows 7–12), legs cols 9–10 (dark, far)
 * and 13–14 (light, near) rows 14–22. */
function biped(): Pixelized {
  const W = 24, H = 24;
  const indices = new Uint8Array(W * H);
  const fill = (x0: number, x1: number, y0: number, y1: number, v: number): void => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) indices[y * W + x] = v;
  };
  fill(10, 15, 1, 5, 1); // head (right-heavy)
  fill(8, 15, 6, 13, 1); // torso
  fill(6, 6, 7, 12, 1); // arm (separate run beside torso)
  fill(17, 17, 7, 12, 1); // arm
  fill(9, 10, 14, 22, 2); // far leg (dark)
  fill(13, 14, 14, 22, 3); // near leg (light)
  return { width: W, height: H, indices, palette: [[0, 0, 0, 0], [200, 150, 100, 255], [40, 40, 40, 255], [230, 230, 230, 255]] };
}

const lum = (px: Pixelized) => (x: number, y: number): number | null => {
  const v = px.indices[y * px.width + x]!;
  if (v === 0) return null;
  const [r, g, b] = px.palette[v]!;
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

describe("findBipedLegs", () => {
  it("traces two legs up to the crotch, ignoring arms", () => {
    const px = biped();
    const { ySplit, legs } = findBipedLegs(px.indices, px.width, px.height);
    expect(ySplit).toBe(14);
    expect(legs).toHaveLength(2);
    expect(legs.every((l) => l.maxY === 22)).toBe(true);
    // No leg reaches out to an arm column.
    expect(legs.every((l) => l.minX >= 8 && l.maxX <= 15)).toBe(true);
  });
  it("throws Fix: when the legs are fused", () => {
    const px = biped();
    for (let y = 14; y <= 22; y++) for (let x = 9; x <= 14; x++) px.indices[y * 24 + x] = 2;
    expect(() => findBipedLegs(px.indices, 24, 24)).toThrowError(/Fix:/);
  });
});

describe("splitBiped", () => {
  it("assigns far = darker leg, punches only below the crotch", () => {
    const px = biped();
    const s = splitBiped(px.indices, 24, 24, lum(px));
    const far = s.layers.find((l) => l.name === "leg_far")!.mask;
    const near = s.layers.find((l) => l.name === "leg_near")!.mask;
    expect(far[20 * 24 + 9]).toBe(1);
    expect(near[20 * 24 + 13]).toBe(1);
    expect(far[20 * 24 + 13]).toBe(0);
    for (let i = 0; i < 14 * 24; i++) expect(s.punch[i]).toBe(0);
    expect(s.punch[20 * 24 + 9]).toBe(1);
    expect(s.bones.map((b) => b.id)).toEqual(["torso", "legFar", "legNear"]);
    expect(s.facesRight).toBe(true);
  });
});

describe("rigPixelized", () => {
  it("builds a rigged humanoid with idle + walk", () => {
    const c = rigPixelized(biped(), { kind: "humanoid", size: 24 });
    expect(c.warnings).toEqual([]);
    expect(c.layers.map((l) => l.name)).toEqual(["leg_far", "body", "leg_near"]);
    expect(Object.keys(c.anims)).toEqual(["idle", "walk"]);
    const frames = bakeAnimation(c, c.anims["walk"]!);
    expect(frames).toHaveLength(8);
    // Swinging legs must change pixels between frames.
    expect(Buffer.from(frames[0]!).equals(Buffer.from(frames[2]!))).toBe(false);
  });
  it("degrades to idle-only with a warning when the split fails", () => {
    const px = biped();
    for (let y = 14; y <= 22; y++) for (let x = 9; x <= 14; x++) px.indices[y * 24 + x] = 2;
    const c = rigPixelized(px, { kind: "humanoid", size: 24 });
    expect(c.rig).toBeNull();
    expect(c.layers.map((l) => l.name)).toEqual(["body"]);
    expect(Object.keys(c.anims)).toEqual(["idle"]);
    expect(c.warnings[0]).toMatch(/idle only.*Fix:/);
  });
});

describe("clip offsets", () => {
  it("translates baked frames (the origin trick did not)", () => {
    const c = rigPixelized(biped(), { kind: "humanoid", size: 24 });
    const still = makeClip(1, [{}, {}], true, [{ x: 0, y: 0 }, { x: 0, y: -2 }]);
    const [a, b] = bakeAnimation(c, still);
    // Top of the head (row 1) moves up to row -1 → row 1 shows what was row 3.
    const alphaAt = (f: Uint8ClampedArray, x: number, y: number): number => f[(y * 24 + x) * 4 + 3]!;
    expect(alphaAt(a!, 12, 22)).toBe(0); // leg gap at x12
    expect(alphaAt(a!, 9, 22)).toBe(255);
    expect(alphaAt(b!, 9, 22)).toBe(0); // feet lifted 2px
    expect(alphaAt(b!, 9, 20)).toBe(255);
  });
  it("rejects mismatched offsets", () => {
    expect(() => makeClip(8, [{}, {}], true, [{ x: 0, y: 0 }])).toThrowError(/Fix:/);
  });
});
