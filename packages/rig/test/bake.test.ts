import { describe, it, expect } from "vitest";
import { makeLayerStack, makePalette } from "@pixart/core";
import type { BoneDef } from "../src/index.js";
import { bakePose, forwardKinematics } from "../src/index.js";

const BONES: BoneDef[] = [
  { id: "root", parent: null, restAngle: 0, length: 0, minAngle: -Math.PI, maxAngle: Math.PI },
  { id: "arm", parent: "root", restAngle: 0, length: 8, minAngle: -Math.PI, maxAngle: Math.PI },
];

function stackWithDot(x: number, y: number) {
  const pal = makePalette([[0, 0, 0, 0], [255, 0, 0, 255]]);
  const stack = makeLayerStack(16, 16, pal);
  const layer = stack.addLayer("arm");
  layer.buffer.set(x, y, 1);
  return stack;
}

describe("bakePose", () => {
  it("identity pose reproduces the composite", () => {
    const stack = stackWithDot(10, 0);
    const out = bakePose(stack, BONES, {}, {}, [{ layer: "arm", bone: "arm" }]);
    expect(out.get(10, 0)).toBe(1);
    expect(stack.composite().data).toEqual(out.data);
  });

  it("rotating the bone moves pixels rigidly", () => {
    const stack = stackWithDot(10, 0);
    // 90° clockwise about origin: (10,0) -> (0,10)
    const out = bakePose(stack, BONES, {}, { arm: Math.PI / 2 }, [{ layer: "arm", bone: "arm" }]);
    expect(out.get(10, 0)).toBe(0);
    expect(out.get(0, 10)).toBe(1);
  });

  it("unbound layers pass through", () => {
    const pal = makePalette([[0, 0, 0, 0], [255, 0, 0, 255]]);
    const stack = makeLayerStack(16, 16, pal);
    stack.addLayer("bg").buffer.set(1, 1, 1);
    const out = bakePose(stack, BONES, {}, { arm: Math.PI / 2 }, []);
    expect(out.get(1, 1)).toBe(1);
  });

  it("binding an unknown bone throws a Fix", () => {
    const stack = stackWithDot(4, 4);
    expect(() => bakePose(stack, BONES, {}, {}, [{ layer: "arm", bone: "nope" }])).toThrowError(/Fix:/);
  });

  it("fk sanity: tip matches baked rotation center math", () => {
    const fk = forwardKinematics(BONES, { arm: Math.PI }, { x: 0, y: 0 });
    expect(fk["arm"]!.tip.x).toBeCloseTo(-8);
    expect(fk["arm"]!.tip.y).toBeCloseTo(0);
  });
});
