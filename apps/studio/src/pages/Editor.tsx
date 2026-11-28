// Pixel editor for one sequence. Center: canvas. Bottom: the selected
// animation's frames (live thumbnails, onion skin, looping preview) — or the
// body parts for rig clips / the base sprite. Right: palette, layers, rig.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronDown, Layers, LoaderCircle, Save } from "lucide-react";
import type { RGBA } from "@pixart/core";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CanvasPanel } from "../panels/CanvasPanel.js";
import { LayersPanel } from "../panels/LayersPanel.js";
import { PalettePanel } from "../panels/PalettePanel.js";
import { RigPanel } from "../panels/RigPanel.js";
import { GeneratePanel } from "../panels/GeneratePanel.js";
import { exportApi } from "../api/client.js";
import { paintIndices } from "../canvas/render.js";
import { useProject } from "../state/project.js";
import { notifyProjectChanged } from "../router.js";

function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border border-border">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full flex items-center justify-between px-3 py-2 text-sm font-semibold cursor-pointer">
        {title}
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="px-3 pb-3 border-t border-border pt-3">{children}</div>}
    </div>
  );
}

/** Live thumbnail from in-memory indices (updates as you paint). */
function LiveThumb({ indices, palette, w, h, size = 64 }: { indices: Uint8Array | undefined; palette: RGBA[]; w: number; h: number; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current && indices) paintIndices(ref.current, indices, palette, w, h, 1); }, [indices, palette, w, h]);
  const k = size / Math.max(w, h);
  return <canvas ref={ref} style={{ width: w * k, height: h * k, imageRendering: "pixelated" }} />;
}

/** Loops the frames (in-memory) at fps — what the sequence looks like now. */
function MiniPlayer({ frames, palette, w, h, fps }: { frames: (Uint8Array | undefined)[]; palette: RGBA[]; w: number; h: number; fps: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setI((x) => (x + 1) % Math.max(1, frames.length)), 1000 / Math.max(1, fps));
    return () => window.clearInterval(id);
  }, [frames.length, fps]);
  return <LiveThumb indices={frames[i % Math.max(1, frames.length)]} palette={palette} w={w} h={h} size={96} />;
}

const CHECKER = "bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)] bg-[length:8px_8px]";

/** Saving also re-exports out/ so the scene, GIFs and sheets never go stale. */
export function EditorPage({ dir, title, anim, onBack, onAnim }: { dir: string; title: string; anim?: string | null; onBack?: () => void; onAnim?: (name: string | null) => void }) {
  const { open, save, dirty, status, error, loading, doc, layers, palette, selectedLayer, selectLayer, setGhostLayer, ghostLayer } = useProject();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [onion, setOnion] = useState(true);

  useEffect(() => { void open(dir); }, [dir, open]);

  const flipbooks = doc?.flipbooks ?? {};
  const fb = anim ? flipbooks[anim] : undefined;
  const flipFrames = useMemo(() => new Set(Object.values(flipbooks).flatMap((f) => f.frames)), [flipbooks]);
  const parts = layers.filter((l) => !flipFrames.has(l.name));
  // The strip: this animation's frames, or the body parts (rig clips / base).
  const strip = fb ? fb.frames : parts.length ? parts.map((l) => l.name) : layers.slice(0, 1).map((l) => l.name);
  const byName = useMemo(() => new Map(layers.map((l) => [l.name, l.indices])), [layers]);

  // Entering a sequence selects its first frame; leaving clears the ghost.
  useEffect(() => {
    if (!doc) return;
    if (fb && (!selectedLayer || !fb.frames.includes(selectedLayer))) selectLayer(fb.frames[Math.min(1, fb.frames.length - 1)]!);
    if (!fb && selectedLayer && flipFrames.has(selectedLayer) && parts.length) selectLayer((parts.find((l) => l.name === "body") ?? parts[parts.length - 1]!).name);
  }, [doc, anim]); // eslint-disable-line react-hooks/exhaustive-deps

  // Onion skin = previous frame of this sequence.
  useEffect(() => {
    if (!fb || !onion || !selectedLayer) return setGhostLayer(null);
    const i = fb.frames.indexOf(selectedLayer);
    setGhostLayer(i > 0 ? fb.frames[i - 1]! : null);
  }, [fb, onion, selectedLayer, setGhostLayer]);
  useEffect(() => () => setGhostLayer(null), [setGhostLayer]);

  const onSave = async (): Promise<void> => {
    setSaving(true);
    setNote(null);
    try {
      await save();
      const { exported } = await exportApi(dir);
      setNote(`saved + re-exported ${exported.length} files`);
      notifyProjectChanged();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (dirty) void onSave();
      }
      // , and . step through the strip (like most animation tools).
      if ((e.key === "," || e.key === ".") && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        const i = strip.indexOf(selectedLayer ?? "");
        const n = strip[(i + (e.key === "." ? 1 : -1) + strip.length) % strip.length];
        if (n) selectLayer(n);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const animNames = Object.keys(flipbooks);
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <header className="h-12 shrink-0 border-b border-border flex items-center gap-2 px-3">
        {onBack && <Button variant="ghost" size="icon" aria-label="back to scene" onClick={onBack}><ArrowLeft /></Button>}
        <h1 className="font-semibold truncate max-w-[200px]">{title}</h1>
        {onAnim && (
          <div className="flex gap-1 overflow-x-auto" role="tablist" aria-label="sequence">
            <button role="tab" aria-selected={!fb} onClick={() => onAnim(null)}
              className={cn("h-7 px-2.5 rounded-md text-xs border cursor-pointer whitespace-nowrap", !fb ? "border-ring bg-ring/10" : "border-transparent text-muted-foreground hover:bg-secondary")}>
              {doc?.rig ? "body parts" : "base"}
            </button>
            {animNames.map((n) => (
              <button key={n} role="tab" aria-selected={anim === n} onClick={() => onAnim(n)}
                className={cn("h-7 px-2.5 rounded-md text-xs border cursor-pointer whitespace-nowrap", anim === n ? "border-ring bg-ring/10" : "border-transparent text-muted-foreground hover:bg-secondary")}>
                {n}
              </button>
            ))}
          </div>
        )}
        <span className="flex-1" />
        <span className="text-xs text-muted-foreground truncate max-w-[30%]" role="status" title={note ?? status}>{loading ? "opening…" : note ?? (dirty ? "unsaved changes" : "")}</span>
        <Button variant="default" size="sm" onClick={() => void onSave()} disabled={!dirty || saving} title="Save (⌘S) — also re-exports sheets, GIFs and Phaser code">
          {saving ? <LoaderCircle className="animate-spin" /> : <Save />} Save{dirty ? " *" : ""}
        </Button>
      </header>
      {error && <p role="alert" className="px-4 py-2 text-destructive whitespace-pre-wrap">{error}</p>}
      {doc && (
        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 flex flex-col min-h-0">
            <div className="flex-1 min-h-0 overflow-auto p-3"><CanvasPanel /></div>

            <section className="h-[148px] shrink-0 border-t border-border flex items-center gap-3 px-3" aria-label="frame strip">
              <div className="shrink-0 space-y-1 text-xs">
                <p className="font-semibold">{fb ? anim : doc.rig ? "Body parts" : "Base sprite"}</p>
                <p className="text-muted-foreground">{fb ? `${fb.frames.length} frames · ${fb.fps} fps` : doc.rig ? "rig clips re-bake on save" : "frame 0 of every animation"}</p>
                {fb && (
                  <label className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                    <input type="checkbox" checked={onion} onChange={(e) => setOnion(e.target.checked)} /> onion skin
                  </label>
                )}
                <p className="text-[10px] text-muted-foreground/70">, / . step frames</p>
              </div>
              <ol className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto list-none p-0 py-2" aria-label="frames">
                {strip.map((name, i) => (
                  <li key={name + i}>
                    <button onClick={() => selectLayer(name)} aria-label={fb ? `frame ${i}` : `part ${name}`} aria-pressed={selectedLayer === name}
                      className={cn("flex flex-col items-center gap-0.5 rounded-md border p-1 cursor-pointer", CHECKER, selectedLayer === name ? "border-ring" : ghostLayer === name ? "border-ring/40" : "border-border")}>
                      <span className="size-[72px] flex items-center justify-center"><LiveThumb indices={byName.get(name)} palette={palette} w={doc.width} h={doc.height} size={68} /></span>
                      <span className="text-[10px] text-muted-foreground max-w-[76px] truncate">{fb ? (i === 0 ? "0 · base" : i) : name}</span>
                    </button>
                  </li>
                ))}
              </ol>
              {fb && (
                <div className={cn("shrink-0 rounded-md border border-border p-1 flex flex-col items-center", CHECKER)} aria-label="sequence preview">
                  <span className="size-[100px] flex items-center justify-center"><MiniPlayer frames={fb.frames.map((f) => byName.get(f))} palette={palette} w={doc.width} h={doc.height} fps={fb.fps} /></span>
                  <span className="text-[10px] text-muted-foreground">preview</span>
                </div>
              )}
            </section>
          </div>

          <aside className="w-[290px] shrink-0 border-l border-border overflow-y-auto p-3 space-y-3" aria-label="properties">
            <PalettePanel />
            <Collapsible title="All layers"><LayersPanel /></Collapsible>
            {doc.rig && <Collapsible title="Rig (advanced)"><RigPanel /></Collapsible>}
            <Collapsible title="Add layer with AI (advanced)"><GeneratePanel /></Collapsible>
            <p className="text-[11px] text-muted-foreground flex items-start gap-1.5"><Layers className="size-3.5 shrink-0 mt-0.5" />{fb ? "Each frame is its own layer; only the selected frame is shown (previous frame faintly, with onion skin)." : "Painting edits the selected layer."}</p>
          </aside>
        </div>
      )}
    </div>
  );
}
