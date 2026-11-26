import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { RGBA } from "@pixart/core";
import { loadLayer, loadProject, saveDoc, saveLayer, type PixartDoc } from "../api/client.js";

export interface LayerData {
  name: string;
  visible: boolean;
  indices: Uint8Array;
}

interface ProjectContextValue {
  dir: string;
  doc: PixartDoc | null;
  layers: LayerData[];
  palette: RGBA[];
  selectedLayer: string | null;
  selectedColor: number;
  zoom: number;
  dirty: boolean;
  status: string;
  error: string | null;
  loading: boolean;
  open: (dir: string) => Promise<void>;
  selectLayer: (name: string) => void;
  selectColor: (index: number) => void;
  setZoom: (zoom: number) => void;
  toggleVisible: (name: string) => void;
  setPixel: (x: number, y: number, index: number) => void;
  moveLayer: (name: string, delta: -1 | 1) => void;
  addLayer: (name: string) => void;
  addColor: (color: RGBA) => void;
  save: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextValue | null>(null);

function rgbaToIndices(rgba: Uint8ClampedArray, palette: RGBA[]): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    if (rgba[i * 4 + 3]! < 128) {
      out[i] = 0;
      continue;
    }
    let best = 0;
    let bestD = Infinity;
    for (let p = 0; p < palette.length; p++) {
      const c = palette[p]!;
      if ((c[3] ?? 255) < 128) continue;
      const dr = c[0] - rgba[i * 4]!;
      const dg = c[1] - rgba[i * 4 + 1]!;
      const db = c[2] - rgba[i * 4 + 2]!;
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    out[i] = best;
  }
  return out;
}

function indicesToRgba(indices: Uint8Array, palette: RGBA[]): Uint8ClampedArray {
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

export function ProjectProvider({ children }: { children: ReactNode }) {
  const [dir, setDir] = useState("");
  const [doc, setDoc] = useState<PixartDoc | null>(null);
  const [layers, setLayers] = useState<LayerData[]>([]);
  const [palette, setPalette] = useState<RGBA[]>([]);
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null);
  const [selectedColor, setSelectedColor] = useState(1);
  const [zoom, setZoom] = useState(8);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState("open a sprite dir (?dir=) to begin");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const open = useCallback(async (nextDir: string) => {
    setLoading(true);
    setError(null);
    try {
      const { doc: nextDoc } = await loadProject(nextDir);
      const pal: RGBA[] = nextDoc.palette.map(([r, g, b, a = 255]) => [r, g, b, a]);
      const nextLayers: LayerData[] = [];
      for (const ref of nextDoc.layers) {
        const img = await loadLayer(nextDir, ref.file);
        nextLayers.push({ name: ref.name, visible: true, indices: rgbaToIndices(img.rgba, pal) });
      }
      setDir(nextDir);
      setDoc(nextDoc);
      setLayers(nextLayers);
      setPalette(pal);
      setSelectedLayer(nextLayers[0]?.name ?? null);
      setSelectedColor(pal.length > 1 ? 1 : 0);
      setDirty(false);
      setStatus(`open ${nextDir}: ${nextLayers.length} layers, ${pal.length} colors`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const selectLayer = useCallback((name: string) => setSelectedLayer(name), []);
  const selectColor = useCallback((index: number) => setSelectedColor(index), []);

  const toggleVisible = useCallback((name: string) => {
    setLayers((prev) => prev.map((l) => (l.name === name ? { ...l, visible: !l.visible } : l)));
    setDirty(true);
  }, []);

  const setPixel = useCallback(
    (x: number, y: number, index: number) => {
      if (!doc || !selectedLayer) return;
      setLayers((prev) =>
        prev.map((l) => {
          if (l.name !== selectedLayer) return l;
          const next = new Uint8Array(l.indices);
          next[y * doc.width + x] = index;
          return { ...l, indices: next };
        }),
      );
      setDirty(true);
    },
    [doc, selectedLayer],
  );

  const moveLayer = useCallback((name: string, delta: -1 | 1) => {
    setLayers((prev) => {
      const i = prev.findIndex((l) => l.name === name);
      const j = i + delta;
      if (i === -1 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      const [l] = next.splice(i, 1);
      next.splice(j, 0, l!);
      return next;
    });
    setDirty(true);
  }, []);

  const addLayer = useCallback(
    (name: string) => {
      const clean = name.trim();
      if (!doc || !clean || layers.some((l) => l.name === clean)) return;
      setLayers((prev) => [...prev, { name: clean, visible: true, indices: new Uint8Array(doc.width * doc.height) }]);
      setSelectedLayer(clean);
      setDirty(true);
    },
    [doc, layers],
  );

  const addColor = useCallback((color: RGBA) => {
    setPalette((prev) => [...prev, color]);
    setDirty(true);
  }, []);

  const save = useCallback(async () => {
    if (!doc) return;
    setError(null);
    try {
      const nextDoc: PixartDoc = {
        ...doc,
        layers: layers.map((l) => ({ name: l.name, file: `layers/${l.name}.png` })),
        palette: palette.map(([r, g, b, a = 255]) => [r, g, b, a]),
      };
      for (const l of layers) {
        await saveLayer(dir, l.name, doc.width, doc.height, indicesToRgba(l.indices, palette));
      }
      await saveDoc(dir, nextDoc);
      setDoc(nextDoc);
      setDirty(false);
      setStatus(`saved ${dir}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [dir, doc, layers, palette]);

  const value = useMemo<ProjectContextValue>(
    () => ({
      dir, doc, layers, palette, selectedLayer, selectedColor, zoom,
      dirty, status, error, loading,
      open, selectLayer, selectColor, setZoom, toggleVisible,
      setPixel, moveLayer, addLayer, addColor, save,
    }),
    [dir, doc, layers, palette, selectedLayer, selectedColor, zoom, dirty, status, error, loading, open, selectLayer, selectColor, toggleVisible, setPixel, moveLayer, addLayer, addColor, save],
  );
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error(`useProject outside provider. Fix: render inside <ProjectProvider>.`);
  return ctx;
}
