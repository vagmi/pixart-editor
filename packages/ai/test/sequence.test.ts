import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSequence, sequenceFramePrompt, templatesFor, type RenderInput } from "../src/sequence.js";
import { validateSpec } from "../src/character.js";
import { makeNanoBananaProvider } from "../src/node.js";
import { makeAnimation, makeSequence, pickCandidate, readMeta, removeAnimation, saveCandidates, startCharacter } from "../src/workspace.js";
import { encodePNGNode } from "@pixart/io/node";
import { writeFileSync } from "node:fs";
import { loadLayerPNG } from "@pixart/io/project";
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
    expect(templatesFor("obstacle").map((t) => t.id)).toEqual(["explode", "break", "activate"]);
    expect(templatesFor("monster").map((t) => t.id)).toEqual(["attack", "taunt", "hurt", "defeat"]);
    expect(templatesFor("humanoid").map((t) => t.id)).toEqual(["attack", "taunt", "hurt", "defeat", "jump", "cast"]);
    expect(templatesFor("item").map((t) => t.id)).toContain("collect");
  });
  it("edit prompt locks style, framing and the key-out backdrop", () => {
    const p = sequenceFramePrompt(validateSpec({ kind: "obstacle", subject: "barrel" }), "it is exploding.");
    expect(p).toMatch(/same character or object, art style.*scale.*same place in the frame/);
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
    // Grid cells: floor/ceil of the union box (relative to the drum) at k.
    const k = 30 / 90;
    expect(s.width).toBe(Math.ceil((280 - 170) * k) - Math.floor((120 - 170) * k) + 2);
    expect(s.height).toBe(Math.ceil((300 - 210) * k) - Math.floor((150 - 210) * k) + 2);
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

describe("palette growth", () => {
  it("new animations reuse near-identical colors instead of adding them", async () => {
    const { mergeColors } = await import("../src/sequence.js");
    const base: [number, number, number, number][] = [[0, 0, 0, 0], [100, 200, 50, 255], [20, 20, 20, 255]];
    const merged = mergeColors(base, [[102, 198, 53, 255], [255, 255, 255, 255], [21, 19, 22, 255]]);
    expect(merged).toEqual([...base, [255, 255, 255, 255]]);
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

/** Provider that answers edit prompts by keyword. */
function fakeProvider(seen: GenerateRequest[] = []): ImageProvider {
  return {
    name: "fake",
    generate: async (req) => {
      seen.push(req);
      if (!req.reference) return drum();
      if (/about to explode/.test(req.prompt)) return hot();
      if (/exploding/.test(req.prompt)) return blast();
      if (/cracked and damaged/.test(req.prompt)) return render(400, [[160, 205, 80, 95, [180, 40, 40]]]); // slightly bigger
      if (/breaking apart/.test(req.prompt)) return render(400, [[60, 120, 280, 180, [150, 60, 40]]]); // much wider: canvas grows
      return debris();
    },
  };
}

async function pickedDrum(): Promise<string> {
  const { dir } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-anim-")), { kind: "obstacle", subject: "barrel", size: 32 });
  saveCandidates(dir, [drum()]);
  pickCandidate(dir, 0);
  return dir;
}

const docOf = (dir: string) => JSON.parse(readFileSync(join(dir, "sprite.pixart.json"), "utf8"));

describe("animations (workspace)", () => {
  it("needs a picked candidate (Fix:)", async () => {
    const { dir } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-anim-")), { kind: "obstacle", subject: "barrel" });
    await expect(makeAnimation(dir, fakeProvider(), { template: "explode" })).rejects.toThrow(/pick.*Fix:|Fix:.*pick/);
  });

  it("adds animations side by side; growing the canvas pads (keeps) earlier frames", async () => {
    const dir = await pickedDrum();
    const seen: GenerateRequest[] = [];
    const r1 = await makeAnimation(dir, fakeProvider(seen), { template: "explode" });
    expect(r1.frames).toEqual(["body", "explode_1", "explode_2", "explode_3"]); // body reused as base
    expect(seen.every((q) => q.reference)).toBe(true);
    const d1 = docOf(dir);
    const before = loadLayerPNG(dir, "layers/explode_2.png");

    // Second animation is much wider → canvas grows; explode must be untouched (just padded).
    const r2 = await makeSequence(dir, fakeProvider(), { template: "break" }); // old alias is additive now
    const d2 = docOf(dir);
    expect(Object.keys(d2.flipbooks)).toEqual(["explode", "break"]);
    expect(d2.flipbooks.break).toEqual({ fps: 8, loop: false, end: "hold", frames: ["body", "break_1", "break_2", "break_3"] });
    expect(d2.width).toBeGreaterThan(d1.width);
    const after = loadLayerPNG(dir, "layers/explode_2.png");
    const opaque = (img: { rgba: Uint8ClampedArray }) => { let n = 0; for (let i = 3; i < img.rgba.length; i += 4) if (img.rgba[i]) n++; return n; };
    expect(opaque(after)).toBe(opaque(before)); // same pixels, bigger canvas
    expect(r2.width).toBe(d2.width);

    // Exports: one sheet per animation, same frame size, both triggerable.
    for (const f of ["out/explode-sheet.png", "out/break-sheet.png", "out/explode.gif", "out/break.gif"]) expect(existsSync(join(dir, f))).toBe(true);
    const m = JSON.parse(readFileSync(join(dir, "out/phaser.json"), "utf8"));
    expect(m.animations.map((a: { key: string; frameWidth: number; end: string }) => [a.key, a.frameWidth, a.end])).toEqual([["explode", d2.width, "hold"], ["break", d2.width, "hold"]]);
    const js = readFileSync(join(dir, "out/phaser.js"), "utf8");
    expect(js).toContain("sprite.playExplode = () =>");
    expect(js).toContain("sprite.playBreak = () =>");

    // Regenerating one animation replaces only it; removing one keeps the other.
    await makeAnimation(dir, fakeProvider(), { template: "explode", fps: 12 });
    expect(docOf(dir).flipbooks.explode.fps).toBe(12);
    expect(docOf(dir).flipbooks.break).toBeTruthy();
    const rm = removeAnimation(dir, "break");
    expect(rm.remaining).toEqual(["explode"]);
    expect(existsSync(join(dir, "layers/break_1.png"))).toBe(false);
    expect(existsSync(join(dir, "out/break-sheet.png"))).toBe(false);
    expect(existsSync(join(dir, "layers/body.png"))).toBe(true);
    expect(() => removeAnimation(dir, "nope")).toThrow(/Fix:/);

    // Re-picking a candidate clears animations (they were edits of the old image).
    pickCandidate(dir, 0);
    expect(docOf(dir).flipbooks).toBeUndefined();
    expect(readMeta(dir)!.animations).toBeUndefined();
    expect(existsSync(join(dir, "layers/explode_1.png"))).toBe(false);
    expect(existsSync(join(dir, "out/explode-sheet.png"))).toBe(false);
  });

  it("custom animations: name, return-to-rest code, reserved names", async () => {
    const dir = await pickedDrum();
    await makeAnimation(dir, fakeProvider(), { name: "Wobble!", frames: ["it is cracked and damaged"], end: "return", fps: 6 });
    expect(docOf(dir).flipbooks.wobble).toMatchObject({ end: "return", fps: 6, frames: ["body", "wobble_1"] });
    const js = readFileSync(join(dir, "out/phaser.js"), "utf8");
    expect(js).toContain(`sprite.once("animationcomplete-" + "barrel-wobble"`);
    expect(js).toContain(`sprite.setTexture("barrel-wobble", 0)`);
    await expect(makeAnimation(dir, fakeProvider(), { name: "body", frames: ["x"] })).rejects.toThrow(/reserved.*Fix:/);
    await expect(makeAnimation(dir, fakeProvider(), { template: "nope" })).rejects.toThrow(/Fix:/);
  });

  it("migrates a session-3 single sequence from its raw renders (no API calls)", async () => {
    const dir = await pickedDrum();
    // Recreate the old on-disk shape: explode_0..3 layers + meta.sequence.
    const raws = [hot(), blast(), debris()].map((img, i) => {
      const f = `candidates/explode_${i + 1}.png`;
      writeFileSync(join(dir, f), encodePNGNode(img.width, img.height, img.rgba));
      return f;
    });
    const meta = readMeta(dir)!;
    meta.sequence = { name: "explode", template: "explode", instructions: ["a", "b", "c"], fps: 8, renders: ["candidates/c0.png", ...raws] };
    writeFileSync(join(dir, "character.json"), JSON.stringify(meta));
    const doc = docOf(dir);
    doc.layers = [0, 1, 2, 3].map((i) => ({ name: `explode_${i}`, file: "layers/body.png" }));
    doc.flipbooks = { explode: { fps: 8, loop: false, frames: ["explode_0", "explode_1", "explode_2", "explode_3"] } };
    writeFileSync(join(dir, "sprite.pixart.json"), JSON.stringify(doc));

    const seen: GenerateRequest[] = [];
    await makeAnimation(dir, fakeProvider(seen), { template: "break" });
    expect(seen.length).toBe(3); // only the new animation was generated
    const d = docOf(dir);
    expect(Object.keys(d.flipbooks).sort()).toEqual(["break", "explode"]);
    expect(d.flipbooks.explode.frames).toEqual(["base", "explode_1", "explode_2", "explode_3"]);
    expect(readMeta(dir)!.sequence).toBeUndefined();
    expect(readMeta(dir)!.animations!.explode!.renders).toEqual(raws);
  });
});

/** 96x96 side-view biped on magenta (legs apart) — rigs as a humanoid. */
function biped(armOut = false): RenderInput {
  const rects: [number, number, number, number, number[]][] = [
    [40, 8, 21, 21, [230, 190, 150]], [32, 28, 29, 29, [60, 90, 200]],
    [34, 56, 9, 33, [40, 40, 60]], [52, 56, 9, 33, [120, 140, 220]],
  ];
  if (armOut) rects.push([60, 34, 26, 6, [230, 190, 150]]); // punching arm
  return render(96, rects);
}

describe("character animations (rigged)", () => {
  it("adds attack next to the rig clips; rig bakes ignore flipbook frames; attack returns to idle", async () => {
    const { dir } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-anim-")), { kind: "humanoid", subject: "knight", size: 32 });
    saveCandidates(dir, [biped()]);
    pickCandidate(dir, 0);
    const walkBefore = readFileSync(join(dir, "out/walk-sheet.png"));
    const provider: ImageProvider = { name: "fake", generate: async () => biped(true) };
    const r = await makeAnimation(dir, provider, { template: "attack" });
    expect(r.frames).toEqual(["base", "attack_1", "attack_2", "attack_3"]);
    const d = docOf(dir);
    expect(Object.keys(d.anims)).toEqual(["idle", "walk"]);
    expect(d.flipbooks.attack.end).toBe("return");
    // Walk is unchanged by adding flipbook layers (same canvas: punch stays inside).
    if (d.width === 32 && d.height === 32) expect(readFileSync(join(dir, "out/walk-sheet.png")).equals(walkBefore)).toBe(true);
    const js = readFileSync(join(dir, "out/phaser.js"), "utf8");
    expect(js).toContain(`sprite.play("knight-idle");`); // autoplay rig idle
    expect(js).toContain(`sprite.playAttack = () => { sprite.play("knight-attack"); sprite.once("animationcomplete-" + "knight-attack", () => { sprite.play("knight-idle"); }); return sprite; };`);
  });
});
