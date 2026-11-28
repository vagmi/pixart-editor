// Framework-free Canvas2D renderer. All pixel math lives here so panels stay
// dumb and the same code path is unit-testable without React or a browser.
import type { RGBA } from "@pixart/core";

export interface RenderLayer {
  visible: boolean;
  indices: Uint8Array;
  /** < 1 = ghost (onion skin): drawn underneath at this opacity. */
  opacity?: number;
}

function css([r, g, b, a = 255]: RGBA): string {
  return `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
}

/** Indexed pixels to raw RGBA bytes (transparent index 0 → clear). */
export function indicesToRgba(indices: Uint8Array, palette: RGBA[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(indices.length * 4);
  for (let i = 0; i < indices.length; i++) {
    const [r, g, b, a = 255] = palette[indices[i]!] ?? [0, 0, 0, 0];
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = a;
  }
  return out;
}

/** Paint indexed pixels to a canvas at integer zoom (nearest-neighbor). */
export function paintIndices(
  canvas: HTMLCanvasElement,
  indices: Uint8Array,
  palette: RGBA[],
  width: number,
  height: number,
  zoom: number,
): void {
  const z = Math.max(1, Math.floor(zoom));
  canvas.width = width * z;
  canvas.height = height * z;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  const img = ctx.createImageData(width, height);
  img.data.set(indicesToRgba(indices, palette));
  const flat = document.createElement("canvas");
  flat.width = width;
  flat.height = height;
  flat.getContext("2d")!.putImageData(img, 0, 0);
  ctx.drawImage(flat, 0, 0, width * z, height * z);
}

/** Composite indexed layers (index 0 = clear) to raw 1x RGBA bytes. */
export function compositeLayers(layers: RenderLayer[], palette: RGBA[], width: number, height: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    let v = 0;
    for (const layer of layers) {
      if (!layer.visible) continue;
      const c = layer.indices[i];
      if (c !== 0) v = c!;
    }
    const [r, g, b, a = 255] = palette[v] ?? [0, 0, 0, 0];
    px[i * 4] = r;
    px[i * 4 + 1] = g;
    px[i * 4 + 2] = b;
    px[i * 4 + 3] = a;
  }
  return px;
}

export function drawCheckerboard(ctx: CanvasRenderingContext2D, w: number, h: number, px: number): void {
  ctx.fillStyle = "#1c1b22";
  ctx.fillRect(0, 0, w * px, h * px);
  ctx.fillStyle = "#232230";
  const cell = Math.max(1, Math.floor(px / 2));
  for (let y = 0; y < h * px; y += cell * 2) {
    for (let x = 0; x < w * px; x += cell * 2) {
      ctx.fillRect(x, y, cell, cell);
      ctx.fillRect(x + cell, y + cell, cell, cell);
    }
  }
}

/** Full repaint: checkerboard, composite, integer-scaled blit, grid. */
export function renderStack(
  canvas: HTMLCanvasElement,
  layers: RenderLayer[],
  palette: RGBA[],
  width: number,
  height: number,
  zoom: number,
  showGrid: boolean,
): void {
  const z = Math.max(1, Math.floor(zoom));
  canvas.width = width * z;
  canvas.height = height * z;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  drawCheckerboard(ctx, width, height, z);
  const flat = document.createElement("canvas");
  flat.width = width;
  flat.height = height;
  const fctx = flat.getContext("2d")!;
  const blit = (ls: RenderLayer[], alpha: number): void => {
    const img = fctx.createImageData(width, height);
    img.data.set(compositeLayers(ls.map((l) => ({ ...l, opacity: undefined })), palette, width, height));
    fctx.clearRect(0, 0, width, height);
    fctx.putImageData(img, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.drawImage(flat, 0, 0, width * z, height * z);
    ctx.globalAlpha = 1;
  };
  // Onion-skin ghosts first, faint; then the real layers on top.
  for (const g of layers.filter((l) => l.visible && l.opacity !== undefined && l.opacity < 1)) blit([g], g.opacity!);
  blit(layers.filter((l) => l.opacity === undefined || l.opacity >= 1), 1);
  if (showGrid && z >= 4) {
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 1; x < width; x++) {
      ctx.moveTo(x * z + 0.5, 0);
      ctx.lineTo(x * z + 0.5, height * z);
    }
    for (let y = 1; y < height; y++) {
      ctx.moveTo(0, y * z + 0.5);
      ctx.lineTo(width * z, y * z + 0.5);
    }
    ctx.stroke();
  }
}

/** Pointer event → pixel coords, or null when outside the canvas. */
export function screenToPixel(canvas: HTMLCanvasElement, clientX: number, clientY: number, width: number, height: number): { x: number; y: number } | null {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor(((clientX - r.left) / r.width) * width);
  const y = Math.floor(((clientY - r.top) / r.height) * height);
  if (x < 0 || y < 0 || x >= width || y >= height) return null;
  return { x, y };
}

export function paletteCss(palette: RGBA[]): string[] {
  return palette.map(css);
}
