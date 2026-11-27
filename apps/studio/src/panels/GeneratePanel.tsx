import { useEffect, useRef, useState } from "react";
import { addOutline, keyOutBackground, pixelize, splitQuadruped, type Pixelized } from "@pixart/ai";
import type { RGBA } from "@pixart/core";
import { decodePNGbrowser } from "@pixart/io/browser";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { b64ToBytes, generateImage, saveDoc, type PixartDoc } from "../api/client.js";
import { paintIndices } from "../canvas/render.js";
import { useProject } from "../state/project.js";

/** Append-dedupe colors; remap[i] = merged index for add[i]. */
function mergePalette(base: RGBA[], add: RGBA[]): { palette: RGBA[]; remap: number[] } {
  const key = (c: RGBA): string => `${c[0]},${c[1]},${c[2]},${c[3] ?? 255}`;
  const seen = new Map(base.map((c, i) => [key(c), i]));
  const palette: RGBA[] = base.map((c) => [...c] as RGBA);
  const remap = add.map((c) => {
    const k = key(c);
    let i = seen.get(k);
    if (i === undefined) {
      i = palette.length;
      seen.set(k, i);
      palette.push([...c] as RGBA);
    }
    return i;
  });
  return { palette, remap };
}

/** Standalone: works with no project open (first-sprite flow). */
export function NewSpriteForm() {
  const { open } = useProject();
  const [newDir, setNewDir] = useState("");
  const [newW, setNewW] = useState(128);
  const [newH, setNewH] = useState(128);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const onNewSprite = async (): Promise<void> => {
    const target = newDir.trim();
    if (!target || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const blank: PixartDoc = {
        version: 1, width: Math.max(1, Math.floor(newW)), height: Math.max(1, Math.floor(newH)),
        layers: [], palette: [[0, 0, 0, 0]], rig: null, anims: {},
      };
      await saveDoc(target, blank);
      await open(target);
      setMsg(`new sprite ${target} (${blank.width}x${blank.height})`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-1.5 border border-border rounded-md p-2"
      onSubmit={(e) => { e.preventDefault(); void onNewSprite(); }}
    >
      <p className="text-muted-foreground">new blank sprite</p>
      <Input value={newDir} onChange={(e) => setNewDir(e.target.value)} placeholder="dir, e.g. /tmp/my-game/slime" aria-label="new sprite dir" className="h-6" />
      <div className="flex gap-2">
        <Label className="gap-1 font-normal">w<Input type="number" value={newW} onChange={(e) => setNewW(Number(e.target.value))} className="h-6 w-[72px]" /></Label>
        <Label className="gap-1 font-normal">h<Input type="number" value={newH} onChange={(e) => setNewH(Number(e.target.value))} className="h-6 w-[72px]" /></Label>
        <Button size="sm" type="submit" disabled={busy}>create</Button>
      </div>
      {msg && <p role="status" className="text-muted-foreground">{msg}</p>}
    </form>
  );
}

export function GeneratePanel() {
  const {
    doc, palette,
    addLayerWithPixels, replaceRig, setPaletteColors,
  } = useProject();
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState("nano-banana");
  const [outW, setOutW] = useState(64);
  const [outH, setOutH] = useState(64);
  const [mode, setMode] = useState<"clean" | "faithful">("clean");
  const [useDocPalette, setUseDocPalette] = useState(true);
  const [layerBase, setLayerBase] = useState("gen");
  const [layering, setLayering] = useState<"single" | "quadruped">("single");
  const [autoRig, setAutoRig] = useState(true);
  const [keyOut, setKeyOut] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [px, setPx] = useState<Pixelized | null>(null);
  const [masterDims, setMasterDims] = useState("");
  const previewRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = previewRef.current;
    if (!canvas || !px) return;
    const z = px.width <= 32 ? 4 : px.width <= 64 ? 2 : 1;
    paintIndices(canvas, px.indices, px.palette, px.width, px.height, z);
  }, [px]);

  if (!doc) {
    return (
      <section aria-label="generate" className="space-y-2">
        <h2 className="text-sm font-semibold">generate</h2>
        <NewSpriteForm />
      </section>
    );
  }

  const onGenerate = async (): Promise<void> => {
    if (!prompt.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    setPx(null);
    try {
      const g = await generateImage(prompt, model);
      setMasterDims(`${g.width}x${g.height}`);
      const { rgba } = await decodePNGbrowser(b64ToBytes(g.pngB64));
      const keyed = keyOut ? keyOutBackground(rgba, g.width, g.height) : rgba;
      const out = pixelize(keyed, g.width, g.height, {
        outW, outH,
        mode,
        palette: useDocPalette && palette.length > 1 ? palette : undefined,
        maxColors: 20,
      });
      const outlined = addOutline(out);
      setPx(outlined);
      setMsg(`master ${g.width}x${g.height} → ${outW}x${outH}, ${outlined.palette.length} colors (incl. outline)`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onSaveSingle = async (): Promise<void> => {
    if (!px) return;
    const { palette: merged, remap } = mergePalette(palette, px.palette);
    const indices = new Uint8Array(px.indices.length);
    for (let i = 0; i < indices.length; i++) indices[i] = remap[px.indices[i]!]!;
    setPaletteColors(merged);
    addLayerWithPixels(layerBase || "gen", indices);
    if (merged.length > 256) setMsg(`saved; palette is ${merged.length} colors — GIF export needs ≤256.`);
    else setMsg(`saved ${layerBase || "gen"} (${px.width}x${px.height}) — press save to write disk.`);
  };

  const onSaveSplit = async (): Promise<void> => {
    if (!px) return;
    try {
      const lumAt = (x: number, y: number): number | null => {
        const v = px.indices[y * px.width + x]!;
        if (v === 0) return null;
        const [r, g, b] = px.palette[v]!;
        return 0.299 * r + 0.587 * g + 0.114 * b;
      };
      const origin = { x: Math.floor(px.width / 2), y: Math.floor(px.height / 2) };
      const split = splitQuadruped(px.indices, px.width, px.height, lumAt, origin);
      const { palette: merged, remap } = mergePalette(palette, px.palette);
      const masked = (mask: Uint8Array): Uint8Array => {
        const out = new Uint8Array(mask.length);
        for (let i = 0; i < mask.length; i++) {
          if (mask[i] && px.indices[i] !== 0) out[i] = remap[px.indices[i]!]!;
        }
        return out;
      };
      const [rFar, fFar, rNear, fNear] = split.layers.map((l) => masked(l.mask));
      const bodyName = layerBase || "gen";
      const full = new Uint8Array(px.indices.length);
      for (let i = 0; i < full.length; i++) full[i] = remap[px.indices[i]!]!;
      setPaletteColors(merged);
      addLayerWithPixels(split.layers[0]!.name, rFar);
      addLayerWithPixels(split.layers[1]!.name, fFar);
      addLayerWithPixels(bodyName, full);
      addLayerWithPixels(split.layers[2]!.name, rNear);
      addLayerWithPixels(split.layers[3]!.name, fNear);
      if (autoRig) {
        replaceRig({
          bones: split.bones,
          bindings: [
            split.bindings[0]!,
            split.bindings[1]!,
            { layer: bodyName, bone: "torso" },
            split.bindings[2]!,
            split.bindings[3]!,
          ],
          origin,
        });
      }
      setMsg(`split ${split.facesRight ? "facing right" : "facing left"} (row ${split.ySplit}) — press save to write disk.`);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <section aria-label="generate" className="space-y-2">
      <h2 className="text-sm font-semibold">generate</h2>
      {!doc.layers.length && <NewSpriteForm />}
      <div className="space-y-1.5">
        <Label className="font-normal">prompt
          <Input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="green slime monster, side view, 2d game sprite" aria-label="prompt" className="h-6" />
        </Label>
        <div className="flex gap-2 flex-wrap">
          <Label className="gap-1 font-normal">model
            <Select value={model} onValueChange={setModel}>
              <SelectTrigger className="h-6 w-[150px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="nano-banana">nano-banana</SelectItem>
                <SelectItem value="nano-banana-pro">nano-banana-pro</SelectItem>
              </SelectContent>
            </Select>
          </Label>
          <Label className="gap-1 font-normal">mode
            <Select value={mode} onValueChange={(v) => setMode(v as "clean" | "faithful")}>
              <SelectTrigger className="h-6 w-[110px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="clean">clean</SelectItem>
                <SelectItem value="faithful">faithful</SelectItem>
              </SelectContent>
            </Select>
          </Label>
        </div>
        <div className="flex gap-2">
          <Label className="gap-1 font-normal">out w<Input type="number" value={outW} onChange={(e) => setOutW(Math.max(1, Math.floor(Number(e.target.value))))} className="h-6 w-[72px]" /></Label>
          <Label className="gap-1 font-normal">out h<Input type="number" value={outH} onChange={(e) => setOutH(Math.max(1, Math.floor(Number(e.target.value))))} className="h-6 w-[72px]" /></Label>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Label className="gap-1 font-normal">layering
            <Select value={layering} onValueChange={(v) => setLayering(v as "single" | "quadruped")}>
              <SelectTrigger className="h-6 w-[130px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="single">single layer</SelectItem>
                <SelectItem value="quadruped">quadruped split</SelectItem>
              </SelectContent>
            </Select>
          </Label>
          <Label className="gap-1 font-normal">layer<Input value={layerBase} onChange={(e) => setLayerBase(e.target.value)} aria-label="layer base name" className="h-6 w-[110px]" /></Label>
        </div>
        <Label className="gap-1 font-normal"><input type="checkbox" checked={useDocPalette} onChange={(e) => setUseDocPalette(e.target.checked)} /> snap to project palette</Label>
        <Label className="gap-1 font-normal"><input type="checkbox" checked={keyOut} onChange={(e) => setKeyOut(e.target.checked)} /> key out backdrop</Label>
        {layering === "quadruped" && (
          <Label className="gap-1 font-normal"><input type="checkbox" checked={autoRig} onChange={(e) => setAutoRig(e.target.checked)} /> auto-rig (torso + leg pivots)</Label>
        )}
        <Button size="sm" onClick={() => void onGenerate()} disabled={busy || !prompt.trim()}>
          {busy ? "generating…" : "generate"}
        </Button>
        {msg && <p role={msg.includes("Fix:") ? "alert" : "status"} className={msg.includes("Fix:") ? "text-destructive whitespace-pre-wrap" : "text-muted-foreground"}>{msg}</p>}
        {px && (
          <div className="space-y-1.5">
            <canvas ref={previewRef} style={{ maxWidth: "100%" }} aria-label="pixelize preview" />
            <p className="text-muted-foreground">master {masterDims} · {px.palette.length} colors</p>
            {layering === "single" ? (
              <Button size="sm" variant="secondary" onClick={() => void onSaveSingle()}>save as layer</Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => void onSaveSplit()}>save split + rig</Button>
            )}
            <p className="text-muted-foreground">then press save (top bar) to write disk.</p>
          </div>
        )}
      </div>
    </section>
  );
}
