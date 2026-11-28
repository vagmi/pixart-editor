# Studio UX Overhaul — "pick, don't prompt"

> 2026-11-27. Decisions (user quiz): side view first · workspace gallery ·
> humanoid = legs + torso bob · 4 candidates per create.
> Inspiration: PixelLab character creator (type cards, species dropdown, size
> chips, camera view, proportion presets, candidate progress, character page
> with states/animations, editor with frame strip). Not a clone.

## Status (2026-11-27, end of session 1)

DONE — A, B, C (gallery/create/candidates/character/editor relayout), plus:
prompt enhancement via `gemini-3.5-flash-lite` (`enhanceSpec`, appearance
only — pipeline clauses stay compiled), backdrop auto-switch (green for
pink/purple subjects), `skills/create-character.md`. Live-verified: knight,
pug ×5, cat, axolotl ×2; 33/33 real renders rig at 32/64/128px.

Bugs found + fixed on real renders (all had tests added):
- key-out used corner pixels → fooled by drawn frames (now border-band
  mode + frame strip); Clip "origin bob" never moved (now `Clip.offsets`);
  legs merged below 128px (segment at 128, transfer masks/pivots);
  `extractPalette` spent all slots on one shade (now distinct-by-frequency);
  `cleanupIsolated` eroded thin limbs (silhouette-preserving, no cascade);
  `findLegs` canvas-relative ground, dropped fork parents, sticky "fat".

NEXT — D: Playwright smoke as a repeatable script (mock `/api/candidate`);
editor frame strip/timeline; handlers import `@pixart/ai` from `dist`, so
restart the dev server after rebuilding packages (or switch the plugin to
`ssrLoadModule` on src). Then rotations (reference-image edits).

## Status (2026-11-28, session 7) — cut scenes

DONE: `scene` kind (own sidebar group + create card). Spec: description +
aspect 16:9|1:1|9:16, size = long side (192–480, default 320 → 320x180).
Prompt: full-bleed, aspect phrase, hard "absolutely no text…" clause; no
key-out backdrop. Gemini `imageConfig.aspectRatio` now passed through.
buildScene: center-crop to aspect, pixelize opaque (16–48 colors by style),
index 0 kept "clear". Text check: flash-lite vision YES/NO on each
candidate, regenerate once, else flag ("has text" badge / CLI warning).
BUG found live: maxOutputTokens 4 → MAX_TOKENS, empty reply read as "no
text" (a GAME OVER test image passed). Fixed: 256 tokens and silence =
error, never "no text"; enhancer budget raised to 512 too. Phaser:
`show<Name>(scene)` centers at the largest integer scale (verified 3x in a
1024x600 game). Scenes are stills (no animations, v1). Editor opens at a
fitting zoom (≈2x for 320px scenes).

## Status (2026-11-27, session 6) — project studio layout

DONE: project shell. LEFT: project bar (characters / props & items,
thumbnails, anim list, "pick one" / "generating" badges, filter, New).
SCENE (#/c/<slug>?anim=): stage = canvas SpritePlayer (integer zoom, exact
frame rects from out/<name>-sheet.json, effects preview), BOTTOM timeline
(rest · rig clips · animations, play/pause/step/loop, frame strip, Edit
frames, Add animation), RIGHT properties tabs (Animation editor follows the
selection incl. deep links · Effects · Export+Phaser code · Info/candidates).
PIXEL EDITOR (#/c/<slug>/edit?anim=): sequence tabs, canvas, bottom frame
strip (live in-memory thumbnails, onion skin = previous frame at 28%, , / .
to step, looping preview), right palette/layers/rig/AI. Body-parts mode for
rigged characters. CREATE stays full screen → returns to the new scene.
Fixes: re-pick now clears animations (+confirm), StrictMode double-billing
of candidates guarded (verified with a mocked route: 4 requests for 4).
State: useCharacter hook; project list in WorkspaceProvider refreshed via
`pixart:changed`.

## Status (2026-11-27, session 5) — named animations (attack, taunt, …)

DONE: many flipbook animations per asset, additive. Shared GRID (scale k +
origin from the picked render) so every animation registers to the same
pixels; canvas = union of animation rects, grows by PADDING (edits kept,
rig origin shifted). Shared base frame (simple: `body`, characters: `base` =
rest composite). Templates per kind: attack/taunt/hurt/defeat (living),
jump/cast (humanoid), explode/break/collect/activate (props), custom with
name; end = hold | return, or loop. Rig clips ignore flipbook layers.
Phaser: `sprite.play<Name>()`; return-to-rest via
`animationcomplete-<key>` (verified name in Phaser 4.2.1 source) → idle
loop or frame 0. Palette growth capped by snapping new colors (<20 RGB) to
existing ones (slime: 109 → bounded). Session-3 single sequences migrate
from raw renders without API calls. buildSimple now renders through the
same grid so `body` is reused pixel-for-pixel. CLI `animate` (add, --list,
--remove), `create --animations`. Verified live: slime defeat(migrated) +
attack + taunt; knight attack via UI; real Phaser 4.2.1: knight returns to
idle, slime returns to rest, defeat holds.

## Status (2026-11-27, session 4) — transparency (key-out) rewrite

BUG (user report): red squid on magenta lost its body — global color key
deleted every pixel within 60 of the backdrop (21% of the squid's centre).
FIX (deterministic, no model): edge-gated border flood fill (Sobel = the
core of Canny; the outline is a wall), enclosed pockets only when flat +
tight match, 2px fringe cleanup, frame strip first. Prevention: backdrop
picks contrast from named colors (red/pink/purple → green, green → magenta,
both → blue; preset phrases count). Sequences name the ORIGINAL render's
measured backdrop. Verified on the user's 4 squid renders + all earlier
renders (33/33 rig, 12 simple) — ~150-200ms per 1024² render.
FALLBACK IF NEEDED: optional ML mask (u2netp ≈4.7MB ONNX via
onnxruntime) behind a mask-provider interface — not added (native dep).

## Status (2026-11-27, session 3) — frame sequences (flipbooks)

DONE: `makeSequence` = per-frame Gemini image EDITS of the picked render
(reference image as inline_data), templates explode/break/defeat/collect or
custom frames; `buildSequence` = one union crop, frame-0 scale (intact
sprite keeps its size), one shared palette. Stored as layers + doc
`flipbooks`; export → one-row sheet + GIF; Phaser code rests on frame 0 and
exposes `sprite.play<Name>()` (one-shot, holds last frame). Studio: Frame
sequence panel (templates, editable frame steps, regenerate), editor shows
flipbook frames solo. CLI `sequence`, `create --sequence`. Verified live
(drum explode, slime defeat via UI) and in real Phaser 4.2.1 (rest frame 0,
plays 1→3 once, completes, holds debris). Cheap flag validation now runs
before any paid call.

LIMITS: one flipbook per asset; frame positions trust the edit model's
composition (no re-registration if a frame drifts — regenerate).

## Status (2026-11-27, session 2) — simple assets + Phaser effects

DONE: kinds monster/item/obstacle (generic presets, per-kind framing,
sizes = longest side, tight crop at full res then pixelize, 1px outline
pad, no rig). Effects = runtime data → `out/phaser.json` + `out/phaser.js`
(Phaser 4 filters: Glow, ColorMatrix hit-flash/hue; tweens: float, spin,
coin-flip, pulse). `pixart effects` + studio effect chips re-export without
regenerating. Quick-create infers kind + effects from adjectives.
Verified: generated code run in real Phaser 4.2.1 WebGL (no errors;
outerStrength tween, float, spritesheet anims). Found there: pulsing glow
clipped to a box → padding override, and setPaddingOverride needs
negative left/top to enlarge (docs example misleading).

NEXT: projectiles/VFX as baked frame strips (muzzle flash, explosions)
if filters aren't enough; tilesets; real Phaser preview in the studio
instead of the CSS approximation (needs an ADR for the phaser dep).

## Problem

Today a user must (1) type a filesystem path, (2) write a prompt that
carries our hard-won tricks (solid magenta backdrop, all four paws
separated, thick outline, side view facing right, square composition), and
(3) understand model/mode/out-w/out-h/layering/key-out/auto-rig toggles.
Only quadrupeds auto-rig. Artists bounce off; agents copy prompts out of
`examples/*/gait.mjs`.

## Core idea: one structured spec, three front-ends

```
CharacterSpec ──buildPrompt()──▶ provider ×4 ──▶ candidates/*.png
     │                                              │ pick
     ▼                                              ▼
 studio Create form          buildCharacter(): key-out → pixelize → outline
 `pixart create` CLI           → split (quadruped | biped) → rig → idle+walk
 agent skill (JSON)            → sprite.pixart.json + layers/ + anims
```

- `CharacterSpec` (`@pixart/ai`, pure, serializable, stored as
  `character.json` next to `sprite.pixart.json`):
  `{ kind: "humanoid"|"quadruped", subject: "pug" | "knight" | free text,
  details?: string, size: 32|48|64|96|128, view: "side",
  style: "chunky16"|"nes8"|"gba"|"hd", proportions: "default"|"chibi"|"heroic",
  palette?: "auto"|"project", colors?: string[] }`.
- `buildPrompt(spec)` owns *all* prompt engineering. Users never need it;
  "Advanced → show prompt" reveals/overrides it (power users, agents).
- `validateSpec(spec)` → `Fix:` errors, defaults filled — same as CLI style.
- Presets are data, not code paths: `QUADRUPED_SUBJECTS` (dog, pug, cat,
  horse, bear, lion, wolf, fox…), `HUMANOID_ARCHETYPES` (knight, wizard,
  rogue, archer, robot, villager, skeleton…), `STYLES`, `PROPORTIONS`,
  each with a label + prompt fragment. Adding a preset = one array entry.

## Stages

### A — Library (pure, tested; unblocks everything)

1. `packages/ai/src/character.ts` — spec types, presets, `validateSpec`,
   `buildPrompt`, `slugify`. Tests: every preset compiles, kind-specific
   clauses present (quadruped → "all four legs separated"; humanoid →
   "both legs apart, mid-stride"), size never leaks below 128px master.
2. `packages/ai/src/segment.ts` — `splitBiped()`: reuse `findLegs`, keep
   the 2 outermost ground-reaching tracks, near/far by luminance (shade-
   split fallback for one fused track), bones `torso` + `legB` (far) +
   `legA` (near). Synthetic-sprite tests like the quadruped ones.
3. `packages/rig/src/anim.ts` — `Clip.offsets?: Vec[]` (per-frame root
   translation = body bob/flight). Optional → old docs load unchanged.
   `bakeClip` consumers pass `offsets[i]` as origin delta.
4. `packages/ai/src/build.ts` — `buildCharacter(rgba, w, h, spec)` →
   `{ layers, palette, rig, anims: { idle, walk, (gallop) } }`. Pure; the
   walk/gallop math moves here from `examples/lib/quadruped.mjs` (which
   then calls it). Split failure degrades to single-layer + idle bob with a
   warning, never a dead end.

### B — Shared Node pipeline + CLI (agents)

5. `packages/ai/src/node.ts` — `generateCandidates(spec, n, provider)`
   (parallel, seeds recorded) and `writeCharacter(dir, built, spec)`.
6. `bin/pixart.js create`:
   `create <workspace> --kind quadruped --subject pug --size 64 [--details …] [-n 4]`
   or `--spec spec.json` → writes `<ws>/<slug>/candidates/c{0..3}.png` +
   `character.json`, prints JSON paths. `pick <ws>/<slug> <i>` builds the
   sprite (layers, rig, idle+walk anims, `out/` GIF + sheet). `--pick 0`
   on create does both in one shot (non-interactive agents).
7. `skills/create-character.md` — agent recipe: write spec JSON, run
   create, *look at the candidate PNGs*, pick, check. Old
   `generate-sprite.md` points here for characters.

### C — Studio: gallery → create → character → editor

8. Launch on a **workspace** dir (`pixart studio ./assets`); hash routes,
   no router dep: `#/` gallery, `#/new` create, `#/c/<slug>` character,
   `#/c/<slug>/edit` editor. `?dir=<sprite>` keeps working (opens editor).
9. **Gallery** — grid of character cards (thumbnail, name, size, kind,
   #anims) + top bar "Describe a character… [Create]" that pre-fills the
   create form (keyword match → kind + subject).
10. **Create** — type cards (Humanoid / Quadruped); subject chips/select;
    optional details box with example chips ("red scarf", "armored",
    "glowing eyes"); size chips; style chips; proportions presets; view
    shows Side (others greyed "soon"). Live 1-line summary of what will be
    made. Advanced (collapsed): model, prompt preview/override, palette.
11. **Candidates** — 4 tiles with spinners → images; pick one → build →
    character page. "Regenerate" and "More like this" (same spec, new seeds).
12. **Character page** — big preview, name/spec chips, animation strip
    (idle, walk, gallop) playing live, Export (GIF/sheet/frames), "Edit".
13. **Editor** redesign — left tool rail (pencil, eraser, fill, picker,
    move-bone), center canvas (wheel zoom, fit), right: palette on top,
    layers, collapsible Rig (advanced); bottom: animation frame strip +
    play/fps. Current panels are reused, re-laid out.

### D — Verify

14. Vitest for A/B (no network; fetch mocked). Playwright pass: gallery →
    create (mocked `/api/candidates` fixtures) → pick → character page
    playing walk → editor paint → save. Real Gemini run once each for a
    humanoid + quadruped, recorded in `test/visual-smoke.md`.

## Out of scope (v1)

Rotations/8-dir (next stage: Gemini reference-image edits from the chosen
sprite), arm segmentation, equipment, portraits, maps, hosted anything.

## Risks

- **Biped leg split**: humanoids often stand legs-together → no gap.
  Mitigation: prompt asks for mid-stride side view; fallback = idle-only.
- **4× API cost**: `-n` flag / setting; default 4 in studio, 1 on CLI
  unless asked.
- **Prompt drift across models**: prompts live in one tested module; the
  candidate grid makes a bad batch cheap to re-roll.
