// Pug gaits via the generic quadruped pipeline (auto leg detection).
// Run from repo root: `node examples/pug/gait.mjs` (reuses out/source.png).
import { runGait } from "../lib/quadruped.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");

await runGait({
  label: "pug",
  prompt:
    "Chunky 16-bit pixel-art game sprite of a cute fawn pug dog, side view facing right, " +
    "HUGE expressive dark brown eyes, simplified shapes, thick dark outlines around the whole body, " +
    "high contrast, all four paws clearly separated and visible, curled tail, " +
    "centered on a solid flat magenta background (#FF00FF), no shadow, no text, square composition",
  outDir: OUT,
  size: 128,
  withBg: process.env["BG"] === "1",
});
