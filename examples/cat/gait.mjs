// Cat gaits via the generic quadruped pipeline (auto leg detection).
// Run from repo root: `node examples/cat/gait.mjs`.
import { runGait } from "../lib/quadruped.mjs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "out");

await runGait({
  label: "cat",
  prompt:
    "Chunky 16-bit pixel-art game sprite of a cute orange tabby cat, side view facing right, " +
    "HUGE green eyes, simplified shapes, thick dark outlines around the whole body, " +
    "high contrast, all four paws clearly separated and visible, striped tail curving up, " +
    "centered on a solid flat magenta background (#FF00FF), no shadow, no text, square composition",
  outDir: OUT,
  size: 128,
  withBg: process.env["BG"] === "1",
});
