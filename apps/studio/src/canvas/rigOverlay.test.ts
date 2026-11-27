import { describe, expect, it } from "vitest";
import { forwardKinematics } from "@pixart/rig";
import type { BoneDef } from "@pixart/rig";
import { drawRigOverlay, hitBoneJoint } from "./rigOverlay.js";

const bones: BoneDef[] = [
  { id: "body", parent: null, restAngle: 0, length: 0, minAngle: 0, maxAngle: 0 },
  { id: "upper", parent: "body", restAngle: 0, length: 10, minAngle: -3, maxAngle: 3 },
  { id: "fore", parent: "upper", restAngle: 0, length: 8, minAngle: 0, maxAngle: 3 },
];

describe("hitBoneJoint", () => {
  const fk = forwardKinematics(bones, {}, { x: 0, y: 0 });
  const order = bones.map((b) => b.id);

  it("hits the tip within tolerance", () => {
    expect(hitBoneJoint(fk, order, 10.2, 0.3, 1)).toBe("upper");
    expect(hitBoneJoint(fk, order, 18.1, 0, 1)).toBe("fore");
  });

  it("misses outside tolerance and prefers tips", () => {
    expect(hitBoneJoint(fk, order, 5, 5, 1)).toBeNull();
    // body base and upper base coincide at origin: tip pass finds upper's
    // base only in the second loop — either body or upper is acceptable here,
    // but a real joint must win over nothing.
    expect(hitBoneJoint(fk, order, 0, 0, 1)).not.toBeNull();
  });
});

describe("drawRigOverlay", () => {
  it("draws without a real canvas via a stub context", () => {
    const calls: string[] = [];
    const ctx = new Proxy({}, { get: (_t, p) => (typeof p === "string" ? (..._a: unknown[]) => { calls.push(p); } : undefined) }) as unknown as CanvasRenderingContext2D;
    const fk = forwardKinematics(bones, {}, { x: 0, y: 0 });
    expect(() => drawRigOverlay(ctx, bones, fk, "fore", 8)).not.toThrow();
    expect(calls).toContain("stroke");
  });
});
