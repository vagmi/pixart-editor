import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { makeLayerStack, makePalette, type RGBA } from "@pixart/core";
import {
  bakePose,
  clampDelta,
  forwardKinematics,
  movableChain,
  solveChainToPose,
  type BoneDef,
  type BonePlacement,
  type Pose,
  type Vec,
} from "@pixart/rig";
import { loadLayer, loadProject, saveDoc, saveLayer, type PixartDoc, type PixartRig } from "../api/client.js";
import type { RenderLayer } from "../canvas/render.js";

export interface LayerData {
  name: string;
  visible: boolean;
  indices: Uint8Array;
}

export type Interact = "paint" | "rig";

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
  interact: Interact;
  rig: PixartRig | null;
  pose: Pose;
  selectedBone: string | null;
  fk: Record<string, BonePlacement>;
  viewLayers: RenderLayer[];
  /** Onion skin: a layer drawn faintly under the solo frame (null = off). */
  ghostLayer: string | null;
  setGhostLayer: (name: string | null) => void;
  open: (dir: string) => Promise<void>;
  selectLayer: (name: string) => void;
  selectColor: (index: number) => void;
  setZoom: (zoom: number) => void;
  setInteract: (mode: Interact) => void;
  toggleVisible: (name: string) => void;
  setPixel: (x: number, y: number, index: number) => void;
  moveLayer: (name: string, delta: -1 | 1) => void;
  addLayer: (name: string) => void;
  addLayerWithPixels: (name: string, indices: Uint8Array) => void;
  replaceRig: (rig: PixartRig | null) => void;
  setPaletteColors: (palette: RGBA[]) => void;
  addColor: (color: RGBA) => void;
  save: () => Promise<void>;
  createRig: () => void;
  deleteRig: () => void;
  selectBone: (id: string | null) => void;
  addBone: (parent: string | null) => void;
  deleteBone: (id: string) => void;
  updateBone: (id: string, patch: Partial<BoneDef>) => void;
  renameBone: (id: string, name: string) => void;
  setBinding: (layer: string, bone: string | null) => void;
  setOrigin: (origin: Vec) => void;
  setBoneDelta: (id: string, delta: number) => void;
  dragBoneTo: (chain: string[], target: Vec) => void;
  chainFor: (tipId: string) => string[] | null;
  resetPose: () => void;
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

function descendants(bones: BoneDef[], id: string): Set<string> {
  const kids = new Map<string, string[]>();
  for (const b of bones) {
    if (b.parent !== null) kids.set(b.parent, [...(kids.get(b.parent) ?? []), b.id]);
  }
  const out = new Set([id]);
  const stack = [id];
  while (stack.length > 0) {
    for (const k of kids.get(stack.pop()!) ?? []) {
      if (!out.has(k)) {
        out.add(k);
        stack.push(k);
      }
    }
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
  const [interact, setInteract] = useState<Interact>("paint");
  const [rig, setRig] = useState<PixartRig | null>(null);
  const [pose, setPose] = useState<Pose>({});
  const [selectedBone, setSelectedBone] = useState<string | null>(null);
  const [ghostLayer, setGhostLayer] = useState<string | null>(null);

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
      // Default to the visible main layer, not a leg hidden behind it.
      const firstFrame = Object.values(nextDoc.flipbooks ?? {})[0]?.frames[0];
      setSelectedLayer(firstFrame ?? (nextLayers.find((l) => l.name === "body") ?? nextLayers[nextLayers.length - 1])?.name ?? null);
      setSelectedColor(pal.length > 1 ? 1 : 0);
      setRig(nextDoc.rig);
      setPose({});
      setSelectedBone(nextDoc.rig?.bones[0]?.id ?? null);
      setDirty(false);
      // Fit the canvas: 8x for small sprites, ~2x for a 320px cut scene.
      setZoom(Math.max(1, Math.min(8, Math.floor(768 / Math.max(nextDoc.width, nextDoc.height)))));
      const rigNote = nextDoc.rig ? `, rig ${nextDoc.rig.bones.length} bones` : ", no rig";
      setStatus(`open ${nextDir}: ${nextLayers.length} layers, ${pal.length} colors${rigNote}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  const selectLayer = useCallback((name: string) => setSelectedLayer(name), []);
  const selectColor = useCallback((index: number) => setSelectedColor(index), []);
  const selectBone = useCallback((id: string | null) => setSelectedBone(id), []);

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

  const setPaletteColors = useCallback((colors: RGBA[]) => {
    setPalette(colors);
    setDirty(true);
  }, []);

  /** Add a layer with full pixel content, or replace the layer if it exists. */
  const addLayerWithPixels = useCallback(
    (name: string, indices: Uint8Array) => {
      if (!doc || indices.length !== doc.width * doc.height) return;
      setLayers((prev) => {
        if (prev.some((l) => l.name === name)) {
          return prev.map((l) => (l.name === name ? { ...l, indices: new Uint8Array(indices) } : l));
        }
        return [...prev, { name, visible: true, indices: new Uint8Array(indices) }];
      });
      setSelectedLayer(name);
      setDirty(true);
    },
    [doc],
  );

  const replaceRig = useCallback((next: PixartRig | null) => {
    setRig(next);
    setSelectedBone(next?.bones[0]?.id ?? null);
    setPose({});
    setDirty(true);
  }, []);

  const markDirtyRig = useCallback((next: PixartRig | null) => {
    setRig(next);
    setSelectedBone((prev) => (next && prev && next.bones.some((b) => b.id === prev) ? prev : (next?.bones[0]?.id ?? null)));
    setDirty(true);
  }, []);

  const createRig = useCallback(() => {
    if (!doc || rig) return;
    markDirtyRig({
      bones: [{ id: "body", parent: null, restAngle: 0, length: 0, minAngle: 0, maxAngle: 0 }],
      bindings: [],
      origin: { x: Math.floor(doc.width / 2), y: Math.floor(doc.height / 2) },
    });
    setPose({});
    setStatus("rig created: add bones, bind layers, drag on canvas in rig mode");
  }, [doc, rig, markDirtyRig]);

  const deleteRig = useCallback(() => {
    markDirtyRig(null);
    setPose({});
  }, [markDirtyRig]);

  const addBone = useCallback(
    (parent: string | null) => {
      if (!rig) return;
      let n = rig.bones.length + 1;
      let id = `bone-${n}`;
      while (rig.bones.some((b) => b.id === id)) id = `bone-${++n}`;
      markDirtyRig({ ...rig, bones: [...rig.bones, { id, parent, restAngle: 0, length: 8, minAngle: -Math.PI, maxAngle: Math.PI }] });
      setSelectedBone(id);
    },
    [rig, markDirtyRig],
  );

  const deleteBone = useCallback(
    (id: string) => {
      if (!rig) return;
      const gone = descendants(rig.bones, id);
      markDirtyRig({
        ...rig,
        bones: rig.bones.filter((b) => !gone.has(b.id)),
        bindings: rig.bindings.filter((bd) => !gone.has(bd.bone)),
      });
      setPose((prev) => {
        const next = { ...prev };
        for (const g of gone) delete next[g];
        return next;
      });
    },
    [rig, markDirtyRig],
  );

  const updateBone = useCallback(
    (id: string, patch: Partial<BoneDef>) => {
      if (!rig) return;
      markDirtyRig({ ...rig, bones: rig.bones.map((b) => (b.id === id ? { ...b, ...patch, id: b.id } : b)) });
    },
    [rig, markDirtyRig],
  );

  const renameBone = useCallback(
    (id: string, name: string) => {
      if (!rig) return;
      const clean = name.trim();
      if (!clean || clean === id || rig.bones.some((b) => b.id === clean)) return;
      markDirtyRig({
        ...rig,
        bones: rig.bones.map((b) => ({
          ...b,
          id: b.id === id ? clean : b.id,
          parent: b.parent === id ? clean : b.parent,
        })),
        bindings: rig.bindings.map((bd) => (bd.bone === id ? { ...bd, bone: clean } : bd)),
      });
      setPose((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        next[clean] = next[id]!;
        delete next[id];
        return next;
      });
      setSelectedBone(clean);
    },
    [rig, markDirtyRig],
  );

  const setBinding = useCallback(
    (layer: string, bone: string | null) => {
      if (!rig) return;
      const rest = rig.bindings.filter((bd) => bd.layer !== layer);
      markDirtyRig({ ...rig, bindings: bone ? [...rest, { layer, bone }] : rest });
    },
    [rig, markDirtyRig],
  );

  const setOrigin = useCallback(
    (origin: Vec) => {
      if (!rig) return;
      markDirtyRig({ ...rig, origin });
    },
    [rig, markDirtyRig],
  );

  const setBoneDelta = useCallback(
    (id: string, delta: number) => {
      if (!rig) return;
      const bone = rig.bones.find((b) => b.id === id);
      if (!bone) return;
      const clamped = clampDelta(bone, delta);
      setPose((prev) => ({ ...prev, [id]: clamped }));
    },
    [rig],
  );

  const dragBoneTo = useCallback(
    (chain: string[], target: Vec) => {
      if (!rig) return;
      try {
        setPose((prev) => solveChainToPose(rig.bones, prev, chain, target, rig.origin));
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [rig],
  );

  const chainFor = useCallback(
    (tipId: string): string[] | null => {
      if (!rig) return null;
      try {
        return movableChain(rig.bones, tipId);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return null;
      }
    },
    [rig],
  );

  const resetPose = useCallback(() => setPose({}), []);

  const save = useCallback(async () => {
    if (!doc) return;
    setError(null);
    try {
      const nextDoc: PixartDoc = {
        ...doc,
        layers: layers.map((l) => ({ name: l.name, file: `layers/${l.name}.png` })),
        palette: palette.map(([r, g, b, a = 255]) => [r, g, b, a]),
        rig,
        anims: doc.anims,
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
  }, [dir, doc, layers, palette, rig]);

  const fk = useMemo<Record<string, BonePlacement>>(
    () => (rig ? forwardKinematics(rig.bones, pose, rig.origin) : {}),
    [rig, pose],
  );

  const viewLayers = useMemo<RenderLayer[]>(() => {
    // Flipbook docs (explode, defeat…): frames are layers shown ONE at a
    // time — the selected frame, solo — never composited on each other.
    const frames = new Set(Object.values(doc?.flipbooks ?? {}).flatMap((f) => f.frames));
    const rigLayers = layers.filter((l) => !frames.has(l.name));
    if (frames.size && (rigLayers.length === 0 || (selectedLayer && frames.has(selectedLayer)))) {
      const solo = selectedLayer && frames.has(selectedLayer) ? selectedLayer : [...frames][0];
      const ghost = ghostLayer && ghostLayer !== solo ? layers.find((l) => l.name === ghostLayer) : undefined;
      const soloLayers = layers.filter((l) => l.name === solo).map((l) => ({ ...l, visible: true }));
      return ghost ? [{ ...ghost, visible: true, opacity: 0.28 }, ...soloLayers] : soloLayers;
    }
    // Characters with animations: rig parts composite; frame layers stay out.
    const shown = frames.size ? rigLayers : layers;
    if (!doc || !rig || rig.bones.length === 0) return shown;
    if (!Object.values(pose).some((v) => v !== 0)) return shown;
    const pal = makePalette(palette);
    const stack = makeLayerStack(doc.width, doc.height, pal);
    for (const l of shown) {
      const sl = stack.addLayer(l.name);
      sl.visible = l.visible;
      sl.buffer.data.set(l.indices);
    }
    const baked = bakePose(stack, rig.bones, {}, pose, rig.bindings, rig.origin);
    return [{ visible: true, indices: baked.data }];
  }, [doc, layers, palette, rig, pose, selectedLayer, ghostLayer]);

  const value = useMemo<ProjectContextValue>(
    () => ({
      dir, doc, layers, palette, selectedLayer, selectedColor, zoom,
      dirty, status, error, loading, interact, rig, pose, selectedBone, fk, viewLayers, ghostLayer, setGhostLayer,
      open, selectLayer, selectColor, setZoom, setInteract, toggleVisible,
      setPixel, moveLayer, addLayer, addColor, save,
      createRig, deleteRig, selectBone, addBone, deleteBone, updateBone,
      renameBone, setBinding, setOrigin, setBoneDelta, dragBoneTo, chainFor, resetPose,
      addLayerWithPixels, replaceRig, setPaletteColors,
    }),
    [dir, doc, layers, palette, selectedLayer, selectedColor, zoom, dirty, status, error, loading, interact, rig, pose, selectedBone, fk, viewLayers, ghostLayer, open, selectLayer, selectColor, toggleVisible, setPixel, moveLayer, addLayer, addColor, save, createRig, deleteRig, selectBone, addBone, deleteBone, updateBone, renameBone, setBinding, setOrigin, setBoneDelta, dragBoneTo, chainFor, resetPose, addLayerWithPixels, replaceRig, setPaletteColors],
  );
  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>;
}

export function useProject(): ProjectContextValue {
  const ctx = useContext(ProjectContext);
  if (!ctx) throw new Error(`useProject outside provider. Fix: render inside <ProjectProvider>.`);
  return ctx;
}
