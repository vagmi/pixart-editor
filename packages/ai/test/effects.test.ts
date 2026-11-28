import { mkdtempSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeManifest, normalizeEffects, parseHexColor, pascal, phaserSnippet, phaserTypes, type PhaserManifest } from "../src/effects.js";
import { buildSimple, opaqueBounds } from "../src/build.js";
import { buildPrompt, guessSpec, validateSpec, KINDS } from "../src/character.js";
import { generateCandidates, pickCandidate, readMeta, saveCandidates, setEffects, startCharacter } from "../src/workspace.js";
import type { ImageProvider } from "../src/pixelize.js";

/** Run a generated snippet against a recording fake Phaser 4 scene. */
function run(m: PhaserManifest): { calls: string[]; sprite: Record<string, unknown>; tick: () => void } {
  const calls: string[] = [];
  const updates: (() => void)[] = [];
  const delayed: (() => void)[] = [];
  const matrix = (tag: string) => ({ colorMatrix: { brightness: (v: number) => calls.push(`${tag}.brightness(${v})`), hue: (v: number) => calls.push(`${tag}.hue(${v})`) } });
  const sprite: Record<string, unknown> = {
    enableFilters: () => { calls.push("enableFilters"); sprite["filters"] = { internal: {
      addGlow: (...a: unknown[]) => { calls.push(`addGlow(${a.join(",")})`); return { glow: true, setPaddingOverride: (...p: number[]) => calls.push(`pad(${p.join(",")})`) }; },
      addColorMatrix: () => { calls.push("addColorMatrix"); return matrix("cm"); },
    } }; return sprite; },
    play: (k: string) => calls.push(`play(${k})`),
    setFlipX: () => calls.push("setFlipX"),
    once: (ev: string) => calls.push(`once(${ev})`),
  };
  const scene = {
    load: { image: (k: string, u: string) => calls.push(`image(${k},${u})`), spritesheet: (k: string) => calls.push(`spritesheet(${k})`) },
    add: { sprite: (_x: number, _y: number, k: string) => { calls.push(`sprite(${k})`); return sprite; } },
    tweens: { add: (cfg: Record<string, unknown>) => calls.push(`tween(${Object.keys(cfg).filter((k) => k !== "targets").join(",")}:${cfg["targets"] === sprite ? "sprite" : "filter"})`) },
    events: { on: (ev: string, fn: () => void) => { calls.push(`on(${ev})`); updates.push(fn); }, off: () => calls.push("off") },
    time: { delayedCall: (_ms: number, fn: () => void) => delayed.push(fn) },
    anims: { exists: () => false, create: (c: { key: string }) => calls.push(`anim(${c.key})`), generateFrameNumbers: () => [] },
  };
  // new Function can't parse import.meta / export lists: stand in a module URL.
  const js = phaserSnippet(m).replace(/^export \{[^}]*\};$/gm, "").replace(/^export /gm, "")
    .replaceAll("import.meta.url", JSON.stringify(`http://game.test/assets/${m.key}/out/phaser.js`));
  const name = pascal(m.key);
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const mod = new Function(`${js}; return { preload: preload${name}, add: add${name} };`)() as { preload: (s: unknown) => void; add: (s: unknown, x: number, y: number) => unknown };
  mod.preload(scene);
  expect(mod.add(scene, 10, 20)).toBe(sprite);
  if (typeof sprite["flash"] === "function") { (sprite["flash"] as () => void)(); delayed.forEach((f) => f()); }
  return { calls, sprite, tick: () => updates.forEach((f) => f()) };
}

const body = { width: 10, height: 8, offsetX: 1, offsetY: 2 };

describe("phaser codegen (consumer usability)", () => {
  it("truncated / odd slugs still yield valid identifiers", () => {
    expect(pascal("dog-a-cute-astronaut-pug-that-has-a-orb-")).toBe("DogACuteAstronautPugThatHasAOrb");
    expect(pascal("3-coins")).toBe("_3Coins");
    expect(pascal("---")).toBe("Asset");
    const m = makeManifest({ key: "dog-a-cute-astronaut-pug-that-has-a-orb-", kind: "item", width: 8, height: 8, body });
    expect(() => run(m)).not.toThrow();
  });

  it("module-relative URLs by default (bundler-friendly), baseUrl overrides", () => {
    const js = phaserSnippet(makeManifest({ key: "coin", kind: "item", width: 8, height: 8, body }));
    expect(js).toContain(`"sprite.png": new URL("./sprite.png", import.meta.url).href`);
    expect(js).toContain("export { preloadCoin as preload };");
    expect(js).toContain("export { addCoin as add };");
    expect(js).toContain(`export const key = "coin";`);
  });

  it("emits matching TypeScript declarations", () => {
    const m = makeManifest({
      key: "slime", kind: "monster", width: 32, height: 32, body, effects: ["hit-flash"],
      animations: [{ key: "attack", sheet: "attack-sheet.png", frameWidth: 32, frameHeight: 32, frames: 4, frameRate: 8, repeat: 0, autoplay: false, end: "return" }],
    });
    const dts = phaserTypes(m);
    expect(dts).toContain("export declare function preloadSlime(scene: Scene, baseUrl?: string): void;");
    expect(dts).toContain("playAttack(): this;");
    expect(dts).toContain("flash(ms?: number): void;");
    expect(dts).toContain("export declare function addSlime(scene: Scene, x: number, y: number): SlimeSprite;");
  });
});

describe("effects", () => {
  it("normalizes lists (dedupe conflicts, stable order, Fix: on unknown)", () => {
    expect(normalizeEffects("float, glow-pulse glow")).toEqual(["glow-pulse", "float"]);
    expect(normalizeEffects(["spin", "coin-flip"])).toEqual(["coin-flip"]);
    expect(() => normalizeEffects(["sparkles"])).toThrowError(/Fix:/);
    expect(() => parseHexColor("gold")).toThrowError(/Fix:/);
  });

  it("generated code drives the Phaser 4 filter + tween API", () => {
    const m = makeManifest({ key: "power-orb", kind: "item", width: 20, height: 20, body, effects: ["glow-pulse", "float", "hit-flash", "rainbow"], color: "#7DF9FF" });
    const { calls, tick } = run(m);
    expect(calls).toContain("image(power-orb,http://game.test/assets/power-orb/out/sprite.png)");
    expect(calls.indexOf("enableFilters")).toBeLessThan(calls.findIndex((c) => c.startsWith("addGlow")));
    expect(calls).toContain("addGlow(8255999,2,0,1)"); // 0x7df9ff
    expect(calls).toContain("pad(-16,-16,16,16)"); // enlarge: left/top negative (Phaser 4 Rectangle)
    expect(calls).toContain("tween(outerStrength,duration,yoyo,repeat,ease:filter)");
    expect(calls).toContain("tween(y,duration,yoyo,repeat,ease:sprite)");
    expect(calls).toContain("cm.brightness(2.5)");
    expect(calls).toContain("cm.brightness(1)"); // flash restores
    expect(calls).toContain("on(update)");
    expect(calls).toContain("once(destroy)"); // hue cycle cleans up
    tick();
    expect(calls).toContain("cm.hue(4)");
  });

  it("characters get spritesheets + anims and no filters when none chosen", () => {
    const m = makeManifest({
      key: "knight", kind: "humanoid", width: 64, height: 64, body,
      animations: [{ key: "idle", sheet: "idle-sheet.png", frameWidth: 64, frameHeight: 64, frames: 4, frameRate: 4, repeat: -1 },
        { key: "walk", sheet: "walk-sheet.png", frameWidth: 64, frameHeight: 64, frames: 8, frameRate: 8, repeat: -1 }],
    });
    const { calls } = run(m);
    expect(calls).toEqual(expect.arrayContaining(["spritesheet(knight-idle)", "spritesheet(knight-walk)", "anim(knight-idle)", "anim(knight-walk)", "sprite(knight-idle)", "play(knight-idle)"]));
    expect(calls).not.toContain("enableFilters");
  });
});

describe("simple-asset specs", () => {
  it("every kind/preset compiles with its own framing", () => {
    for (const k of KINDS) {
      const spec = validateSpec({ kind: k.id });
      expect(spec.size).toBe(k.defaultSize);
      // Sprites need a flat key-out backdrop; cut scenes are full-bleed.
      if (k.id !== "scene") expect(buildPrompt(spec)).toMatch(/#FF00FF|#00FF00|#0000FF/);
    }
    expect(buildPrompt(validateSpec({ kind: "item", subject: "rifle" }))).toMatch(/single isolated game item.*single item centered/);
    expect(buildPrompt(validateSpec({ kind: "monster", subject: "slime" }))).toContain("facing left");
    expect(buildPrompt(validateSpec({ kind: "obstacle", subject: "crate" }))).not.toMatch(/legs/);
  });
  it("presets bring default effects + color; explicit ones win", () => {
    expect(validateSpec({ kind: "item", subject: "orb" })).toMatchObject({ effects: ["glow-pulse", "float"], effectColor: "#7df9ff" });
    expect(validateSpec({ kind: "item", subject: "orb", effects: [] }).effects).toEqual([]);
    expect(validateSpec({ kind: "obstacle", subject: "crate" }).effects).toEqual([]);
  });
  it("guesses simple kinds from one-liners", () => {
    expect(guessSpec("a floating power up ball")).toMatchObject({ kind: "item" });
    expect(guessSpec("spinning gold coin")).toMatchObject({ kind: "item", subject: "coin" });
    expect(guessSpec("an explosive barrel")).toMatchObject({ kind: "obstacle", subject: "barrel" });
    expect(guessSpec("toxic slime")).toMatchObject({ kind: "monster", subject: "slime", details: "toxic" });
    expect(guessSpec("a laser gun")).toMatchObject({ kind: "item" });
    // Adjectives become effects; preset effects are kept.
    expect(guessSpec("a floating power up ball")).toMatchObject({ kind: "item", effects: ["float"] });
    expect(guessSpec("a spinning glowing gem")).toMatchObject({ kind: "item", subject: "gem", effects: ["glow", "float", "spin"] });
    expect(guessSpec("a cute little pug").effects).toBeUndefined();
  });
});

/** 200x200 magenta render with a wide 120x30 "rifle" + a stray speck. */
function rifleRender(): { width: number; height: number; rgba: Uint8ClampedArray } {
  const W = 200, H = 200;
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) rgba.set([255, 0, 255, 255], i * 4);
  for (let y = 85; y < 115; y++) for (let x = 40; x < 160; x++) rgba.set([90, 90, 100, 255], (y * W + x) * 4);
  rgba.set([10, 200, 10, 255], (5 * W + 190) * 4); // dust
  return { width: W, height: H, rgba };
}

describe("buildSimple", () => {
  it("opaque bounds ignore stray key-out specks", () => {
    const W = 200;
    const rgba = new Uint8ClampedArray(W * W * 4);
    for (let y = 85; y < 115; y++) for (let x = 40; x < 160; x++) rgba[(y * W + x) * 4 + 3] = 255;
    rgba[(5 * W + 190) * 4 + 3] = 255; // lone speck far away
    expect(opaqueBounds(rgba, W, W)).toEqual({ x: 40, y: 85, w: 120, h: 30 });
    expect(opaqueBounds(new Uint8ClampedArray(W * W * 4), W, W)).toBeNull();
  });
  it("produces a 32x10 rifle sprite with an outline", () => {
    const r = rifleRender();
    const b = buildSimple(r.rgba, r.width, r.height, validateSpec({ kind: "item", subject: "rifle", size: 32 }));
    expect(b.width).toBe(32);
    expect(b.height).toBe(10); // 30/120*30 → 8 + 2 pad
    expect(b.rig).toBeNull();
    expect(b.anims).toEqual({});
    const idx = b.layers[0]!.indices;
    expect(idx[0]).toBe(0); // corner clear
    expect(idx[5 * 32 + 16]).not.toBe(0); // body opaque
  });
});

describe("item workspace round trip", () => {
  it("pick → sprite.png + phaser files; setEffects re-exports without regenerating", async () => {
    const provider: ImageProvider = { name: "fake", generate: async () => rifleRender() };
    const { dir, meta } = startCharacter(mkdtempSync(join(tmpdir(), "pixart-fx-")), { kind: "item", subject: "rifle", size: 32 });
    saveCandidates(dir, (await generateCandidates(provider, meta.spec, 1)).images);
    const { exported } = pickCandidate(dir, 0);
    for (const f of ["out/sprite.png", "out/phaser.json", "out/phaser.js"]) {
      expect(exported).toContain(f);
      expect(existsSync(join(dir, f))).toBe(true);
    }
    const m1 = JSON.parse(readFileSync(join(dir, "out/phaser.json"), "utf8")) as PhaserManifest;
    expect(m1).toMatchObject({ key: "rifle", kind: "item", width: 32, height: 10, animations: [], effects: [] });
    const r = setEffects(dir, "glow,float", "#ff8a00");
    expect(r.effects).toEqual(["glow", "float"]);
    expect(readMeta(dir)!.spec.effects).toEqual(["glow", "float"]);
    expect(readFileSync(join(dir, "out/phaser.js"), "utf8")).toContain("addGlow(0xff8a00, 4, 0, 1)");
  });
});
