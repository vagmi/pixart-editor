# create-character

Make a finished, rigged, animated pixel-art character (humanoid or
quadruped) from a few structured choices. **Do not write image prompts** —
the spec compiler owns every pipeline trick (flat key-out backdrop, side
view, separated legs, outline). Same tree the studio produces, so a human
can open and tweak it afterwards.

## When to use

Any new character or creature. (Props/tiles/VFX: `generate-sprite`.)

## Steps

1. Pick the spec. Presets keep results reliable; free text works too.
   - `--kind humanoid` subjects: knight, wizard, rogue, archer, villager,
     robot, skeleton, ninja, princess, orc (or any text)
   - `--kind quadruped` subjects: dog, pug, cat, fox, wolf, horse, bear,
     lion, deer, boar (or any text, e.g. "axolotl")
   - `--details "red cape, glowing eyes"` (short), `--size 32|48|64|96|128`,
     `--style chunky16|nes8|gba|hd`, `--proportions default|chibi|heroic`

2. Generate candidates (appearance is auto-enriched by `gemini-3.5-flash-lite`;
   `--no-enhance` to skip):

```sh
node bin/pixart.js create assets --kind quadruped --subject pug \
  --details "red collar" --size 64 -n 4 --json
# → { dir: "assets/pug-red-collar", candidates: ["candidates/c0.png", …] }
```

3. **Look at the candidate PNGs** (you can read images) and pick the one
   with the clearest side view and visibly separated legs:

```sh
node bin/pixart.js pick assets/pug-red-collar 2 --json
# → layers, anims (idle, walk[, gallop]), out/*.gif + sheets, warnings
```

   Non-interactive one-shot: add `--pick 0` to `create`.

4. If `warnings` says `auto-rig skipped`, pick another candidate (or
   `create` again) — idle-only is a valid fallback, not an error.

5. After editing `layers/*.png` or `sprite.pixart.json`, re-bake exports:
   `node bin/pixart.js export assets/pug-red-collar`.

## Output tree

```
assets/<slug>/character.json      spec + compiled prompt + candidates + picked
assets/<slug>/candidates/cN.png   raw renders
assets/<slug>/sprite.pixart.json  layers, palette, rig, anims (Clip.offsets = bob)
assets/<slug>/layers/*.png
assets/<slug>/out/                preview.png, <anim>.gif, <anim>-sheet.png/.json
```

## Library (same thing, in code)

```js
import { startCharacter, generateCandidates, saveCandidates, pickCandidate } from "@pixart/ai/workspace";
import { makeNanoBananaProvider, enhanceSpec } from "@pixart/ai/node";

const spec = await enhanceSpec({ kind: "humanoid", subject: "wizard", details: "purple hat", size: 48 });
const { dir, meta } = startCharacter("assets", spec);
const { images } = await generateCandidates(makeNanoBananaProvider(), meta.spec, 4);
saveCandidates(dir, images);
const { built, exported } = pickCandidate(dir, 0);
```

## Rules

- Prefer presets + short details over long free text; humans open these in
  `node bin/pixart.js studio assets` to pick, tweak and re-export.
- Side view only in v1 (rotations later). Pink/purple subjects automatically
  get a green backdrop — don't fight it with `--prompt`.
- `--prompt` overrides the compiled prompt and voids the auto-rig
  guarantees; use only when asked.
