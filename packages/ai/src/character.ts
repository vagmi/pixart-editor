// CharacterSpec: the structured "what to make" that the studio Create form,
// the `pixart create` CLI, and agent skills all share. buildPrompt() owns
// every prompt-engineering trick we learned (solid backdrop for key-out,
// separated legs for auto-rig, thick outline for small sizes), so neither
// artists nor agents need to write prompts. Pure + serializable.
//
// Kinds: humanoid/quadruped are *characters* (leg split + rig + baked
// walk). monster/item/obstacle are *simple assets*: one tight-cropped
// sprite whose motion/sparkle comes from Phaser filters + tweens (effects).
import { normalizeEffects, parseHexColor, type EffectId } from "./effects.js";

export type CharacterKind = "humanoid" | "quadruped" | "monster" | "item" | "obstacle";
export type CharacterView = "side";
export type CharacterStyle = "chunky16" | "nes8" | "gba" | "hd";
export type CharacterProportions = "default" | "chibi" | "heroic";

export interface CharacterSpec {
  kind: CharacterKind;
  /** Preset id ("pug", "knight") or free text ("axolotl"). */
  subject: string;
  /** Optional short extras: "red scarf, glowing eyes". */
  details?: string;
  /** Final sprite edge in pixels (square). */
  size: number;
  view: CharacterView;
  style: CharacterStyle;
  proportions: CharacterProportions;
  /** Rich appearance text (usually from enhanceSpec / the ✨ button).
   * Replaces subject + details in the prompt; pipeline clauses (view,
   * legs, backdrop) are still appended, so it can never break auto-rig. */
  description?: string;
  /** Escape hatch: replaces the compiled prompt verbatim. */
  promptOverride?: string;
  /** Runtime Phaser effects (filters/tweens). Defaults from the preset. */
  effects?: EffectId[];
  /** #rrggbb for colored effects (glow). Defaults from the preset. */
  effectColor?: string;
}

export interface Preset {
  id: string;
  label: string;
  /** Noun phrase spliced into the prompt. */
  phrase: string;
  /** Default runtime effects for this preset. */
  effects?: EffectId[];
  /** Default effect color. */
  color?: string;
}

export interface KindInfo {
  id: CharacterKind;
  label: string;
  blurb: string;
  /** characters are rigged + animated; assets are single sprites + effects. */
  group: "character" | "asset";
  /** Section title for the subject picker. */
  subjectLabel: string;
  sizes: number[];
  defaultSize: number;
  defaultSubject: string;
  /** Size means sprite height (characters) or longest side (assets). */
  sizeHint: string;
}

export const QUADRUPED_SUBJECTS: Preset[] = [
  { id: "dog", label: "Dog", phrase: "friendly dog" },
  { id: "pug", label: "Pug", phrase: "cute fawn pug dog with a curled tail" },
  { id: "cat", label: "Cat", phrase: "cat" },
  { id: "fox", label: "Fox", phrase: "orange fox with a bushy tail" },
  { id: "wolf", label: "Wolf", phrase: "grey wolf" },
  { id: "horse", label: "Horse", phrase: "brown horse with a dark mane" },
  { id: "bear", label: "Bear", phrase: "brown bear" },
  { id: "lion", label: "Lion", phrase: "lion with a full mane" },
  { id: "deer", label: "Deer", phrase: "deer with small antlers" },
  { id: "boar", label: "Boar", phrase: "wild boar with tusks" },
];

export const HUMANOID_SUBJECTS: Preset[] = [
  { id: "knight", label: "Knight", phrase: "knight in steel armor with a sword" },
  { id: "wizard", label: "Wizard", phrase: "wizard in a long robe and pointed hat with a staff" },
  { id: "rogue", label: "Rogue", phrase: "hooded rogue with a dagger" },
  { id: "archer", label: "Archer", phrase: "archer in a green tunic with a bow" },
  { id: "villager", label: "Villager", phrase: "village farmer in simple clothes" },
  { id: "robot", label: "Robot", phrase: "small boxy robot" },
  { id: "skeleton", label: "Skeleton", phrase: "skeleton warrior" },
  { id: "ninja", label: "Ninja", phrase: "ninja in dark clothes" },
  { id: "princess", label: "Princess", phrase: "princess in a short dress with a tiara" },
  { id: "orc", label: "Orc", phrase: "green orc brute with an axe" },
];

export const MONSTER_SUBJECTS: Preset[] = [
  { id: "slime", label: "Slime", phrase: "green gelatinous slime blob with big eyes" },
  { id: "bat", label: "Bat", phrase: "cave bat with spread leathery wings", effects: ["float"] },
  { id: "eyeball", label: "Floating eye", phrase: "floating eyeball monster with small bat wings", effects: ["float"] },
  { id: "ghost", label: "Ghost", phrase: "small white ghost with a wispy tail", effects: ["float", "glow"], color: "#bfe8ff" },
  { id: "skull", label: "Flaming skull", phrase: "flaming skull", effects: ["float", "glow"], color: "#ff8a00" },
  { id: "drone", label: "Drone", phrase: "hovering combat drone with a single red eye lens", effects: ["float", "hit-flash"] },
  { id: "beetle", label: "Beetle", phrase: "armored beetle with a shiny shell", effects: ["hit-flash"] },
  { id: "crab", label: "Crab", phrase: "red armored crab with big claws", effects: ["hit-flash"] },
  { id: "mushroom", label: "Mushroom", phrase: "angry mushroom creature with stubby feet", effects: ["hit-flash"] },
  { id: "alien", label: "Alien crawler", phrase: "bulbous alien crawler with tentacles", effects: ["hit-flash"] },
];

export const ITEM_SUBJECTS: Preset[] = [
  { id: "powerup", label: "Power-up capsule", phrase: "winged metal power-up capsule with a glowing core", effects: ["float", "glow-pulse"], color: "#ffd479" },
  { id: "orb", label: "Energy orb", phrase: "glowing round energy orb", effects: ["float", "glow-pulse"], color: "#7df9ff" },
  { id: "coin", label: "Coin", phrase: "shiny gold coin", effects: ["coin-flip"], color: "#ffd479" },
  { id: "gem", label: "Gem", phrase: "faceted blue gem", effects: ["float", "glow"], color: "#59a8ff" },
  { id: "heart", label: "Heart", phrase: "red heart health pickup", effects: ["pulse"] },
  { id: "key", label: "Key", phrase: "ornate golden key", effects: ["float"] },
  { id: "potion", label: "Potion", phrase: "round glass potion bottle with red liquid", effects: ["float"] },
  { id: "rifle", label: "Rifle", phrase: "military assault rifle" },
  { id: "pistol", label: "Blaster", phrase: "sci-fi blaster pistol" },
  { id: "launcher", label: "Rocket launcher", phrase: "shoulder rocket launcher" },
  { id: "sword", label: "Sword", phrase: "steel sword with a leather grip" },
  { id: "bullet", label: "Energy bullet", phrase: "glowing elongated energy bullet", effects: ["glow"], color: "#7df9ff" },
  { id: "fireball", label: "Fireball", phrase: "fireball with a short flame trail", effects: ["glow"], color: "#ff8a00" },
  { id: "ammo", label: "Ammo box", phrase: "military ammo box", effects: ["float"] },
];

export const OBSTACLE_SUBJECTS: Preset[] = [
  { id: "crate", label: "Crate", phrase: "wooden crate with metal corners" },
  { id: "barrel", label: "Explosive barrel", phrase: "red explosive barrel with a hazard symbol", effects: ["hit-flash"] },
  { id: "spikes", label: "Spikes", phrase: "row of metal floor spikes" },
  { id: "rock", label: "Boulder", phrase: "large grey boulder" },
  { id: "sandbags", label: "Sandbags", phrase: "stacked sandbag barricade" },
  { id: "block", label: "Steel block", phrase: "riveted steel block" },
  { id: "turret", label: "Wall turret", phrase: "wall-mounted gun turret", effects: ["hit-flash"] },
  { id: "fence", label: "Fence", phrase: "broken wooden fence" },
  { id: "cactus", label: "Cactus", phrase: "desert cactus" },
  { id: "log", label: "Log", phrase: "fallen tree log" },
];

export const STYLES: (Preset & { id: CharacterStyle })[] = [
  { id: "chunky16", label: "16-bit", phrase: "chunky 16-bit pixel-art game sprite, simplified shapes, high contrast" },
  { id: "nes8", label: "8-bit", phrase: "8-bit NES-era pixel-art game sprite, very few colors, bold blocky shapes" },
  { id: "gba", label: "Handheld", phrase: "Game Boy Advance era pixel-art game sprite, bright saturated colors, soft shading" },
  { id: "hd", label: "Detailed", phrase: "detailed modern pixel-art game sprite, rich shading" },
];

export const PROPORTIONS: (Preset & { id: CharacterProportions })[] = [
  { id: "default", label: "Default", phrase: "" },
  { id: "chibi", label: "Chibi", phrase: "chibi proportions, oversized head, short stubby limbs" },
  { id: "heroic", label: "Heroic", phrase: "heroic proportions, tall and athletic" },
];

export const SIZES = [32, 48, 64, 96, 128] as const;

export const KINDS: KindInfo[] = [
  { id: "humanoid", label: "Humanoid", blurb: "Knights, wizards, robots — rigged walk", group: "character", subjectLabel: "Class", sizes: [32, 48, 64, 96, 128], defaultSize: 64, defaultSubject: "knight", sizeHint: "Height of the character in pixels." },
  { id: "quadruped", label: "Quadruped", blurb: "Dogs, cats, horses — rigged walk + gallop", group: "character", subjectLabel: "Animal", sizes: [32, 48, 64, 96, 128], defaultSize: 64, defaultSubject: "dog", sizeHint: "Height of the character in pixels." },
  { id: "monster", label: "Monster", blurb: "Slimes, bats, drones — sprite + effects", group: "asset", subjectLabel: "Monster", sizes: [16, 24, 32, 48, 64, 96, 128], defaultSize: 48, defaultSubject: "slime", sizeHint: "Longest side in pixels (sprite is cropped tight)." },
  { id: "item", label: "Item", blurb: "Power-ups, weapons, coins, projectiles", group: "asset", subjectLabel: "Item", sizes: [16, 24, 32, 48, 64], defaultSize: 24, defaultSubject: "powerup", sizeHint: "Longest side in pixels (sprite is cropped tight)." },
  { id: "obstacle", label: "Obstacle", blurb: "Crates, barrels, spikes, turrets", group: "asset", subjectLabel: "Obstacle", sizes: [16, 24, 32, 48, 64, 96], defaultSize: 32, defaultSubject: "crate", sizeHint: "Longest side in pixels (sprite is cropped tight)." },
];

export function kindInfo(kind: CharacterKind): KindInfo {
  const k = KINDS.find((x) => x.id === kind);
  if (!k) throw new Error(`bad kind: ${String(kind)}. Fix: use ${KINDS.map((x) => x.id).join(", ")}.`);
  return k;
}

/** Characters get leg split + rig + baked clips; assets do not. */
export function isRigged(kind: CharacterKind): boolean {
  return kind === "humanoid" || kind === "quadruped";
}

/** Preset matching the spec's subject, if any. */
export function presetFor(spec: Pick<CharacterSpec, "kind" | "subject">): Preset | undefined {
  return subjectsFor(spec.kind).find((p) => p.id === spec.subject.toLowerCase());
}
export const VIEWS: { id: CharacterView; label: string; ready: boolean }[] = [
  { id: "side", label: "Side", ready: true },
];

/** Example details shown as one-click chips in the studio. */
export const DETAIL_HINTS: Record<CharacterKind, string[]> = {
  humanoid: ["red cape", "glowing eyes", "golden armor", "big hat", "bandana", "backpack"],
  quadruped: ["spotted coat", "red collar", "fluffy tail", "battle scars", "armored saddle", "snowy fur"],
  monster: ["glowing eyes", "spiky", "armored", "toxic green", "one big eye", "metal plating"],
  item: ["gold trim", "glowing core", "letter emblem", "futuristic", "rusty", "crystal"],
  obstacle: ["rusty", "mossy", "metal bands", "cracked", "hazard stripes", "sci-fi"],
};

export const DEFAULT_SPEC: CharacterSpec = {
  kind: "quadruped",
  subject: "dog",
  size: 64,
  view: "side",
  style: "chunky16",
  proportions: "default",
};

export function subjectsFor(kind: CharacterKind): Preset[] {
  switch (kind) {
    case "humanoid": return HUMANOID_SUBJECTS;
    case "quadruped": return QUADRUPED_SUBJECTS;
    case "monster": return MONSTER_SUBJECTS;
    case "item": return ITEM_SUBJECTS;
    case "obstacle": return OBSTACLE_SUBJECTS;
  }
}

function fail(msg: string): never {
  throw new Error(msg);
}

/** Fill defaults + validate. Throws with a `Fix:` line on bad input. */
export function validateSpec(raw: Partial<CharacterSpec>): CharacterSpec {
  const given = stripUndefined(raw);
  const kind = (given.kind ?? DEFAULT_SPEC.kind) as CharacterKind;
  if (!KINDS.some((k) => k.id === kind)) {
    fail(`bad kind: ${String(kind)}. Fix: use ${KINDS.map((k) => k.id).join(", ")}.`);
  }
  const info = kindInfo(kind);
  const spec: CharacterSpec = {
    ...DEFAULT_SPEC,
    subject: info.defaultSubject,
    size: info.defaultSize,
    ...given,
    kind,
  };
  if (typeof spec.subject !== "string" || !spec.subject.trim()) {
    fail(`missing subject. Fix: pick a preset (${subjectsFor(spec.kind).map((p) => p.id).join(", ")}) or describe one.`);
  }
  spec.subject = spec.subject.trim().slice(0, 120);
  if (spec.details !== undefined) spec.details = String(spec.details).trim().slice(0, 300) || undefined;
  if (spec.description !== undefined) spec.description = cleanDescription(String(spec.description)) || undefined;
  if (!Number.isInteger(spec.size) || spec.size < 16 || spec.size > 256) {
    fail(`bad size: ${spec.size}. Fix: use one of ${info.sizes.join(", ")}.`);
  }
  if (!VIEWS.some((v) => v.id === spec.view)) fail(`unsupported view: ${spec.view}. Fix: use "side" (others coming).`);
  if (!STYLES.some((s) => s.id === spec.style)) fail(`bad style: ${spec.style}. Fix: use one of ${STYLES.map((s) => s.id).join(", ")}.`);
  if (!PROPORTIONS.some((p) => p.id === spec.proportions)) {
    fail(`bad proportions: ${spec.proportions}. Fix: use one of ${PROPORTIONS.map((p) => p.id).join(", ")}.`);
  }
  const preset = presetFor(spec);
  spec.effects = normalizeEffects(spec.effects ?? preset?.effects ?? []);
  spec.effectColor = parseHexColor(spec.effectColor ?? preset?.color);
  return spec;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Preset phrase for an id, or the free text itself. */
export function subjectPhrase(spec: Pick<CharacterSpec, "kind" | "subject">): string {
  return presetFor(spec)?.phrase ?? spec.subject;
}

/** Kind-specific framing clauses. Characters need separated legs for the
 * auto-rig; simple assets need one isolated, readable object. */
function kindClauses(spec: CharacterSpec): string[] {
  switch (spec.kind) {
    case "quadruped":
      return [
        "full body in strict side view facing right, standing on all fours",
        "all four legs clearly separated with visible background gaps between them, all paws touching the ground",
      ];
    case "humanoid":
      return [
        "full body in strict side view facing right, walking mid-stride",
        "both legs clearly apart with a visible background gap between them, feet on the ground, arms close to the body",
      ];
    case "monster":
      return ["full body in side view facing left as a side-scroller enemy", "compact, instantly readable silhouette"];
    case "item":
      return ["single isolated game item in side view", "not held by anyone, nothing else in the frame"];
    case "obstacle":
      return ["single isolated side-scroller obstacle seen straight from the side", "solid, chunky, readable shape, nothing else in the frame"];
  }
}

/**
 * Compile a spec into the generation prompt. Encodes pipeline requirements:
 * - solid magenta backdrop → keyOutBackground() works
 * - side view, facing right, legs separated → splitQuadruped/splitBiped work
 * - thick dark outline at small sizes → detail survives the downscale
 */
export function buildPrompt(spec: CharacterSpec): string {
  if (spec.promptOverride?.trim()) return spec.promptOverride.trim();
  const style = STYLES.find((s) => s.id === spec.style)!;
  const props = PROPORTIONS.find((p) => p.id === spec.proportions)!;
  const parts: string[] = spec.description
    ? [`${style.phrase} of ${spec.description}`]
    : [`${style.phrase} of a ${subjectPhrase(spec)}`];
  if (spec.details && !spec.description) parts.push(spec.details);
  parts.push(...kindClauses(spec));
  const rigged = isRigged(spec.kind);
  if (props.phrase && spec.kind !== "item" && spec.kind !== "obstacle") parts.push(props.phrase);
  if (spec.size <= 48) parts.push("very simple readable silhouette, large features, thick dark outline");
  else parts.push(`thick dark outlines around the whole ${rigged || spec.kind === "monster" ? "body" : "object"}`);
  parts.push(
    `single ${rigged ? "character" : spec.kind} centered with margin on a solid flat ${backdropFor(spec).phrase}`,
    "no shadow, no ground, no text, no border, square composition",
  );
  return parts.join(", ");
}

/** Subjects in these hues collide with a magenta backdrop (a red squid
 * lost its body on #FF00FF) → use green. */
const MAGENTA_CLASH = /\b(magenta|pink|fuchsia|purple|violet|lilac|lavender|mauve|rose|crimson|red|scarlet|ruby|maroon|cherry|blood|burgundy|raspberry)\b/i;
/** Subjects in these hues collide with a green backdrop. */
const GREEN_CLASH = /\b(green|lime|emerald|jade|olive|mint|toxic|moss|mossy|leaf|leafy|grass|slime|goblin|frog|zombie|cactus|acid)\b/i;

/** Flat key-out backdrop that contrasts with the subject's named colors:
 * magenta by default, green for red/pink/purple subjects, blue when the
 * subject mixes both families (e.g. "red and green"). Preset phrases count. */
export function backdropFor(spec: Pick<CharacterSpec, "subject" | "details" | "description"> & { kind?: CharacterKind }): { hex: string; phrase: string } {
  const preset = spec.kind ? presetFor({ kind: spec.kind, subject: spec.subject })?.phrase : undefined;
  const text = [spec.subject, preset, spec.details, spec.description].filter(Boolean).join(" ");
  const warm = MAGENTA_CLASH.test(text);
  const green = GREEN_CLASH.test(text);
  if (warm && green) return { hex: "#0000FF", phrase: "pure blue background (#0000FF)" };
  if (warm) return { hex: "#00FF00", phrase: "lime green background (#00FF00)" };
  return { hex: "#FF00FF", phrase: "magenta background (#FF00FF)" };
}

/** Human-readable one-liner for the UI ("64px 16-bit pug, side view"). */
export function describeSpec(spec: CharacterSpec): string {
  const style = STYLES.find((s) => s.id === spec.style)?.label ?? spec.style;
  const preset = presetFor(spec);
  const subject = preset ? preset.label.toLowerCase() : spec.subject;
  const extra = spec.details ? ` (${spec.details})` : "";
  const fx = spec.effects?.length ? ` + ${spec.effects.join(", ")}` : "";
  return isRigged(spec.kind)
    ? `${spec.size}px ${style} ${subject}${extra}, side view${fx}`
    : `${spec.size}px ${style} ${spec.kind} — ${subject}${extra}${fx}`;
}

/** Filesystem-safe slug: "Cute Pug!" → "cute-pug". */
export function slugify(text: string): string {
  const s = text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return s || "character";
}

/**
 * Best-effort parse of a one-line description ("a cute little pug") into a
 * spec seed: picks kind + preset subject by keyword, keeps the rest as
 * details. Powers the gallery quick-create bar.
 */
/** Extra keywords → kind, for free text that matches no preset id. */
const KIND_WORDS: [CharacterKind, string[]][] = [
  ["item", ["gun", "weapon", "pickup", "powerup", "capsule", "projectile", "laser", "missile", "rocket", "bomb", "grenade", "shield", "ring", "crown", "treasure", "star", "chest", "item", "ball"]],
  ["obstacle", ["obstacle", "box", "wall", "platform", "trap", "mine", "door", "pillar", "tree", "bush", "pipe", "hazard"]],
  ["monster", ["monster", "enemy", "creature", "blob", "zombie", "demon", "spider", "snake", "worm", "jellyfish", "bird", "insect", "robot drone", "boss"]],
  ["quadruped", ["puppy", "kitten", "pony", "tiger", "cow", "pig", "goat", "sheep", "rabbit", "dragon", "lizard", "animal"]],
];

/** Adjectives → runtime effects ("a floating glowing orb" → float + glow). */
const EFFECT_WORDS: [EffectId, string[]][] = [
  ["float", ["floating", "hovering", "levitating", "flying", "bobbing"]],
  ["glow-pulse", ["pulsing", "throbbing", "breathing"]],
  ["glow", ["glowing", "shiny", "shining", "radiant", "luminous", "magic", "magical"]],
  ["spin", ["spinning", "rotating", "whirling"]],
  ["rainbow", ["rainbow", "prismatic", "invincible"]],
  ["pulse", ["beating"]],
];

export function guessSpec(text: string): Partial<CharacterSpec> {
  const base = guessKindAndSubject(text);
  const words: string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const inferred = EFFECT_WORDS.filter(([, ws]) => ws.some((w) => words.includes(w))).map(([id]) => id);
  if (inferred.length === 0) return base;
  const preset = base.kind && base.subject ? presetFor({ kind: base.kind, subject: base.subject }) : undefined;
  return { ...base, effects: normalizeEffects([...(preset?.effects ?? []), ...inferred]) };
}

function guessKindAndSubject(text: string): Partial<CharacterSpec> {
  const words: string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const has = (id: string): boolean => words.includes(id) || words.includes(id + "s");
  const cleaned = text.trim().replace(/^(an?|the)\s+/i, "").replace(/\s+for (a|my) game\.?$/i, "");
  // 1) An exact preset id wins (characters first: "pug" beats "ball").
  for (const k of ["quadruped", "humanoid", "monster", "item", "obstacle"] as CharacterKind[]) {
    const preset = subjectsFor(k).find((p) => has(p.id));
    if (preset) {
      const rest = cleaned.replace(new RegExp(`\\b${preset.id}s?\\b`, "i"), "").replace(/\s+/g, " ").trim();
      return { kind: k, subject: preset.id, details: rest || undefined };
    }
  }
  // 2) Otherwise a kind keyword decides; humanoid is the fallback.
  const hit = KIND_WORDS.find(([, ws]) => ws.some((w) => has(w)));
  return { kind: hit?.[0] ?? "humanoid", subject: cleaned || DEFAULT_SPEC.subject };
}

// --- Prompt enhancement (LLM writes appearance only) -----------------------

/** Pipeline-owned words the enhancer must not emit: view, pose, framing,
 * backdrop and style are fixed by buildPrompt() for key-out + auto-rig. */
const PIPELINE_WORDS = /\b(side[- ]view|front[- ]view|facing (left|right|forward|the viewer)|background|backdrop|pixel[- ]art|sprite|8-bit|16-bit|camera|centered|pose|shadow)\b/i;

/** Normalize an enhancer reply: one line, no wrapping quotes/labels, no
 * pipeline clauses (dropped sentence-by-sentence), <= 400 chars. */
export function cleanDescription(text: string): string {
  let t = text.replace(/\s+/g, " ").trim();
  t = t.replace(/^(description|character|output)\s*:\s*/i, "").replace(/^["'`]+|["'`]+$/g, "").trim();
  // The first clause carries the subject: never drop it.
  const kept = t.split(/(?<=[.;])\s+|,\s+/).filter((part, i) => part && (i === 0 || !PIPELINE_WORDS.test(part)));
  t = kept.join(", ").replace(/[.;,]+$/g, "").replace(/\.,/g, ",").trim();
  return t.slice(0, 400);
}

const ENHANCE_NOUN: Record<CharacterKind, string> = {
  humanoid: "humanoid character",
  quadruped: "four-legged animal",
  monster: "monster enemy",
  item: "game item (pickup, weapon or projectile)",
  obstacle: "obstacle or prop",
};

/** System + user text for the enhancer call (pure, so it is testable). */
export function buildEnhanceRequest(spec: CharacterSpec): { system: string; user: string } {
  const props = PROPORTIONS.find((p) => p.id === spec.proportions)!;
  const style = STYLES.find((s) => s.id === spec.style)!;
  const system = [
    "You write appearance descriptions for game characters that an image model will draw as small pixel-art sprites.",
    `Describe ONLY how the ${ENHANCE_NOUN[spec.kind]} looks: ${isRigged(spec.kind) || spec.kind === "monster" ? "species/body type, " : "shape, "}colors (name 2-4 main colors), materials, ${isRigged(spec.kind) ? "clothing or markings" : "markings or trim"}, one or two distinctive features.`,
    `It will be ${spec.size}px ${isRigged(spec.kind) ? "tall" : "across its longest side"}, so prefer bold, readable features over fine detail.`,
    "Never mention camera angle, view, pose, background, lighting, shadow, art style, pixels or sprites — those are fixed elsewhere.",
    "Keep everything the user asked for; invent tasteful specifics only where they were vague.",
    "Reply with a single noun phrase starting with 'a' or 'an', at most 45 words, no quotes, no preamble.",
  ].join(" ");
  const user = [
    `${kindInfo(spec.kind).subjectLabel}: ${subjectPhrase(spec)}.`,
    spec.details ? `User's extra wishes: ${spec.details}.` : "",
    props.phrase ? `Proportions: ${props.phrase}.` : "",
    `Target look: ${style.label} era.`,
  ].filter(Boolean).join(" ");
  return { system, user };
}
