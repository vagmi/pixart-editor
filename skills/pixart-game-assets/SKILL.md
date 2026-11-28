---
name: pixart-game-assets
description: Start here when a game project (Phaser, Vite, React, or any web game) needs pixel-art sprites, characters, enemies, items, tiles or cut scenes made with pixart-editor. Covers install from GitHub, project setup, the generate → look → pick loop, and wiring the generated out/phaser.js into a Phaser 4 scene in a Vite/TypeScript app.
---

# pixart-game-assets

pixart-editor is a **build-time** tool: it writes PNGs + a small
`out/phaser.js` per asset into your repo. Your game imports those files;
it never imports pixart at runtime.

## Setup (once per project)

```sh
npm install -D github:vagmi/pixart-editor   # Node >= 22; builds on install
npx pixart init                             # ./assets workspace + these skills in .claude/skills
```

Needs `GEMINI_API_KEY` in the environment (Nano Banana image models). If it
is missing, stop and ask the user — don't invent placeholder art silently.
Every candidate is a paid image generation: use `-n 2`–`4`, not more.

## Make an asset

Pick the skill by what you need:

| need | how |
|---|---|
| hero / NPC / enemy with walk cycle | `create-character` skill (`--kind humanoid|quadruped`) |
| slime, bat, coin, gem, crate, spikes, weapon, bullet | `create-character` skill (`--kind monster|item|obstacle`) |
| attack / hurt / jump / defeat frames | `npx pixart animate assets/<slug> <anim>` |
| story/cut-scene illustration | `create-character` skill (`--kind scene`) |
| tiles, platforms, backgrounds | `generate-sprite` skill |

The loop is always: **create → look at `candidates/*.png` (you can read
images) → pick → (animate) → import**.

```sh
npx pixart create assets --kind humanoid --subject knight --details "blue tunic" --size 48 -n 3 --json
# read assets/knight-blue-tunic/candidates/c0.png … pick the clearest side view
npx pixart pick assets/knight-blue-tunic 1 --json
npx pixart animate assets/knight-blue-tunic jump
npx pixart check                            # every asset picked + exported?
```

The `dir`/slug comes from the `--json` output — use it, don't guess it.
Pass `--name hero` for a short folder/key (otherwise it's derived from the
enhanced description). Renaming later is fine: `mv assets/<long> assets/hero
&& npx pixart export assets/hero` (the texture key follows the folder).

Gotchas seen in real use:

- The description enhancer can invent details (a sword, a riveted plate).
  Put what matters in `--details`; use `--no-enhance` for exact control.
- **Tiles/platforms: don't use `--kind obstacle --subject block`** — it
  renders an isometric 3D cube. Use the `generate-sprite` skill (tiles
  section) and import `assets/<tile>/layers/body.png` directly.
- Jump sheets are a sequence (rest → crouch → air → land). In a platformer,
  hold a frame while airborne instead of playing it:
  `` sprite.setTexture(`${hero.key}-jump`, vy < 0 ? 1 : 3) ``.

## Use it in Phaser 4 + Vite (TypeScript)

Import `out/phaser.js` from wherever the asset lives. Image URLs are
module-relative (`new URL(..., import.meta.url)`), so Vite bundles them in
dev and build — **don't copy into `public/`** and don't pass `baseUrl`.
`out/phaser.d.ts` makes it type-check without `allowJs`.

```ts
import Phaser from "phaser";
import * as hero from "../assets/knight-blue-tunic/out/phaser.js";
import * as coin from "../assets/coin/out/phaser.js";

export class Level extends Phaser.Scene {
  preload() { hero.preload(this); coin.preload(this); }
  create() {
    const p = hero.add(this, 64, 100);         // sprite, already playing <key>-idle
    this.physics.add.existing(p);
    (p.body as Phaser.Physics.Arcade.Body)
      .setSize(hero.body.width, hero.body.height)
      .setOffset(hero.body.offsetX, hero.body.offsetY);
    p.play(`${hero.key}-walk`, true);          // rig anims: <key>-idle, <key>-walk
  }
}

new Phaser.Game({ type: Phaser.WEBGL, pixelArt: true, physics: { default: "arcade" }, scene: [Level] });
```

Rules of thumb:

- `pixelArt: true` (or `roundPixels`) and **integer** zoom/scale only.
- Characters face **right**, monsters face **left** — use `setFlipX` for
  direction instead of generating mirrored art.
- Size by role: hero 32–48px, enemies 24–48px, pickups 16–24px; tiles
  16 or 32px. `--size` is the longest side for non-rigged kinds.
- Effects with `float`/`spin` tween the sprite — don't give those an Arcade
  body that moves; put pickups in a static group instead or skip `float`.
- Filters (`glow`, `hit-flash`, …) need `type: Phaser.WEBGL`.
- React: mount the game once in a `useEffect` with cleanup
  (`game.destroy(true)`), StrictMode runs effects twice in dev.

## Project hygiene

- Commit `assets/<slug>/out/` (the game needs it). `candidates/` and
  `layers/` are the source of truth for re-picking/editing — commit them
  too unless the user says otherwise.
- After editing layers or `sprite.pixart.json`: `npx pixart export assets/<slug>`.
- Humans can review/tweak everything in `npx pixart studio assets`.
- Every CLI failure prints a `Fix:` line — follow it.
