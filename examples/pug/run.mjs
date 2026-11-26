// Test run: pug sprite — generate (Gemini/Nano Banana) -> pixelize -> rig ->
// animate -> export. Run from repo root: `node examples/pug/run.mjs`
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeNanoBananaProvider } from "@pixart/ai/node";
import { pixelize } from "@pixart/ai";
import { makeLayerStack, makePalette } from "@pixart/core";
import { blankDoc, saveLayerPNG, writePixartJson } from "@pixart/io/project";
import { encodePNGNode } from "@pixart/io/node";
import { bakePose, makeClip, poseAt } from "@pixart/rig";
import { writeFramesPNG, writeGIF, writeSheet } from "@pixart/export/node";

const OUT = new URL("./out/", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

// 1. Generate — solid magenta background so we can key it out.
const provider = makeNanoBananaProvider({ model: "nano-banana" });
console.log("generating pug...");
const img = await provider.generate({
  prompt:
    "16-bit pixel-art style game sprite of a cute fawn pug dog standing in side view facing right, " +
    "all four paws visible, curled tail, big eyes, centered on a solid flat magenta background (#FF00FF), " +
    "no shadow, no text, square composition",
  width: 1024,
  height: 1024,
});
console.log(`source: ${img.width}x${img.height}`);

// 2. Key out the background: seed from corners (the model rarely hits pure
// magenta), global euclidean match. Fawn fur is far from pink in RGB.
const keyed = new Uint8ClampedArray(img.rgba);
{
  const w = img.width;
  const h = img.height;
  const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
  const seed = [0, 0, 0];
  for (const [x, y] of corners) {
    const k = (y * w + x) * 4;
    seed[0] += keyed[k] / 4; seed[1] += keyed[k + 1] / 4; seed[2] += keyed[k + 2] / 4;
  }
  const TOL2 = 60 * 60;
  for (let i = 0; i < keyed.length; i += 4) {
    const dr = keyed[i] - seed[0];
    const dg = keyed[i + 1] - seed[1];
    const db = keyed[i + 2] - seed[2];
    if (dr * dr + dg * dg + db * db < TOL2) {
      keyed[i] = 0; keyed[i + 1] = 0; keyed[i + 2] = 0; keyed[i + 3] = 0;
    }
  }
}

// 3. Pixelize.
const px = pixelize(keyed, img.width, img.height, { outW: 128, outH: 128, mode: "faithful", maxColors: 20 });
console.log(`pixelized: ${px.width}x${px.height}, palette: ${px.palette.length}`);
const palette = makePalette(px.palette);
const rgbaOf = (indices) => {
  const out = new Uint8ClampedArray(indices.length * 4);
  for (let i = 0; i < indices.length; i++) {
    const [r, g, b, a = 255] = palette.get(indices[i]);
    out.set([r, g, b, a], i * 4);
  }
  return out;
};
writeFileSync(join(OUT, "pug.png"), encodePNGNode(px.width, px.height, rgbaOf(px.indices)));

// 4. Save project tree.
const spriteDir = join(OUT, "pug");
const doc = blankDoc(px.width, px.height);
doc.palette = px.palette;
const file = saveLayerPNG(spriteDir, "body", px.width, px.height, rgbaOf(px.indices));
doc.layers.push({ name: "body", file });
const bones = [
  { id: "body", parent: null, restAngle: 0, length: 0, minAngle: -0.3, maxAngle: 0.3 },
];
const bindings = [{ layer: "body", bone: "body" }];
doc.rig = { bones, bindings };
writePixartJson(spriteDir, doc);

// 5. Animate: 8-frame pounce loop (rock + hop). Pivot near the paws.
const stack = makeLayerStack(px.width, px.height, palette);
stack.addLayer("body").buffer.data.set(px.indices);
const rock = [0, 0.09, 0.14, 0.06, 0, -0.09, -0.14, -0.05];
const hop = [0, -2, -3, -2, 0, 0, -1, 0];
const clip = makeClip(8, rock.map((upper) => ({ body: upper })));
const pivot = { x: 24, y: 40 };
const frames = rock.map((_, i) => {
  const pose = poseAt(clip, i / clip.fps);
  const flat = bakePose(stack, bones, {}, pose, bindings, { x: pivot.x, y: pivot.y + hop[i] });
  return { name: `pug_${i}`, rgba: flat.toRGBA(palette), w: flat.width, h: flat.height };
});

// 6. Export.
writeFileSync(join(OUT, "pug-still.png"), encodePNGNode(48, 48, frames[0].rgba));
writeGIF(OUT, "pug-idle.gif", frames.map((f) => ({ rgba: f.rgba, delayCs: 12 })), {
  width: 48, height: 48, palette: px.palette, loop: 0,
});
writeSheet(join(OUT, "sheet"), frames, 4);
writeFramesPNG(join(OUT, "frames"), "pug", frames);
console.log("done:", ["pug.png", "pug-idle.gif", "sheet/sheet.png", "frames/"].join(" "));
