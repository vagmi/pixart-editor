# Studio visual smoke (playwright-cli, no new deps)

Repeatable browser pass over a scratch fixture. Run the dev server, then drive
it with the `playwright-cli` skill commands. Last verified 2026-11-26 against
`apps/studio` Stage 0–1 (canvas + layers + palette).

## Setup

```sh
# fresh 4x4 fixture: red diagonal on transparent
node -e 'Promise.all([import("pngjs"), import("node:fs")]).then(([{PNG}, fs]) => {
  fs.rmSync("/tmp/pixart-smoke", {recursive:true, force:true});
  fs.mkdirSync("/tmp/pixart-smoke/layers", { recursive: true });
  const png = new PNG({ width: 4, height: 4 });
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
    if (x === y) { const i = (y*4+x)*4; png.data[i]=255; png.data[i+3]=255; }
  }
  fs.writeFileSync("/tmp/pixart-smoke/layers/body.png", PNG.sync.write(png));
  fs.writeFileSync("/tmp/pixart-smoke/sprite.pixart.json", JSON.stringify(
    { version: 1, width: 4, height: 4,
      layers: [{ name: "body", file: "layers/body.png" }],
      palette: [[0,0,0,0],[255,0,0,255]], rig: null, anims: {} }, null, 2));
});'
npx vite --config apps/studio/vite.config.ts --port 5182 &
```

## Pass

```sh
playwright-cli open "http://localhost:5182/?dir=/tmp/pixart-smoke"
playwright-cli snapshot   # expect: status "open …: 1 layers, 2 colors", canvas + layers + palette regions
```

1. **Render.** Zoom-aware readback of the 4x4 sprite (canvas is 32x32 @8x;
   sample device pixel `(i*8+4, j*8+4)`). Expect the red diagonal:
   `R.../.R../..R./...R`, i.e. `d[k]=255,d[k+1]=0,d[k+2]=0` on `(0,0)`,
   `(1,1)`, `(2,2)`, `(3,3)` and non-red elsewhere. This exercises
   `decodePNGbrowser` (`createImageBitmap`), index mapping, and the Canvas2D
   blit. (Sample RGB, not alpha — the checkerboard behind transparent pixels
   is opaque by design.)
2. **Paint.** With pencil + color 1 selected, `mousemove`/`mousedown`/`mouseup`
   on the canvas point for sprite pixel `(0,1)`:
   `x = rect.x + rect.width*0.5/4`, `y = rect.y + rect.height*1.5/4`.
   Read back device pixel `(4,12)` — expect `[255,0,0,255]`.
3. **Save.** `snapshot` shows `save *`; click it; status becomes
   `saved /tmp/pixart-smoke`. Verify on disk with pngjs: `(0,1)` is
   `[255,0,0,255]`, diagonal untouched.
4. **Console.** `playwright-cli console` — expect zero errors. (Favicon is an
   inline data URI; no network beyond `/api/*`.)
5. **Golden.** `playwright-cli screenshot --filename=apps/studio/test/smoke-golden.png`
   after saving; eyeball against the committed `smoke-golden.png`.

## Notes

- `screenToPixel` maps with `getBoundingClientRect`, so clicks must use CSS
  pixels, not device pixels.
- `getImageData` probing logs a `willReadFrequently` warning — test artifact,
  not an app bug; the app never reads the canvas back.
- Port 5174 is taken on this machine by an unrelated service; 5182 is used here.

## Rig pass (Stage 2, shadcn controls)

Same fixture, starting from `rig: null`:

1. **Create.** Click `create rig` → status confirms; panel shows the `body`
   pin, origin spinners (2,2 = sprite center), empty bindings.
2. **Grow.** `+child` on `body` → `bone-2` (len 8) with editor (rest/len/
   min/max, parent select, offset) and an empty pose fieldset.
3. **Bind.** Open the `body` binding combobox (Radix listbox), pick `bone-2`.
4. **Pose via keyboard.** Focus the pose slider, 5× PageUp → Radix commits
   `aria-valuenow="0.5"` exactly; canvas bakes the rotation live. Reset pose
   returns the slider to `0` and the canvas to the file pixels — the native
   range-input stuck-value bug is gone by construction (numbers, not strings).
5. **IK drag.** Set `len` to 1 (length-8 tip sits off a 4x4 canvas), switch to
   `rig` mode, mousedown on the tip pixel, drag one pixel down: slider reads
   `0.7853981633974483` (π/4 — exact for that drag), canvas bakes.
6. **Save.** `save *` writes `rig: { bones, bindings, origin }` to
   `sprite.pixart.json` (verified on disk; pose stays session-only).
7. Golden: `apps/studio/test/smoke-rig.png`.
8. Radix `Select` needs a non-empty sentinel for "unbound" (`__none__` mapped
   back to `null`) — empty-string items are unreliable.

## Generate pass (server proxy + pixelize + split)

- `POST /api/generate` proxies Gemini (`GEMINI_API_KEY` server-side, never in
  the browser): slime prompt → 1024x1024 PNG in ~5s, verified via curl.
- New-blank-sprite form creates + opens a dir (`/tmp/pixart-gen` 64x64) with
  no project open; `saveDoc` mkdirs and defaults the filename.
- In-browser generation → `pixelize` + `addOutline` preview. First attempt
  came back fully opaque (4096/4096): models return opaque masters, so
  `keyOutBackground` (new in `@pixart/ai`, port of the gait script's keying,
  unit-tested) runs before pixelize behind a checked-by-default "key out
  backdrop" toggle. Second attempt: 1680/4096 opaque.
- Save-as-layer → top-bar save writes `layers/gen.png` + doc (22 colors).
  Clean load after: 0 console errors.
- Quadruped split on fresh model output is prompt-sensitive: two dog wordings
  yielded merged legs → split correctly refused with `no legs detected.
  Fix: ...` and no partial state. The wiring (masks → 5 layers → pivot rig →
  save) was instead verified on the proven pug master via the exact panel
  code path in node: ySplit 91, facing right (byte-identical decisions to
  `examples/pug/gait.mjs`), then opened in the studio — 5 layers, 21 colors,
  3-bone rig, pug + overlay render (`smoke-split.png`). Lesson: keep a
  "known-splittable" prompt in the skill (pug wording); don't burn quota
  re-proving the segmenter.
