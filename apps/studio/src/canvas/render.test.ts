import { describe, expect, it } from "vitest";
import { compositeLayers } from "./render.js";

const CLEAR = [0, 0, 0, 0] as [number, number, number, number];
const RED = [255, 0, 0, 255] as [number, number, number, number];
const BLUE = [0, 0, 255, 255] as [number, number, number, number];

describe("compositeLayers", () => {
  it("treats index 0 as clear and stacks topmost-last", () => {
    const palette = [CLEAR, RED, BLUE];
    const bottom = { visible: true, indices: new Uint8Array([1, 1, 1, 1]) };
    const top = { visible: true, indices: new Uint8Array([0, 2, 0, 0]) };
    const px = compositeLayers([bottom, top], palette, 2, 2);
    expect([...px.slice(0, 4)]).toEqual([255, 0, 0, 255]);
    expect([...px.slice(4, 8)]).toEqual([0, 0, 255, 255]);
  });

  it("skips hidden layers and falls back to clear for bad indices", () => {
    const palette = [CLEAR, RED];
    const hidden = { visible: false, indices: new Uint8Array([1]) };
    const px = compositeLayers([hidden], palette, 1, 1);
    expect([...px]).toEqual([0, 0, 0, 0]);
    const bad = compositeLayers([{ visible: true, indices: new Uint8Array([9]) }], palette, 1, 1);
    expect([...bad]).toEqual([0, 0, 0, 0]);
  });
});
