import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { blankDoc, readPixartJson, writePixartJson, type PixartDoc } from "../src/project.js";

function writeDoc(doc: PixartDoc): string {
  const dir = mkdtempSync(join(tmpdir(), "pixart-rig-"));
  writePixartJson(dir, doc);
  return dir;
}

const bones = [
  { id: "body", parent: null, restAngle: 0, length: 0, minAngle: 0, maxAngle: 0 },
  { id: "upper", parent: "body", restAngle: 0, length: 10, minAngle: -3, maxAngle: 3 },
];

describe("rig schema", () => {
  it("round-trips a rigged doc with a clip", () => {
    const doc = blankDoc(16, 16);
    doc.rig = { bones, bindings: [], origin: { x: 8, y: 8 } };
    doc.anims = { wave: { fps: 8, loop: true, frames: [{ upper: 0.5 }, { upper: -0.5 }] } };
    const back = readPixartJson(writeDoc(doc));
    expect(back.rig!.bones).toHaveLength(2);
    expect(back.anims["wave"]!.frames).toHaveLength(2);
  });

  it("keeps rig:null docs loading", () => {
    expect(readPixartJson(writeDoc(blankDoc(8, 8))).rig).toBeNull();
  });

  it("rejects dangling rig references with Fix", () => {
    const danglingParent = blankDoc(8, 8);
    danglingParent.rig = {
      bones: [{ id: "a", parent: "ghost", restAngle: 0, length: 5, minAngle: 0, maxAngle: 1 }],
      bindings: [],
      origin: { x: 0, y: 0 },
    };
    expect(() => readPixartJson(writeDoc(danglingParent))).toThrowError(/Fix:/);

    const badBinding = blankDoc(8, 8);
    badBinding.rig = { bones, bindings: [{ layer: "body", bone: "ghost" }], origin: { x: 0, y: 0 } };
    expect(() => readPixartJson(writeDoc(badBinding))).toThrowError(/Fix:/);

    const badClip = blankDoc(8, 8);
    badClip.rig = { bones, bindings: [], origin: { x: 0, y: 0 } };
    badClip.anims = { oops: { fps: 8, loop: true, frames: [{ ghost: 1 }] } };
    expect(() => readPixartJson(writeDoc(badClip))).toThrowError(/Fix:/);
  });

  it("tolerates hand-written docs missing optional rig parts", () => {
    const dir = mkdtempSync(join(tmpdir(), "pixart-rig-"));
    const raw = JSON.parse(JSON.stringify(blankDoc(8, 8)));
    delete raw.anims;
    writeFileSync(join(dir, "sprite.pixart.json"), JSON.stringify(raw));
    expect(readPixartJson(dir).anims).toEqual({});
  });
});
