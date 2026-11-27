import { describe, expect, it } from "vitest";
import { forwardKinematics } from "../src/rig.js";
import { movableChain, solveChainToPose } from "../src/ik.js";
import type { BoneDef } from "../src/rig.js";

const bones: BoneDef[] = [
  { id: "body", parent: null, restAngle: 0, length: 0, minAngle: 0, maxAngle: 0 },
  { id: "upper", parent: "body", restAngle: 0, length: 10, minAngle: -Math.PI, maxAngle: Math.PI },
  { id: "fore", parent: "upper", restAngle: 0, length: 8, minAngle: 0, maxAngle: Math.PI },
  { id: "tip", parent: "fore", restAngle: 0, length: 4, minAngle: -Math.PI, maxAngle: Math.PI },
];

describe("movableChain", () => {
  it("walks up past the pinned root", () => {
    expect(movableChain(bones, "tip")).toEqual(["upper", "fore", "tip"]);
  });

  it("rejects unknown bones and immovable tips with Fix", () => {
    expect(() => movableChain(bones, "nope")).toThrowError(/Fix:/);
    expect(() => movableChain(bones, "body")).toThrowError(/Fix:/);
  });
});

describe("solveChainToPose", () => {
  it("reaches a 2-bone target exactly", () => {
    const out = solveChainToPose(bones, {}, ["upper", "fore"], { x: 10, y: 8 }, { x: 0, y: 0 });
    const fk = forwardKinematics(bones, out, { x: 0, y: 0 });
    expect(Math.hypot(fk["fore"]!.tip.x - 10, fk["fore"]!.tip.y - 8)).toBeLessThan(1.5);
  });

  it("clamps an unreachable target along the reach direction", () => {
    const out = solveChainToPose(bones, {}, ["upper", "fore"], { x: 100, y: 0 }, { x: 0, y: 0 });
    const fk = forwardKinematics(bones, out, { x: 0, y: 0 });
    expect(Math.hypot(fk["fore"]!.tip.x - 18, fk["fore"]!.tip.y)).toBeLessThan(1.5);
  });

  it("respects joint limits", () => {
    const tight: BoneDef[] = [
      { id: "a", parent: null, restAngle: 0, length: 10, minAngle: -0.1, maxAngle: 0.1 },
      { id: "b", parent: "a", restAngle: 0, length: 8, minAngle: -0.1, maxAngle: 0.1 },
    ];
    const out = solveChainToPose(tight, {}, ["a", "b"], { x: 0, y: 18 }, { x: 0, y: 0 });
    expect(Math.abs(out["a"]!)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(out["b"]!)).toBeLessThanOrEqual(0.1);
  });

  it("solves 3-bone chains with FABRIK", () => {
    const out = solveChainToPose(bones, {}, ["upper", "fore", "tip"], { x: 12, y: 6 }, { x: 0, y: 0 });
    const fk = forwardKinematics(bones, out, { x: 0, y: 0 });
    expect(Math.hypot(fk["tip"]!.tip.x - 12, fk["tip"]!.tip.y - 6)).toBeLessThan(2);
  });

  it("keeps unmentioned bones and rejects bad chains with Fix", () => {
    const out = solveChainToPose(bones, { upper: 0.5 }, ["fore", "tip"], { x: 5, y: 5 }, { x: 0, y: 0 });
    expect(out["upper"]).toBe(0.5);
    expect(() => solveChainToPose(bones, {}, [], { x: 0, y: 0 })).toThrowError(/Fix:/);
    expect(() => solveChainToPose(bones, {}, ["body"], { x: 0, y: 0 })).toThrowError(/Fix:/);
    expect(() => solveChainToPose(bones, {}, ["ghost"], { x: 0, y: 0 })).toThrowError(/Fix:/);
  });
});
