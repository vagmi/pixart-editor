import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  exportCharacter, generateCandidates, listCharacters, pickCandidate, readMeta, saveCandidates, startCharacter,
} from "../src/workspace.js";
import type { ImageProvider } from "../src/pixelize.js";

/** 96x96 magenta-backed render of a side-view biped (legs apart). */
function fakeRender(): { width: number; height: number; rgba: Uint8ClampedArray } {
  const W = 96, H = 96;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) rgba.set([255, 0, 255, 255], i * 4);
  const fill = (x0: number, x1: number, y0: number, y1: number, c: number[]): void => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) rgba.set([...c, 255], (y * W + x) * 4);
  };
  fill(40, 60, 8, 28, [230, 190, 150]); // head
  fill(32, 60, 28, 56, [60, 90, 200]); // torso
  fill(34, 42, 56, 88, [40, 40, 60]); // far leg (dark)
  fill(52, 60, 56, 88, [120, 140, 220]); // near leg
  return { width: W, height: H, rgba };
}

const provider: ImageProvider = { name: "fake", generate: async () => fakeRender() };

describe("workspace", () => {
  it("create → candidates → pick → export → list", async () => {
    const ws = mkdtempSync(join(tmpdir(), "pixart-ws-"));
    const { slug, dir, meta } = startCharacter(ws, { kind: "humanoid", subject: "knight", size: 32 });
    expect(slug).toBe("knight");
    expect(meta.prompt).toContain("knight in steel armor");
    expect(startCharacter(ws, { kind: "humanoid", subject: "knight" }).slug).toBe("knight-2");

    const { images, errors } = await generateCandidates(provider, meta.spec, 2);
    expect(images).toHaveLength(2);
    expect(errors).toEqual([]);
    expect(saveCandidates(dir, images)).toEqual(["candidates/c0.png", "candidates/c1.png"]);

    const { built, exported } = pickCandidate(dir, 1);
    expect(built.warnings).toEqual([]);
    expect(built.layers.map((l) => l.name)).toEqual(["leg_far", "body", "leg_near"]);
    expect(readMeta(dir)!.picked).toBe(1);
    expect(exported).toContain("out/walk.gif");
    for (const f of exported) expect(existsSync(join(dir, f))).toBe(true);
    expect(readFileSync(join(dir, "out/walk.gif")).subarray(0, 6).toString()).toBe("GIF89a");

    // Re-export from disk is stable (layers round-trip through PNG).
    const before = readFileSync(join(dir, "out/walk-sheet.png"));
    exportCharacter(dir);
    expect(readFileSync(join(dir, "out/walk-sheet.png")).equals(before)).toBe(true);

    const list = listCharacters(ws);
    expect(list.map((c) => c.slug).sort()).toEqual(["knight", "knight-2"]);
    const k = list.find((c) => c.slug === "knight")!;
    expect(k).toMatchObject({ kind: "humanoid", width: 32, anims: ["idle", "walk"], picked: 1, preview: "out/preview.png" });
  });

  it("reports partial provider failures", async () => {
    let n = 0;
    const flaky: ImageProvider = { name: "flaky", generate: async () => { if (n++ === 0) throw new Error("provider 429. Fix: wait"); return fakeRender(); } };
    const { images, errors } = await generateCandidates(flaky, startCharacter(mkdtempSync(join(tmpdir(), "pixart-ws-")), { subject: "dog" }).meta.spec, 3);
    expect(images).toHaveLength(2);
    expect(errors[0]).toMatch(/429/);
  });

  it("pick out of range → Fix:", () => {
    const { dir } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-ws-")), { subject: "cat" });
    expect(() => pickCandidate(dir, 0)).toThrowError(/Fix:/);
  });
});
