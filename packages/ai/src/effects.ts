// Runtime effects as data, not baked pixels. Simple assets (pickups,
// projectiles, monsters, obstacles) get their sparkle from Phaser 4 filters
// and tweens at runtime, so the art stays a single clean sprite that artists
// can repaint without re-baking anything. This module emits:
//   - phaser.json  (machine-readable: agents/engines consume it)
//   - phaser.js    (paste-ready preload/add functions for a Phaser 4 scene)
// Filter API per Phaser 4.2.1 docs: sprite.enableFilters(), then
// sprite.filters.internal.addGlow(color, outer, inner, scale) /
// addColorMatrix() → .colorMatrix.brightness(v) / .hue(deg). WebGL only.

export type EffectId = "glow" | "glow-pulse" | "hit-flash" | "rainbow" | "float" | "spin" | "coin-flip" | "pulse";

export interface EffectDef {
  id: EffectId;
  label: string;
  /** "filter" = Phaser 4 filter (WebGL), "tween" = transform tween. */
  type: "filter" | "tween";
  blurb: string;
  /** Uses the asset's effect color. */
  colored?: boolean;
}

export const EFFECTS: EffectDef[] = [
  { id: "glow", label: "Glow", type: "filter", blurb: "Soft halo around the sprite", colored: true },
  { id: "glow-pulse", label: "Pulsing glow", type: "filter", blurb: "Halo that breathes in and out", colored: true },
  { id: "hit-flash", label: "Hit flash", type: "filter", blurb: "sprite.flash() blinks it white (damage)" },
  { id: "rainbow", label: "Rainbow", type: "filter", blurb: "Cycles hue (invincibility, rare loot)" },
  { id: "float", label: "Float", type: "tween", blurb: "Bobs gently up and down" },
  { id: "spin", label: "Spin", type: "tween", blurb: "Rotates continuously" },
  { id: "coin-flip", label: "Coin flip", type: "tween", blurb: "Flips around its vertical axis" },
  { id: "pulse", label: "Pulse", type: "tween", blurb: "Grows and shrinks slightly" },
];

const EFFECT_IDS = new Set<string>(EFFECTS.map((e) => e.id));

export function isEffectId(v: unknown): v is EffectId {
  return typeof v === "string" && EFFECT_IDS.has(v);
}

/** Normalize a user/agent effect list: known ids, deduped, stable order. */
export function normalizeEffects(raw: unknown): EffectId[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,]+/) : [];
  const bad = list.filter((v) => v !== "" && !isEffectId(v));
  if (bad.length) {
    throw new Error(`unknown effect: ${bad.join(", ")}. Fix: use ${EFFECTS.map((e) => e.id).join(", ")}.`);
  }
  // spin and coin-flip both own rotation/scaleX → keep one.
  const set = new Set(list as EffectId[]);
  if (set.has("spin") && set.has("coin-flip")) set.delete("spin");
  if (set.has("glow") && set.has("glow-pulse")) set.delete("glow");
  return EFFECTS.map((e) => e.id).filter((id) => set.has(id));
}

export function parseHexColor(hex: string | undefined, fallback = "#ffd479"): string {
  const h = (hex ?? fallback).trim();
  if (!/^#[0-9a-fA-F]{6}$/.test(h)) throw new Error(`bad color: ${hex}. Fix: use #rrggbb, e.g. #ffd479.`);
  return h.toLowerCase();
}

export interface PhaserAnimation {
  key: string;
  sheet: string;
  frameWidth: number;
  frameHeight: number;
  frames: number;
  frameRate: number;
  repeat: number;
  /** false = one-shot sequence triggered from game code (explode, defeat);
   * the sprite rests on frame 0 and `sprite.play<Key>()` runs it. */
  autoplay?: boolean;
  /** One-shot ending: "hold" the last frame (defeat) or "return" to rest. */
  end?: "hold" | "return";
}

export interface PhaserManifest {
  version: 1;
  engine: "phaser@4";
  key: string;
  kind: string;
  /** Static sprite (first frame for animated characters). */
  image: string;
  width: number;
  height: number;
  /** Suggested arcade body = opaque bounds. */
  body: { width: number; height: number; offsetX: number; offsetY: number };
  flipX: boolean;
  animations: PhaserAnimation[];
  effects: { id: EffectId; color?: string }[];
}

export function makeManifest(input: {
  key: string;
  kind: string;
  width: number;
  height: number;
  body: PhaserManifest["body"];
  animations?: PhaserAnimation[];
  effects?: EffectId[];
  color?: string;
  flipX?: boolean;
}): PhaserManifest {
  const color = parseHexColor(input.color);
  const effects = normalizeEffects(input.effects ?? []);
  return {
    version: 1,
    engine: "phaser@4",
    key: input.key,
    kind: input.kind,
    image: "sprite.png",
    width: input.width,
    height: input.height,
    body: input.body,
    flipX: input.flipX ?? false,
    animations: input.animations ?? [],
    effects: effects.map((id) => (EFFECTS.find((e) => e.id === id)!.colored ? { id, color } : { id })),
  };
}

/** "power-orb" → "PowerOrb". Always a valid JS identifier tail, even for
 * truncated slugs ("…-a-orb-") or keys that are all punctuation. */
export function pascal(key: string): string {
  const s = key
    .replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_, __, c: string) => c.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, "")
    .replace(/^[0-9]/, "_$&");
  return s || "Asset";
}

const hex0x = (c: string): string => `0x${c.slice(1)}`;

/** Filter padding (px) so a glow at outerStrength 6 is never clipped.
 * Phaser 4.2.1 setPaddingOverride(left, top, right, bottom) builds
 * Rectangle(left, top, right-left, bottom-top): to ENLARGE, left/top must be
 * negative (verified in the shipped source; (16,16,16,16) = zero-size box,
 * which made the sprite vanish). */
const GLOW_PAD = 16;

/** Paste-ready Phaser 4 code for one asset. Pure string; tests parse it. */
export function phaserSnippet(m: PhaserManifest): string {
  const name = pascal(m.key);
  const L: string[] = [];
  const files = [m.image, ...m.animations.map((a) => a.sheet)];
  L.push(`// Generated by pixart for Phaser 4 (${m.key}). Filters need the WebGL renderer.`);
  L.push(`// Files: ${files.join(", ")} (next to this file).`);
  L.push(`// Image URLs resolve relative to this module (new URL(..., import.meta.url)),`);
  L.push(`// so Vite/webpack bundle them and native ESM works too — import it from`);
  L.push(`// wherever the asset lives. Pass baseUrl to load from somewhere else.`);
  L.push(`const FILES = {`);
  // One literal new URL() per file: bundlers only rewrite static literals.
  for (const f of files) L.push(`  ${JSON.stringify(f)}: new URL(${JSON.stringify("./" + f)}, import.meta.url).href,`);
  L.push(`};`);
  L.push(`const urlFor = (file, baseUrl) => (baseUrl === undefined ? FILES[file] : baseUrl + file);`);
  L.push(``);
  L.push(`export const key = ${JSON.stringify(m.key)};`);
  L.push(`export const size = { width: ${m.width}, height: ${m.height} };`);
  L.push(`// Suggested Arcade body (opaque bounds of the art).`);
  L.push(`export const body = ${JSON.stringify(m.body)};`);
  L.push(`export const animations = ${JSON.stringify(m.animations.map((a) => a.key))};`);
  L.push(``);
  L.push(`export function preload${name}(scene, baseUrl) {`);
  L.push(`  scene.load.image(${JSON.stringify(m.key)}, urlFor(${JSON.stringify(m.image)}, baseUrl));`);
  for (const a of m.animations) {
    L.push(`  scene.load.spritesheet(${JSON.stringify(`${m.key}-${a.key}`)}, urlFor(${JSON.stringify(a.sheet)}, baseUrl), { frameWidth: ${a.frameWidth}, frameHeight: ${a.frameHeight} });`);
  }
  L.push(`}`);
  L.push(`export { preload${name} as preload };`);
  L.push(``);
  if (m.kind === "scene") {
    // Cut scene: centered on the camera at the largest whole-number scale
    // that fits (crisp pixels; use pixelArt: true in the game config).
    L.push(`export function show${name}(scene) {`);
    L.push(`  const cam = scene.cameras.main;`);
    L.push(`  const fit = Math.min(cam.width / ${m.width}, cam.height / ${m.height});`);
    L.push(`  return scene.add.image(cam.centerX, cam.centerY, ${JSON.stringify(m.key)})`);
    L.push(`    .setScale(fit >= 1 ? Math.floor(fit) : fit)`);
    L.push(`    .setScrollFactor(0)`);
    L.push(`    .setDepth(1000);`);
    L.push(`}`);
    L.push(`export { show${name} as show };`);
    return L.join("\n") + "\n";
  }
  L.push(`export function add${name}(scene, x, y) {`);
  const looping = m.animations.filter((a) => a.autoplay !== false);
  const triggered = m.animations.filter((a) => a.autoplay === false);
  for (const a of triggered) {
    const k = JSON.stringify(`${m.key}-${a.key}`);
    L.push(`  if (!scene.anims.exists(${k})) {`);
    L.push(`    scene.anims.create({ key: ${k}, frames: scene.anims.generateFrameNumbers(${k}, { start: 0, end: ${a.frames - 1} }), frameRate: ${a.frameRate}, repeat: ${a.repeat} });`);
    L.push(`  }`);
  }
  const first = looping[0];
  if (first) {
    for (const a of looping) {
      const k = JSON.stringify(`${m.key}-${a.key}`);
      L.push(`  if (!scene.anims.exists(${k})) {`);
      L.push(`    scene.anims.create({ key: ${k}, frames: scene.anims.generateFrameNumbers(${k}, { start: 0, end: ${a.frames - 1} }), frameRate: ${a.frameRate}, repeat: ${a.repeat} });`);
      L.push(`  }`);
    }
    const idle = m.animations.find((a) => a.key === "idle") ?? first;
    L.push(`  const sprite = scene.add.sprite(x, y, ${JSON.stringify(`${m.key}-${idle.key}`)});`);
    L.push(`  sprite.play(${JSON.stringify(`${m.key}-${idle.key}`)});`);
  } else if (triggered[0]) {
    // Rest on frame 0 of the sequence sheet so playing it never pops.
    L.push(`  const sprite = scene.add.sprite(x, y, ${JSON.stringify(`${m.key}-${triggered[0].key}`)}, 0);`);
  } else {
    L.push(`  const sprite = scene.add.sprite(x, y, ${JSON.stringify(m.key)});`);
  }
  // Rest = idle loop if there is one, else frame 0 of the first sheet (every
  // animation's frame 0 is the same base frame).
  const idle = looping.find((a) => a.key === "idle") ?? looping[0];
  const rest = idle
    ? `sprite.play(${JSON.stringify(`${m.key}-${idle.key}`)})`
    : triggered[0] ? `sprite.anims.stop(); sprite.setTexture(${JSON.stringify(`${m.key}-${triggered[0].key}`)}, 0)` : "";
  for (const a of triggered) {
    const k = JSON.stringify(`${m.key}-${a.key}`);
    const fn = `play${pascal(a.key)}`;
    if (a.end === "return" && rest) {
      L.push(`  // One-shot, then back to rest: sprite.${fn}()`);
      L.push(`  sprite.${fn} = () => { sprite.play(${k}); sprite.once("animationcomplete-" + ${k}, () => { ${rest}; }); return sprite; };`);
    } else {
      L.push(`  // One-shot, holds the last frame: e.g. on death → sprite.flash?.(); sprite.${fn}()`);
      L.push(`  sprite.${fn} = () => sprite.play(${k});`);
    }
  }
  if (m.flipX) L.push(`  sprite.setFlipX(true);`);
  const filters = m.effects.filter((e) => EFFECTS.find((d) => d.id === e.id)!.type === "filter");
  if (filters.length) L.push(`  sprite.enableFilters();`);
  for (const e of m.effects) {
    switch (e.id) {
      case "glow":
        L.push(`  const glow = sprite.filters.internal.addGlow(${hex0x(e.color!)}, 4, 0, 1);`);
        L.push(`  glow.setPaddingOverride(-${GLOW_PAD}, -${GLOW_PAD}, ${GLOW_PAD}, ${GLOW_PAD}); // room for the halo past the sprite edge`);
        break;
      case "glow-pulse":
        L.push(`  const glow = sprite.filters.internal.addGlow(${hex0x(e.color!)}, 2, 0, 1);`);
        // Auto padding is sized for the starting strength; the pulse grows
        // past it and gets clipped to a box (seen in real Phaser 4.2.1).
        L.push(`  glow.setPaddingOverride(-${GLOW_PAD}, -${GLOW_PAD}, ${GLOW_PAD}, ${GLOW_PAD}); // room for the largest pulse`);
        L.push(`  scene.tweens.add({ targets: glow, outerStrength: 6, duration: 600, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });`);
        break;
      case "hit-flash":
        L.push(`  const flashMatrix = sprite.filters.internal.addColorMatrix();`);
        L.push(`  // Call sprite.flash() when it takes damage.`);
        L.push(`  sprite.flash = (ms = 80) => {`);
        L.push(`    flashMatrix.colorMatrix.brightness(2.5);`);
        L.push(`    scene.time.delayedCall(ms, () => flashMatrix.colorMatrix.brightness(1));`);
        L.push(`  };`);
        break;
      case "rainbow":
        L.push(`  const hueMatrix = sprite.filters.internal.addColorMatrix();`);
        L.push(`  let hue = 0;`);
        L.push(`  const cycleHue = () => { hue = (hue + 4) % 360; hueMatrix.colorMatrix.hue(hue); };`);
        L.push(`  scene.events.on("update", cycleHue);`);
        L.push(`  sprite.once("destroy", () => scene.events.off("update", cycleHue));`);
        break;
      case "float": {
        const amp = Math.max(2, Math.round(m.height * 0.15));
        L.push(`  scene.tweens.add({ targets: sprite, y: y - ${amp}, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });`);
        break;
      }
      case "spin":
        L.push(`  scene.tweens.add({ targets: sprite, angle: 360, duration: 1200, repeat: -1 });`);
        break;
      case "coin-flip":
        L.push(`  scene.tweens.add({ targets: sprite, scaleX: -1, duration: 450, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });`);
        break;
      case "pulse":
        L.push(`  scene.tweens.add({ targets: sprite, scale: 1.12, duration: 500, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });`);
        break;
    }
  }
  L.push(`  return sprite;`);
  L.push(`}`);
  L.push(`export { add${name} as add };`);
  L.push(``);
  L.push(`// Arcade physics body (opaque bounds): scene.physics.add.existing(sprite);`);
  L.push(`// sprite.body.setSize(${m.body.width}, ${m.body.height}).setOffset(${m.body.offsetX}, ${m.body.offsetY});`);
  return L.join("\n") + "\n";
}

/** TypeScript declarations for phaserSnippet() output (written as
 * phaser.d.ts next to phaser.js so `import … from "./out/phaser.js"` type-
 * checks in strict TS projects without allowJs). */
export function phaserTypes(m: PhaserManifest): string {
  const name = pascal(m.key);
  const L: string[] = [];
  L.push(`// Generated by pixart — types for phaser.js (${m.key}).`);
  L.push(`type Scene = import("phaser").Scene;`);
  L.push(`export declare const key: ${JSON.stringify(m.key)};`);
  L.push(`export declare const size: { width: number; height: number };`);
  L.push(`export declare const body: { width: number; height: number; offsetX: number; offsetY: number };`);
  L.push(`export declare const animations: readonly string[];`);
  L.push(`/** Queue this asset's images. baseUrl overrides the module-relative URLs (must end in "/"). */`);
  L.push(`export declare function preload${name}(scene: Scene, baseUrl?: string): void;`);
  L.push(`export { preload${name} as preload };`);
  if (m.kind === "scene") {
    L.push(`/** Centered, integer-scaled, fixed to the camera. */`);
    L.push(`export declare function show${name}(scene: Scene): import("phaser").GameObjects.Image;`);
    L.push(`export { show${name} as show };`);
    return L.join("\n") + "\n";
  }
  const extras: string[] = [];
  for (const a of m.animations.filter((x) => x.autoplay === false)) extras.push(`  play${pascal(a.key)}(): this;`);
  if (m.effects.some((e) => e.id === "hit-flash")) extras.push(`  flash(ms?: number): void;`);
  L.push(`export type ${name}Sprite = import("phaser").GameObjects.Sprite${extras.length ? ` & {\n${extras.join("\n")}\n}` : ""};`);
  L.push(`export declare function add${name}(scene: Scene, x: number, y: number): ${name}Sprite;`);
  L.push(`export { add${name} as add };`);
  return L.join("\n") + "\n";
}
