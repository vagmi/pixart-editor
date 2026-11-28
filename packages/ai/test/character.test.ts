import { describe, expect, it } from "vitest";
import {
  HUMANOID_SUBJECTS, PROPORTIONS, QUADRUPED_SUBJECTS, STYLES,
  buildPrompt, describeSpec, guessSpec, slugify, validateSpec,
} from "../src/character.js";

describe("validateSpec", () => {
  it("fills defaults", () => {
    const s = validateSpec({ kind: "humanoid", subject: "knight" });
    expect(s).toMatchObject({ kind: "humanoid", subject: "knight", size: 64, view: "side", style: "chunky16", proportions: "default" });
  });
  it("rejects bad input with Fix:", () => {
    expect(() => validateSpec({ kind: "snake" as never, subject: "x" })).toThrowError(/Fix:/);
    expect(() => validateSpec({ subject: "  " })).toThrowError(/Fix:.*pick a preset/);
    expect(() => validateSpec({ subject: "dog", size: 7 })).toThrowError(/Fix:/);
    expect(() => validateSpec({ subject: "dog", view: "top" as never })).toThrowError(/Fix:/);
  });
  it("ignores undefined fields instead of clobbering defaults", () => {
    expect(validateSpec({ subject: "cat", size: undefined }).size).toBe(64);
  });
});

describe("buildPrompt", () => {
  it("compiles every preset combination with pipeline clauses", () => {
    for (const kind of ["humanoid", "quadruped"] as const) {
      const subjects = kind === "humanoid" ? HUMANOID_SUBJECTS : QUADRUPED_SUBJECTS;
      for (const subject of subjects) {
        for (const style of STYLES) {
          for (const p of PROPORTIONS) {
            const prompt = buildPrompt(validateSpec({ kind, subject: subject.id, style: style.id, proportions: p.id }));
            expect(prompt).toContain(subject.phrase);
            expect(prompt).toMatch(/#FF00FF|#00FF00/);
            expect(prompt).toContain("side view facing right");
            expect(prompt).not.toMatch(/, ,|undefined/);
          }
        }
      }
    }
  });
  it("asks quadrupeds for four separated legs and humanoids for a stride", () => {
    expect(buildPrompt(validateSpec({ kind: "quadruped", subject: "cat" }))).toMatch(/all four legs clearly separated/);
    expect(buildPrompt(validateSpec({ kind: "humanoid", subject: "wizard" }))).toMatch(/mid-stride.*both legs clearly apart/);
  });
  it("keeps free text subjects and details", () => {
    const p = buildPrompt(validateSpec({ kind: "quadruped", subject: "axolotl", details: "pink gills" }));
    expect(p).toContain("of a axolotl, pink gills");
  });
  it("simplifies small sprites", () => {
    expect(buildPrompt(validateSpec({ subject: "dog", size: 32 }))).toContain("very simple readable silhouette");
  });
  it("honors promptOverride verbatim", () => {
    expect(buildPrompt(validateSpec({ subject: "dog", promptOverride: "  exact prompt " }))).toBe("exact prompt");
  });
});

describe("helpers", () => {
  it("describes and slugifies", () => {
    expect(describeSpec(validateSpec({ subject: "pug", details: "red collar" }))).toBe("64px 16-bit pug (red collar), side view");
    expect(slugify("Cute Pug!!  #2")).toBe("cute-pug-2");
    expect(slugify("***")).toBe("character");
    // long names cut at a word boundary, never mid-word or with a trailing dash
    expect(slugify("goal flag on a pole red pennant, wooden pole")).toBe("goal-flag-on-a-pole-red-pennant-wooden");
    expect(slugify("dog a cute astronaut pug that has a orb in space")).toBe("dog-a-cute-astronaut-pug-that-has-a-orb");
    expect(slugify("x".repeat(60))).toBe("x".repeat(40));
  });
  it("guesses kind + preset from a one-liner", () => {
    expect(guessSpec("A cute little pug for a game")).toEqual({ kind: "quadruped", subject: "pug", details: "cute little" });
    expect(guessSpec("an old wizard with a purple hat")).toEqual({ kind: "humanoid", subject: "wizard", details: "old with a purple hat" });
    expect(guessSpec("a fluffy kitten")).toEqual({ kind: "quadruped", subject: "fluffy kitten" });
    expect(guessSpec("space marine")).toEqual({ kind: "humanoid", subject: "space marine" });
  });
});

import { buildEnhanceRequest, cleanDescription } from "../src/character.js";
import { enhanceSpec } from "../src/node.js";

describe("prompt enhancement", () => {
  it("description replaces subject/details but keeps pipeline clauses", () => {
    const p = buildPrompt(validateSpec({ kind: "quadruped", subject: "pug", details: "red collar", description: "a stout fawn pug with a red leather collar" }));
    expect(p).toContain("of a stout fawn pug with a red leather collar");
    expect(p).not.toContain("curled tail"); // preset phrase replaced
    expect(p).toContain("all four legs clearly separated");
    expect(p).toContain("#00FF00"); // "red leather collar" → contrast backdrop
  });
  it("cleans replies and strips pipeline clauses", () => {
    expect(cleanDescription('Description: "a grey wolf with amber eyes, side view facing left, on a white background."'))
      .toBe("a grey wolf with amber eyes");
    expect(cleanDescription("a robot\n with  blue lights.")).toBe("a robot with blue lights");
    // Colors are not pipeline words; the subject clause is never dropped.
    expect(cleanDescription("an aquatic pink axolotl with bright magenta external gills, pale yellow belly spots"))
      .toBe("an aquatic pink axolotl with bright magenta external gills, pale yellow belly spots");
  });
  it("switches the backdrop when the character is pink/purple", () => {
    expect(buildPrompt(validateSpec({ subject: "dog" }))).toContain("#FF00FF");
    const pink = buildPrompt(validateSpec({ kind: "quadruped", subject: "axolotl", description: "a pink axolotl with magenta gills" }));
    expect(pink).toContain("#00FF00");
    expect(pink).not.toContain("#FF00FF");
    expect(buildPrompt(validateSpec({ kind: "humanoid", subject: "wizard", details: "purple robe" }))).toContain("#00FF00");
    // The squid case: red subjects must not sit on magenta.
    expect(buildPrompt(validateSpec({ kind: "monster", subject: "red scary giant squid monster" }))).toContain("#00FF00");
    // Green subjects keep magenta; mixed families get blue.
    expect(buildPrompt(validateSpec({ kind: "monster", subject: "slime" }))).toContain("#FF00FF");
    expect(buildPrompt(validateSpec({ kind: "humanoid", subject: "elf", details: "red hat and green tunic" }))).toContain("#0000FF");
    // Preset phrases count: the explosive barrel preset is red.
    expect(buildPrompt(validateSpec({ kind: "obstacle", subject: "barrel" }))).toContain("#00FF00");
  });
  it("request tells the model to stay out of the pipeline's lane", () => {
    const { system, user } = buildEnhanceRequest(validateSpec({ kind: "humanoid", subject: "wizard", details: "purple hat", size: 32 }));
    expect(system).toMatch(/Never mention camera angle, view, pose, background/);
    expect(system).toContain("32px");
    expect(user).toContain("purple hat");
  });
  it("calls the text model and sets description (fetch mocked)", async () => {
    let sent: { url: string; body: Record<string, unknown> } | null = null;
    const fetchFn = (async (url: string, init: RequestInit) => {
      sent = { url, body: JSON.parse(String(init.body)) };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "an old wizard in a deep purple robe and tall starry hat, white beard" }] } }] }));
    }) as unknown as typeof fetch;
    const spec = await enhanceSpec({ kind: "humanoid", subject: "wizard", details: "purple hat" }, { apiKey: "k", fetchFn });
    expect(sent!.url).toContain("gemini-3.5-flash-lite:generateContent");
    expect(spec.description).toBe("an old wizard in a deep purple robe and tall starry hat, white beard");
    expect(buildPrompt(spec)).toContain("mid-stride");
  });
  it("fails with Fix: on provider errors", async () => {
    const fetchFn = (async () => new Response("{}", { status: 429 })) as unknown as typeof fetch;
    await expect(enhanceSpec({ subject: "dog" }, { apiKey: "k", fetchFn })).rejects.toThrow(/Fix:/);
  });
});
