// @pixart/core — canvas-agnostic pixel model. Pure data + pure functions.
// No DOM, no Node-only imports: runs in agents (Node) and studio (browser).

export type RGBA = [r: number, g: number, b: number, a?: number];

export interface Palette {
  readonly size: number;
  colors(): RGBA[];
  add(color: RGBA): number;
  get(index: number): RGBA;
  nearestIndex(color: RGBA): number;
}

export interface PixelBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  get(x: number, y: number): number;
  set(x: number, y: number, index: number): void;
  fillRect(x: number, y: number, w: number, h: number, index: number): void;
  blit(src: PixelBuffer, dx: number, dy: number): void;
  flipHorizontal(): void;
  clone(): PixelBuffer;
  toRGBA(palette: Palette): Uint8ClampedArray;
}

export type BlendMode = "normal";

export interface Layer {
  name: string;
  visible: boolean;
  opacity: number;
  blend: BlendMode;
  buffer: PixelBuffer;
}

export interface LayerStack {
  readonly layers: Layer[];
  addLayer(name: string, fillIndex?: number): Layer;
  removeLayer(name: string): void;
  moveLayer(name: string, toIndex: number): void;
  composite(): PixelBuffer;
  toRGBA(): Uint8ClampedArray;
}

export function mulberry32(seed = 1): () => number {
  let a = seed >>> 0;
  return function next(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sameColor(a: RGBA, b: RGBA): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && (a[3] ?? 255) === (b[3] ?? 255);
}

export function makePalette(colors: RGBA[] = []): Palette {
  const list: RGBA[] = colors.map((c) => [...c] as RGBA);
  return {
    get size(): number {
      return list.length;
    },
    colors(): RGBA[] {
      return list.map((c) => [...c] as RGBA);
    },
    add(color: RGBA): number {
      const existing = list.findIndex((c) => sameColor(c, color));
      if (existing !== -1) return existing;
      list.push([...color] as RGBA);
      return list.length - 1;
    },
    get(index: number): RGBA {
      const c = list[index];
      if (!c) throw new RangeError(`palette index out of range: ${index}`);
      return [...c] as RGBA;
    },
    nearestIndex([r, g, b, a = 255]: RGBA): number {
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        const da = (c[3] ?? 255) - a;
        const dr = c[0] - r;
        const dg = c[1] - g;
        const db = c[2] - b;
        const d = dr * dr + dg * dg + db * db + da * da * 2;
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      return best;
    },
  };
}

export function makePixelBuffer(width: number, height: number, fillIndex = 0): PixelBuffer {
  if (!Number.isInteger(width) || width <= 0 || width > 2048) throw new RangeError(`width out of range: ${width}`);
  if (!Number.isInteger(height) || height <= 0 || height > 2048)
    throw new RangeError(`height out of range: ${height}`);
  const data = new Uint8Array(width * height).fill(fillIndex);

  const at = (x: number, y: number): number => y * width + x;
  const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height;

  return {
    width,
    height,
    data,
    get(x: number, y: number): number {
      if (!inBounds(x, y)) return 0;
      return data[at(x, y)];
    },
    set(x: number, y: number, index: number): void {
      if (!inBounds(x, y)) return;
      data[at(x, y)] = index;
    },
    fillRect(x: number, y: number, w: number, h: number, index: number): void {
      for (let j = y; j < y + h; j++) {
        for (let i = x; i < x + w; i++) {
          if (inBounds(i, j)) data[at(i, j)] = index;
        }
      }
    },
    blit(src: PixelBuffer, dx: number, dy: number): void {
      for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
          const tx = dx + x;
          const ty = dy + y;
          if (inBounds(tx, ty)) data[at(tx, ty)] = src.get(x, y);
        }
      }
    },
    flipHorizontal(): void {
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < Math.floor(width / 2); x++) {
          const a = at(x, y);
          const b = at(width - 1 - x, y);
          const tmp = data[a];
          data[a] = data[b];
          data[b] = tmp;
        }
      }
    },
    clone(): PixelBuffer {
      const next = makePixelBuffer(width, height);
      next.data.set(data);
      return next;
    },
    toRGBA(palette: Palette): Uint8ClampedArray {
      const out = new Uint8ClampedArray(width * height * 4);
      for (let i = 0; i < data.length; i++) {
        const [r, g, b, a = 255] = palette.get(data[i]);
        out[i * 4] = r;
        out[i * 4 + 1] = g;
        out[i * 4 + 2] = b;
        out[i * 4 + 3] = a;
      }
      return out;
    },
  };
}

/**
 * Close 1px transparent pinholes left when layers rotate about different
 * pivots (body hole edge vs leg edge separate by a pixel). Fills index-0
 * pixels whose 4-neighbors are all opaque, iterating to fixpoint. Genuine
 * gaps (connected to the background) always have a transparent neighbor,
 * so silhouettes are untouched.
 */
export function closePinholes(buf: PixelBuffer): void {
  for (let iter = 0; iter < 8; iter++) {
    let filled = 0;
    const snapshot = Uint8Array.from(buf.data);
    const at = (x: number, y: number): number => snapshot[y * buf.width + x]!;
    for (let y = 0; y < buf.height; y++) {
      for (let x = 0; x < buf.width; x++) {
        if (at(x, y) !== 0) continue;
        const nbs: number[] = [];
        if (x > 0) nbs.push(at(x - 1, y));
        if (x < buf.width - 1) nbs.push(at(x + 1, y));
        if (y > 0) nbs.push(at(x, y - 1));
        if (y < buf.height - 1) nbs.push(at(x, y + 1));
        if (nbs.length === 4 && nbs.every((n) => n !== 0)) {
          const freq = new Map<number, number>();
          for (const n of nbs) freq.set(n, (freq.get(n) ?? 0) + 1);
          let best = nbs[0]!;
          let bestN = -1;
          for (const [c, n] of freq) if (n > bestN) { best = c; bestN = n; }
          buf.set(x, y, best);
          filled++;
        }
      }
    }
    if (filled === 0) return;
  }
}

export function makeLayerStack(width: number, height: number, palette: Palette): LayerStack {  const layers: Layer[] = [];

  const composite = (): PixelBuffer => {
    const out = makePixelBuffer(width, height, 0);
    for (const layer of layers) {
      if (!layer.visible) continue;
      // Normal blend, full opacity for v0.1 (opacity/blend modes land next).
      // Transparent index 0 is treated as clear.
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const v = layer.buffer.get(x, y);
          if (v !== 0) out.set(x, y, v);
        }
      }
    }
    return out;
  };

  const find = (name: string): number => {
    const i = layers.findIndex((l) => l.name === name);
    if (i === -1) throw new Error(`unknown layer: ${name}`);
    return i;
  };

  return {
    get layers(): Layer[] {
      return layers;
    },
    addLayer(name: string, fillIndex = 0): Layer {
      const buffer = makePixelBuffer(width, height, fillIndex);
      const layer: Layer = { name, visible: true, opacity: 1, blend: "normal", buffer };
      layers.push(layer);
      return layer;
    },
    removeLayer(name: string): void {
      layers.splice(find(name), 1);
    },
    moveLayer(name: string, toIndex: number): void {
      const [layer] = layers.splice(find(name), 1);
      layers.splice(Math.max(0, Math.min(toIndex, layers.length)), 0, layer);
    },
    composite,
    toRGBA(): Uint8ClampedArray {
      return composite().toRGBA(palette);
    },
  };
}
