// @pixart/core — canvas-agnostic pixel model. Pure data + pure functions.
// No DOM, no Node-only imports: runs in agents (Node) and studio (browser).

export function mulberry32(seed = 1) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makePalette(colors = []) {
  const list = colors.map((c) => [...c]);
  return {
    get size() {
      return list.length;
    },
    colors() {
      return list.map((c) => [...c]);
    },
    add(color) {
      const existing = list.findIndex(
        (c) => c[0] === color[0] && c[1] === color[1] && c[2] === color[2] && (c[3] ?? 255) === (color[3] ?? 255),
      );
      if (existing !== -1) return existing;
      list.push([...color]);
      return list.length - 1;
    },
    get(index) {
      return [...list[index]];
    },
    nearestIndex([r, g, b, a = 255]) {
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

export function makePixelBuffer(width, height, fillIndex = 0) {
  if (!Number.isInteger(width) || width <= 0 || width > 2048) throw new RangeError(`width out of range: ${width}`);
  if (!Number.isInteger(height) || height <= 0 || height > 2048) throw new RangeError(`height out of range: ${height}`);
  const data = new Uint8Array(width * height).fill(fillIndex);

  const at = (x, y) => y * width + x;
  const inBounds = (x, y) => x >= 0 && y >= 0 && x < width && y < height;

  return {
    width,
    height,
    data,
    get(x, y) {
      if (!inBounds(x, y)) return 0;
      return data[at(x, y)];
    },
    set(x, y, index) {
      if (!inBounds(x, y)) return;
      data[at(x, y)] = index;
    },
    fillRect(x, y, w, h, index) {
      for (let j = y; j < y + h; j++) {
        for (let i = x; i < x + w; i++) {
          if (inBounds(i, j)) data[at(i, j)] = index;
        }
      }
    },
    blit(src, dx, dy) {
      for (let y = 0; y < src.height; y++) {
        for (let x = 0; x < src.width; x++) {
          const tx = dx + x;
          const ty = dy + y;
          if (inBounds(tx, ty)) data[at(tx, ty)] = src.get(x, y);
        }
      }
    },
    flipHorizontal() {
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
    clone() {
      const next = makePixelBuffer(width, height);
      next.data.set(data);
      return next;
    },
    toRGBA(palette) {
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

export function makeLayerStack(width, height, palette) {
  const layers = [];

  const composite = () => {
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

  return {
    get layers() {
      return layers;
    },
    addLayer(name, fillIndex = 0) {
      const buffer = makePixelBuffer(width, height, fillIndex);
      const layer = { name, visible: true, opacity: 1, blend: "normal", buffer };
      layers.push(layer);
      return layer;
    },
    removeLayer(name) {
      const i = layers.findIndex((l) => l.name === name);
      if (i === -1) throw new Error(`unknown layer: ${name}`);
      layers.splice(i, 1);
    },
    moveLayer(name, toIndex) {
      const from = layers.findIndex((l) => l.name === name);
      if (from === -1) throw new Error(`unknown layer: ${name}`);
      const [layer] = layers.splice(from, 1);
      layers.splice(Math.max(0, Math.min(toIndex, layers.length)), 0, layer);
    },
    composite,
    toRGBA() {
      return composite().toRGBA(palette);
    },
  };
}
