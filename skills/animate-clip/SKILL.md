---
name: animate-clip
description: Bake a pixart rig Clip (per-frame bone poses) into pixel frames for custom idle/walk/attack timing. Use when hand-authoring a skeletal animation in code rather than via `pixart animate`.
---

# animate-clip

Bake a `Clip` (dense per-frame poses) to pixels and export animation.

## When to use

Idle, walk, attack, or VFX timing for a rigged sprite.

## Steps

1. Build the clip. Dense frames, step-first (pixel-art default). `fps` sets
   timing; `loop` wraps:

```js
import { makeClip, poseAt, bakeClip } from "pixart-editor/rig";
import { bakePose } from "pixart-editor/rig";

const clip = makeClip(8, [
  {},                          // frame 0: rest
  { upper: 0.5, fore: 0.8 },   // frame 1: swing
  {},                          // frame 2: rest
  { upper: -0.5, fore: 0.8 },  // frame 3: backswing
]);
```

2. Sample + bake each frame headlessly (no DOM needed):

```js
import { makeLayerStack, makePalette } from "pixart-editor/core";

const frames = [];
for (let i = 0; i < clip.frames.length; i++) {
  const pose = poseAt(clip, i / clip.fps);
  const flat = bakePose(stack, bones, {}, pose, bindings);
  frames.push({ name: `f${i}`, rgba: flat.toRGBA(palette), w: flat.width, h: flat.height });
}
```

3. Export (see the `export-games` skill): GIF preview via `encodeGIF`, spritesheet
   via `packGrid` + `writeSheet`, engine frames via `writeFramesPNG`.

4. Report: fps, frame count, loop, output paths.

## Rules

- `poseAt` clamps out-of-range time unless `loop: true`.
- Same clip + same stack = byte-identical frames (deterministic bake).
- Keep clips <= 32 frames (v0.1 cap). Longer cinematics = chained clips.
