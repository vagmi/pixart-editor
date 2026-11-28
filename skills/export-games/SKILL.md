---
name: export-games
description: Export pixart frames as spritesheets + JSON, GIF previews or PNG sequences for Phaser, Godot, Unity or video. Use when you need engine files beyond the auto-generated out/ folder.
---

# export-games

Ship baked frames to games and motion-video pipelines.

## When to use

Sprite is final; you need engine-ready files or a shareable preview.

## Steps

1. Spritesheet + sidecar (Godot / Unity / Phaser / custom — all read
   grid JSON):

```js
import { writeSheet } from "pixart-editor/export/node";

const meta = writeSheet("out/slime", frames, 4); // 4 columns
// out/slime/sheet.png + out/slime/sheet.json
// sheet.json: { image, frames: [{ name, x, y, w, h }] }
```

2. Animated preview:

```js
import { writeGIF } from "pixart-editor/export/node";

writeGIF("out", "idle.gif", frames.map((f) => ({ rgba: f.rgba, delayCs: 12 })), {
  width: 32, height: 32, palette: doc.palette, loop: 0,
});
// palette <= 256 colors; index 0 = transparent; loop 0 = forever
```

3. Frame sequence (motion video / HyperFrames bridge):

```js
import { writeFramesPNG } from "pixart-editor/export/node";

writeFramesPNG("out/frames", "idle", frames);
// idle_0000.png, idle_0001.png, ... import as a timed image sequence:
// frame i covers [i/fps, (i+1)/fps) in the composition.
```

4. Game-engine notes:
   - **Godot**: import `sheet.png`, slice by `sheet.json` rects into an
     `AnimatedSprite2D` (`SpriteFrames`, fps from the clip).
   - **Phaser**: `this.load.spritesheet(key, url, { frameWidth, frameHeight })`
     with the packed cell size; frame order is row-major.
   - **Unity**: slice `sheet.png` by rects (Unity 2D Sprite Editor, cell =
     frame size), or ingest the frame PNGs as an image sequence.

## Rules

- All frames in one sheet/sequence must share dimensions — bake enforces this.
  Source sprites at >= 128x128 so sheet cells stay readable (see the `generate-sprite` skill).
- GIF palette cap is 256; quantize the project palette first if larger.
- Exported files are build output: never hand-edit, always re-bake.
