// CharacterSpec: the structured "what to make" that the studio Create form,
// the `pixart create` CLI, and agent skills all share. buildPrompt() owns
// every prompt-engineering trick we learned (solid backdrop for key-out,
// separated legs for auto-rig, thick outline for small sizes), so neither
// artists nor agents need to write prompts. Pure + serializable.

export type CharacterKind = "humanoid" | "quadruped";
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
}

export interface Preset {
  id: string;
  label: string;
  /** Noun phrase spliced into the prompt. */
  phrase: string;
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
export const VIEWS: { id: CharacterView; label: string; ready: boolean }[] = [
  { id: "side", label: "Side", ready: true },
];

/** Example details shown as one-click chips in the studio. */
export const DETAIL_HINTS: Record<CharacterKind, string[]> = {
  humanoid: ["red cape", "glowing eyes", "golden armor", "big hat", "bandana", "backpack"],
  quadruped: ["spotted coat", "red collar", "fluffy tail", "battle scars", "armored saddle", "snowy fur"],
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
  return kind === "humanoid" ? HUMANOID_SUBJECTS : QUADRUPED_SUBJECTS;
}

function fail(msg: string): never {
  throw new Error(msg);
}

/** Fill defaults + validate. Throws with a `Fix:` line on bad input. */
export function validateSpec(raw: Partial<CharacterSpec>): CharacterSpec {
  const spec: CharacterSpec = { ...DEFAULT_SPEC, ...stripUndefined(raw) };
  if (spec.kind !== "humanoid" && spec.kind !== "quadruped") {
    fail(`bad kind: ${String(spec.kind)}. Fix: use "humanoid" or "quadruped".`);
  }
  if (typeof spec.subject !== "string" || !spec.subject.trim()) {
    fail(`missing subject. Fix: pick a preset (${subjectsFor(spec.kind).map((p) => p.id).join(", ")}) or describe one.`);
  }
  spec.subject = spec.subject.trim().slice(0, 120);
  if (spec.details !== undefined) spec.details = String(spec.details).trim().slice(0, 300) || undefined;
  if (spec.description !== undefined) spec.description = cleanDescription(String(spec.description)) || undefined;
  if (!Number.isInteger(spec.size) || spec.size < 16 || spec.size > 256) {
    fail(`bad size: ${spec.size}. Fix: use one of ${SIZES.join(", ")}.`);
  }
  if (!VIEWS.some((v) => v.id === spec.view)) fail(`unsupported view: ${spec.view}. Fix: use "side" (others coming).`);
  if (!STYLES.some((s) => s.id === spec.style)) fail(`bad style: ${spec.style}. Fix: use one of ${STYLES.map((s) => s.id).join(", ")}.`);
  if (!PROPORTIONS.some((p) => p.id === spec.proportions)) {
    fail(`bad proportions: ${spec.proportions}. Fix: use one of ${PROPORTIONS.map((p) => p.id).join(", ")}.`);
  }
  return spec;
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** Preset phrase for an id, or the free text itself. */
export function subjectPhrase(spec: Pick<CharacterSpec, "kind" | "subject">): string {
  const hit = [...QUADRUPED_SUBJECTS, ...HUMANOID_SUBJECTS].find((p) => p.id === spec.subject.toLowerCase());
  return hit ? hit.phrase : spec.subject;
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
  if (spec.kind === "quadruped") {
    parts.push(
      "full body in strict side view facing right, standing on all fours",
      "all four legs clearly separated with visible background gaps between them, all paws touching the ground",
    );
  } else {
    parts.push(
      "full body in strict side view facing right, walking mid-stride",
      "both legs clearly apart with a visible background gap between them, feet on the ground, arms close to the body",
    );
  }
  if (props.phrase) parts.push(props.phrase);
  if (spec.size <= 48) parts.push("very simple readable silhouette, large features, thick dark outline");
  else parts.push("thick dark outlines around the whole body");
  parts.push(
    `single character centered with margin on a solid flat ${backdropFor(spec).phrase}`,
    "no shadow, no ground, no text, no border, square composition",
  );
  return parts.join(", ");
}

const PINKISH = /\b(magenta|pink|fuchsia|purple|violet|lilac|lavender|mauve|rose|crimson)\b/i;

/** Flat key-out backdrop that cannot collide with the character's colors:
 * magenta by default, lime green when the character is pink/purple. */
export function backdropFor(spec: Pick<CharacterSpec, "subject" | "details" | "description">): { hex: string; phrase: string } {
  const text = [spec.subject, spec.details, spec.description].filter(Boolean).join(" ");
  return PINKISH.test(text)
    ? { hex: "#00FF00", phrase: "lime green background (#00FF00)" }
    : { hex: "#FF00FF", phrase: "magenta background (#FF00FF)" };
}

/** Human-readable one-liner for the UI ("64px 16-bit pug, side view"). */
export function describeSpec(spec: CharacterSpec): string {
  const style = STYLES.find((s) => s.id === spec.style)?.label ?? spec.style;
  const preset = subjectsFor(spec.kind).find((p) => p.id === spec.subject.toLowerCase());
  const subject = preset ? preset.label.toLowerCase() : spec.subject;
  const extra = spec.details ? ` (${spec.details})` : "";
  return `${spec.size}px ${style} ${subject}${extra}, side view`;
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
export function guessSpec(text: string): Partial<CharacterSpec> {
  const words: string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const has = (id: string): boolean => words.includes(id) || words.includes(id + "s");
  const quad = QUADRUPED_SUBJECTS.find((p) => has(p.id));
  const hum = HUMANOID_SUBJECTS.find((p) => has(p.id));
  const extraQuad: string[] = ["puppy", "kitten", "pony", "tiger", "cow", "pig", "goat", "sheep", "rabbit", "dragon", "lizard", "animal"];
  const kind: CharacterKind = quad || (!hum && words.some((w) => extraQuad.includes(w))) ? "quadruped" : "humanoid";
  const preset = kind === "quadruped" ? quad : hum;
  const cleaned = text.trim().replace(/^(an?|the)\s+/i, "").replace(/\s+for a game\.?$/i, "");
  if (preset) {
    const rest = cleaned.replace(new RegExp(`\\b${preset.id}s?\\b`, "i"), "").replace(/\s+/g, " ").trim();
    return { kind, subject: preset.id, details: rest || undefined };
  }
  return { kind, subject: cleaned || DEFAULT_SPEC.subject };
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

/** System + user text for the enhancer call (pure, so it is testable). */
export function buildEnhanceRequest(spec: CharacterSpec): { system: string; user: string } {
  const props = PROPORTIONS.find((p) => p.id === spec.proportions)!;
  const style = STYLES.find((s) => s.id === spec.style)!;
  const system = [
    "You write appearance descriptions for game characters that an image model will draw as small pixel-art sprites.",
    `Describe ONLY how the ${spec.kind === "quadruped" ? "four-legged animal" : "humanoid character"} looks: species/body type, colors (name 2-4 main colors), materials, clothing or markings, one or two distinctive features.`,
    `It will be ${spec.size}px tall, so prefer bold, readable features over fine detail.`,
    "Never mention camera angle, view, pose, background, lighting, shadow, art style, pixels or sprites — those are fixed elsewhere.",
    "Keep everything the user asked for; invent tasteful specifics only where they were vague.",
    "Reply with a single noun phrase starting with 'a' or 'an', at most 45 words, no quotes, no preamble.",
  ].join(" ");
  const user = [
    `Character: ${subjectPhrase(spec)}.`,
    spec.details ? `User's extra wishes: ${spec.details}.` : "",
    props.phrase ? `Proportions: ${props.phrase}.` : "",
    `Target look: ${style.label} era.`,
  ].filter(Boolean).join(" ");
  return { system, user };
}
