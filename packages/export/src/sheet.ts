// Grid spritesheet packing (pure). GIF encoding lives in ./gif.
export interface SheetInput {
  name: string;
  rgba: Uint8ClampedArray;
  w: number;
  h: number;
}

export interface SheetMeta {
  image: string;
  frames: { name: string; x: number; y: number; w: number; h: number }[];
}

/** Grid-pack frames left-to-right. All frames must share dimensions. */
export function packGrid(frames: SheetInput[], columns: number): { rgba: Uint8ClampedArray; w: number; h: number; meta: SheetMeta } {
  if (frames.length === 0) throw new Error(`no frames. Fix: bake at least one frame first.`);
  const { w, h } = frames[0]!;
  for (const f of frames) {
    if (f.w !== w || f.h !== h) throw new Error(`mixed frame sizes. Fix: bake all frames at ${w}x${h}.`);
  }
  const cols = Math.max(1, Math.floor(columns));
  const rows = Math.ceil(frames.length / cols);
  const out = new Uint8ClampedArray(cols * w * rows * h * 4);
  const meta: SheetMeta = { image: "sheet.png", frames: [] };
  frames.forEach((f, i) => {
    const cx = (i % cols) * w;
    const cy = Math.floor(i / cols) * h;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const d = ((cy + y) * cols * w + cx + x) * 4;
        out[d] = f.rgba[s]!; out[d + 1] = f.rgba[s + 1]!; out[d + 2] = f.rgba[s + 2]!; out[d + 3] = f.rgba[s + 3]!;
      }
    }
    meta.frames.push({ name: f.name, x: cx, y: cy, w, h });
  });
  return { rgba: out, w: cols * w, h: rows * h, meta };
}
