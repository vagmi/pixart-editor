# generate-sprite

Generate a pixel-art sprite with an image model, pixelize it into the project
palette, and save it as a layer. You (the agent) write code against the JS
library — no hosted pixart service, no uploads.

## When to use

Props, tiles, VFX frames from a text prompt. **Characters and creatures:
use `create-character` instead** (no prompt writing, auto-rig + walk).

## Inputs

- `prompt` — e.g. "green slime monster, side view, 2d game sprite"
- `size` — source render size, e.g. 256x256 (models render big; we shrink)
- `out` — target pixel size, minimum **128x128** (eyes and paws don't survive smaller; cap 512x512 per plan)
- `spriteDir` — e.g. `assets/slime` (holds `sprite.pixart.json` + `layers/`)
- `layer` — layer name, e.g. `body`

## Steps

1. Read the project palette from `sprite.pixart.json` (`palette` field), if any.
2. Generate, pixelize, save:

```js
import { makeNanoBananaProvider } from "@pixart/ai/node"; // Nano Banana = Gemini image; key from GEMINI_API_KEY
import { pixelize } from "@pixart/ai";
import { blankDoc, writePixartJson, saveLayerPNG, readPixartJson, loadLayerPNG } from "@pixart/io/project";
import { existsSync } from "node:fs";

const provider = makeNanoBananaProvider({ model: "nano-banana" }); // or "nano-banana-pro"
const img = await provider.generate({ prompt: "green slime monster, side view, 2d game sprite", width: 256, height: 256, seed: 7 });

// clean = snap to project palette; faithful = keep model colors (auto palette)
const doc = existsSync(spriteDir + "/sprite.pixart.json") ? readPixartJson(spriteDir) : blankDoc(32, 32);
const out = pixelize(img.rgba, img.width, img.height, {
  outW: 32, outH: 32, mode: "clean", palette: doc.palette,
});

const file = saveLayerPNG(spriteDir, "body", out.width, out.height, rgbaFrom(out, doc));
doc.width = out.width; doc.height = out.height;
doc.palette = out.palette;
doc.layers.push({ name: "body", file });
writePixartJson(spriteDir, doc);
```

`rgbaFrom` helper (indexed -> RGBA via palette):

```js
function rgbaFrom(px, doc) {
  const rgba = new Uint8ClampedArray(px.width * px.height * 4);
  for (let i = 0; i < px.indices.length; i++) {
    const [r, g, b, a = 255] = px.palette[px.indices[i]];
    rgba.set([r, g, b, a], i * 4);
  }
  return rgba;
}
```

3. Outline + verify: model renders downscale soft, so run `addOutline`
   (dark silhouette, appended to palette) — then verify:
   `loadLayerPNG(spriteDir, file)` decodes; log width/height/palette size.
   Generate masters at >= 128x128 (`outW`/`outH`); downscale only for engine
   export variants, never for the master.
4. Report: prompt, seed, palette size (+1 for outline), layer file. Seeds make reruns reproducible.

## Rules

- Same seed + prompt = same pixels (deterministic pipeline; model may vary).
- Never hand-edit `layers/*.png` — regenerate or edit via the library.
- Keep sprites <= 512x512, clips <= 32 frames (v0.1 caps).
- Failures print `Fix:` lines — follow them (usually key/endpoint/size).
