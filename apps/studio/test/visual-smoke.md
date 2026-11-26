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
