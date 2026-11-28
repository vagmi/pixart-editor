# create-character

Make a finished pixel-art game asset from a few structured choices:
rigged + animated **characters** (humanoid, quadruped) or simple **assets**
(monster, item, obstacle) that get their motion/sparkle from Phaser 4
filters + tweens. **Do not write image prompts** —
the spec compiler owns every pipeline trick (flat key-out backdrop, side
view, separated legs, outline). Same tree the studio produces, so a human
can open and tweak it afterwards.

## When to use

Characters, enemies, pickups/power-ups, weapons, projectiles, obstacles.
(Tiles/backgrounds/one-off VFX frames: `generate-sprite`.)

| kind | presets | output |
|---|---|---|
| humanoid | knight wizard rogue archer villager robot skeleton ninja princess orc | rig + idle/walk |
| quadruped | dog pug cat fox wolf horse bear lion deer boar | rig + idle/walk/gallop |
| monster | slime bat eyeball ghost skull drone beetle crab mushroom alien | tight sprite, faces left |
| item | powerup orb coin gem heart key potion rifle pistol launcher sword bullet fireball ammo | tight sprite |
| obstacle | crate barrel spikes rock sandbags block turret fence cactus log | tight sprite |

For assets, `--size` is the LONGEST side (a 48px rifle is ~48x18).

**Cut scenes** (`--kind scene`): full-bleed story illustrations, pixel-art,
never any text. Describe the moment in `--subject` (plain words), pick
`--aspect 16:9|1:1|9:16` and `--size` = long side (192–480; 320 widescreen →
320x180). Every candidate is vision-checked for lettering and regenerated
once; still-flagged ones show `warnings` / a "has text" badge — pick another.

```sh
node bin/pixart.js create assets --kind scene --aspect 16:9 --size 320 -n 2 --pick 0 \
  --subject "the crew rowing toward a skull-shaped island at dusk"
# → out/sprite.png (320x180) + phaser.js: showSkullIsland(scene) centers it at an integer scale
```

## Steps

1. Pick the spec. Presets keep results reliable; free text works too.
   - `--kind humanoid` subjects: knight, wizard, rogue, archer, villager,
     robot, skeleton, ninja, princess, orc (or any text)
   - `--kind quadruped` subjects: dog, pug, cat, fox, wolf, horse, bear,
     lion, deer, boar (or any text, e.g. "axolotl")
   - `--details "red cape, glowing eyes"` (short), `--size 16..128`,
     `--style chunky16|nes8|gba|hd`, `--proportions default|chibi|heroic`
   - `--effects glow,float` + `--color "#7df9ff"` (presets bring sensible
     defaults, e.g. powerup = glow-pulse + float, coin = coin-flip):
     filters `glow glow-pulse hit-flash rainbow`, motion `float spin coin-flip pulse`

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

6. Animations — as many as you need, side by side (adding one never
   replaces another). Each frame is an image EDIT of the picked render, drawn
   on the asset's shared grid, so all animations line up; frame 0 is the
   sprite itself. Works for characters too (next to their rig walk/idle).

```sh
node bin/pixart.js animate assets/slime attack           # attack | taunt | hurt | defeat
node bin/pixart.js animate assets/knight cast            # + jump, cast for humanoids
node bin/pixart.js animate assets/barrel explode         # explode | break | activate | collect
node bin/pixart.js animate assets/slime --name wave --frames "raises a tentacle|waves it" --return
node bin/pixart.js animate assets/slime --list           # what exists
node bin/pixart.js animate assets/slime --remove taunt   # delete one
# one shot: create … --pick 0 --animations attack,hurt,defeat
```

   Endings: attack/taunt/hurt/jump/cast **return** to rest (idle loop for
   characters); defeat/explode/break **hold** the last frame. Override with
   `--hold`, `--return` or `--loop`. Phaser: `sprite.playAttack()`,
   `sprite.playDefeat()`… (one sheet per animation, same frame size).
   Regenerating one animation replaces only that one (and pixel edits to its
   frames). If a frame drifted, regenerate that animation.

7. Change effects any time — no regeneration, rewrites phaser.js/json:
   `node bin/pixart.js effects assets/orb glow-pulse,float --color "#7df9ff"` ("none" clears).

## Using it in Phaser 4

`out/phaser.js` exports `preload<Name>(scene, baseUrl)` and
`add<Name>(scene, x, y)` (returns the sprite; `sprite.flash()` exists when
hit-flash is on). `out/phaser.json` has the same data for engines/agents:
image, size, suggested arcade body (opaque bounds), spritesheet animations,
effects. Filters need the WebGL renderer. Verified against Phaser 4.2.1.

## Output tree

```
assets/<slug>/character.json      spec + compiled prompt + candidates + picked
assets/<slug>/candidates/cN.png   raw renders
assets/<slug>/sprite.pixart.json  layers, palette, rig, anims (Clip.offsets = bob)
assets/<slug>/layers/*.png
assets/<slug>/out/                sprite.png, phaser.js, phaser.json,
                                  <anim>.gif + <anim>-sheet.png/.json (characters)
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
