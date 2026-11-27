import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSequence, sequenceFramePrompt, templatesFor, type RenderInput } from "../src/sequence.js";
import { validateSpec } from "../src/character.js";
import { makeNanoBananaProvider } from "../src/node.js";
import { makeSequence, pickCandidate, readMeta, saveCandidates, startCharacter } from "../src/workspace.js";
import type { GenerateRequest, ImageProvider } from "../src/pixelize.js";

/** Magenta canvas with filled rects [x, y, w, h, rgb]. */
function render(size: number, rects: [number, number, number, number, number[]][]): RenderInput {
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) rgba.set([255, 0, 255, 255], i * 4);
  for (const [x0, y0, w, h, c] of rects) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) rgba.set([...c, 255], (y * size + x) * 4);
  return { width: size, height: size, rgba };
}
// 400x400 frames: drum 60x90 standing on y=300; fireball 160x150; debris flat on the floor.
const drum = () => render(400, [[170, 210, 60, 90, [200, 30, 30]], [170, 240, 60, 8, [60, 60, 60]]]);
const hot = () => render(400, [[170, 210, 60, 90, [255, 140, 20]]]);
const blast = () => render(400, [[120, 150, 160, 150, [255, 200, 40]], [160, 190, 80, 70, [255, 255, 220]]]);
const debris = (size = 400) => render(size, [[130, 285, 140, 15, [70, 50, 40]].map((v, i) => (i < 4 ? Math.round((v as number) * size / 400) : v)) as [number, number, number, number, number[]]]);

describe("sequence templates + prompt", () => {
  it("offers kind-appropriate templates", () => {
    expect(templatesFor("obstacle").map((t) => t.id)).toEqual(["explode", "break"]);
    expect(templatesFor("monster").map((t) => t.id)).toEqual(["defeat"]);
    expect(templatesFor("item").map((t) => t.id)).toContain("collect");
    expect(templatesFor("humanoid")).toEqual([]);
  });
  it("edit prompt locks style, framing and the key-out backdrop", () => {
    const p = sequenceFramePrompt(validateSpec({ kind: "obstacle", subject: "barrel" }), "it is exploding.");
    expect(p).toMatch(/same art style.*scale.*position/);
    expect(p).toContain("#00FF00"); // red barrel → green by rule
    // An existing render's measured backdrop wins over the rule.
    expect(sequenceFramePrompt(validateSpec({ kind: "obstacle", subject: "barrel" }), "x", "#cb0866")).toContain("exactly this color (#CB0866)");
    expect(p).toContain("Change only this: it is exploding.");
  });
});

describe("buildSequence", () => {
  it("aligns frames: shared size + palette, drum keeps its size, debris stays on the floor", () => {
    const spec = validateSpec({ kind: "obstacle", subject: "barrel", size: 32 });
    // The debris frame comes back at a different resolution (normalized).
    const s = buildSequence([drum(), hot(), blast(), debris(800)], spec);
    expect(s.frames).toHaveLength(4);
    for (const f of s.frames) expect(f.length).toBe(s.width * s.height);
    // Scale from the drum: 90px tall → 30px (+2 pad); the blast is wider/taller.
    const k = 30 / 90;
    expect(s.width).toBe(Math.round(160 * k) + 2);
    expect(s.height).toBe(Math.round(150 * k) + 2);
    const rows = (f: Uint8Array): number[] => {
      const ys: number[] = [];
      for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) if (f[y * s.width + x]) { ys.push(y); break; }
      return ys;
    };
    const drumRows = rows(s.frames[0]!);
    const debrisRows = rows(s.frames[3]!);
    expect(drumRows.length).toBeGreaterThanOrEqual(30); // ~30px tall intact drum (+outline)
    expect(Math.max(...debrisRows)).toBe(Math.max(...drumRows)); // same floor line
    expect(debrisRows.length).toBeLessThan(10); // flat pile
    expect(s.palette[0]).toEqual([0, 0, 0, 0]);
    expect(s.palette.length).toBeLessThanOrEqual(256);
  });
});

describe("provider sends the reference image", () => {
  it("inline_data before text", async () => {
    let body: { contents: { parts: Record<string, unknown>[] }[] } | null = null;
    const png = Buffer.from(readFileSync(new URL("./fixtures/one.png", import.meta.url)));
    const fetchFn = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { data: png.toString("base64") } }] } }] }));
    }) as unknown as typeof fetch;
    const p = makeNanoBananaProvider({ apiKey: "k", fetchFn });
    await p.generate({ prompt: "edit it", width: 1, height: 1, reference: new Uint8Array([1, 2, 3]) });
    const parts = body!.contents[0]!.parts;
    expect(parts[0]).toEqual({ inline_data: { mime_type: "image/png", data: "AQID" } });
    expect(parts[1]).toEqual({ text: "edit it" });
  });
});

describe("makeSequence (workspace)", () => {
  it("edits the picked render, writes a flipbook, exports a sheet + trigger code", async () => {
    const seen: GenerateRequest[] = [];
    const provider: ImageProvider = {
      name: "fake",
      generate: async (req) => {
        seen.push(req);
        if (!req.reference) return drum();
        if (/about to explode/.test(req.prompt)) return hot();
        if (/exploding/.test(req.prompt)) return blast();
        return debris();
      },
    };
    const { dir } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-seq-")), { kind: "obstacle", subject: "barrel", size: 32 });
    await expect(makeSequence(dir, provider, { template: "explode" })).rejects.toThrow(/pick.*Fix:|Fix:.*pick/);
    saveCandidates(dir, [await provider.generate({ prompt: "drum", width: 1, height: 1 })]);
    pickCandidate(dir, 0);
    const r = await makeSequence(dir, provider, { template: "explode" });
    expect(r.frames).toEqual(["explode_0", "explode_1", "explode_2", "explode_3"]);
    expect(seen.filter((q) => q.reference).length).toBe(3);
    const doc = JSON.parse(readFileSync(join(dir, "sprite.pixart.json"), "utf8"));
    expect(doc.flipbooks).toEqual({ explode: { fps: 8, loop: false, frames: r.frames } });
    expect(doc.layers.map((l: { name: string }) => l.name)).toEqual(r.frames);
    for (const f of ["out/explode.gif", "out/explode-sheet.png", "out/sprite.png", "out/phaser.js"]) expect(existsSync(join(dir, f))).toBe(true);
    const manifest = JSON.parse(readFileSync(join(dir, "out/phaser.json"), "utf8"));
    expect(manifest.animations[0]).toMatchObject({ key: "explode", frames: 4, repeat: 0, autoplay: false });
    const js = readFileSync(join(dir, "out/phaser.js"), "utf8");
    expect(js).toContain(`scene.add.sprite(x, y, "barrel-explode", 0)`);
    expect(js).toContain(`sprite.playExplode = () => sprite.play("barrel-explode")`);
    expect(js).not.toContain("sprite.play(\"barrel-explode\");\n  sprite.play"); // not autoplayed
    expect(readMeta(dir)!.sequence).toMatchObject({ name: "explode", template: "explode", renders: ["candidates/c0.png", "candidates/explode_1.png", "candidates/explode_2.png", "candidates/explode_3.png"] });
    await expect(makeSequence(dir, provider, { template: "nope" })).rejects.toThrow(/Fix:/);
  });
});
