// Node writers: sheet PNG + JSON sidecar, GIF, frame sequences.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodePNGNode } from "@pixart/io/node";
import type { GifFrame, GifOptions, SheetInput } from "./index.js";
import { encodeGIF, packGrid } from "./index.js";
import type { SheetMeta } from "./index.js";

export function writeSheet(dir: string, frames: SheetInput[], columns: number, imageName = "sheet.png"): SheetMeta {
  const { rgba, w, h, meta } = packGrid(frames, columns);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, imageName), encodePNGNode(w, h, rgba));
  const out: SheetMeta = { ...meta, image: imageName };
  writeFileSync(join(dir, "sheet.json"), JSON.stringify(out, null, 2) + "\n");
  return out;
}

export function writeGIF(dir: string, name: string, frames: GifFrame[], opts: GifOptions): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), encodeGIF(frames, opts));
  return join(dir, name);
}

export function writeFramesPNG(dir: string, prefix: string, frames: SheetInput[]): string[] {
  mkdirSync(dir, { recursive: true });
  return frames.map((f, i) => {
    const name = `${prefix}_${String(i).padStart(4, "0")}.png`;
    writeFileSync(join(dir, name), encodePNGNode(f.w, f.h, f.rgba));
    return join(dir, name);
  });
}
