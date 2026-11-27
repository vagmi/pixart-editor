import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { renderStack, screenToPixel } from "../canvas/render.js";
import { drawRigOverlay, hitBoneJoint } from "../canvas/rigOverlay.js";
import { useProject } from "../state/project.js";

export function CanvasPanel() {
  const {
    doc, viewLayers, palette, selectedLayer, selectedColor, zoom, setZoom,
    setPixel, interact, setInteract, rig, fk, selectedBone, selectBone,
    chainFor, dragBoneTo,
  } = useProject();
  const ref = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<"pencil" | "eraser">("pencil");
  const [grid, setGrid] = useState(true);
  const painting = useRef(false);
  const dragChain = useRef<string[] | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !doc) return;
    renderStack(canvas, viewLayers, palette, doc.width, doc.height, zoom, grid);
    if (rig) {
      const ctx = canvas.getContext("2d");
      if (ctx) drawRigOverlay(ctx, rig.bones, fk, selectedBone, zoom);
    }
  }, [doc, viewLayers, palette, zoom, grid, rig, fk, selectedBone]);

  if (!doc) return <section aria-label="canvas"><p>no project open</p></section>;

  const pixelOf = (e: React.MouseEvent) => {
    const canvas = ref.current;
    if (!canvas) return null;
    return screenToPixel(canvas, e.clientX, e.clientY, doc.width, doc.height);
  };

  const onDown = (e: React.MouseEvent) => {
    if (interact === "rig" && rig) {
      const p = pixelOf(e);
      if (!p) return;
      const hit = hitBoneJoint(fk, rig.bones.map((b) => b.id), p.x, p.y, Math.max(1.5, 6 / zoom));
      if (hit) {
        selectBone(hit);
        dragChain.current = chainFor(hit);
        if (dragChain.current) dragBoneTo(dragChain.current, p);
      }
      return;
    }
    painting.current = true;
    const p = pixelOf(e);
    if (p && selectedLayer) setPixel(p.x, p.y, tool === "eraser" ? 0 : selectedColor);
  };

  const onMove = (e: React.MouseEvent) => {
    if (dragChain.current) {
      const p = pixelOf(e);
      if (p) dragBoneTo(dragChain.current, p);
      return;
    }
    if (painting.current && selectedLayer) {
      const p = pixelOf(e);
      if (p) setPixel(p.x, p.y, tool === "eraser" ? 0 : selectedColor);
    }
  };

  const onUp = () => {
    painting.current = false;
    dragChain.current = null;
  };

  return (
    <section aria-label="canvas" className="space-y-2">
      <div className="flex gap-1.5 items-center flex-wrap">
        <Button size="sm" variant={interact === "paint" ? "default" : "outline"} onClick={() => setInteract("paint")}>paint</Button>
        <Button size="sm" variant={interact === "rig" ? "default" : "outline"} onClick={() => setInteract("rig")} disabled={!rig} title={rig ? "drag joints" : "create a rig first"}>rig</Button>
        <Button size="sm" variant={tool === "pencil" ? "secondary" : "ghost"} onClick={() => setTool("pencil")} disabled={interact !== "paint"}>pencil</Button>
        <Button size="sm" variant={tool === "eraser" ? "secondary" : "ghost"} onClick={() => setTool("eraser")} disabled={interact !== "paint"}>eraser</Button>
        <Label className="gap-1 font-normal">zoom
          <Select value={String(zoom)} onValueChange={(v) => setZoom(Number(v))}>
            <SelectTrigger className="h-6 w-[72px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              {[1, 2, 4, 8, 16].map((z) => <SelectItem key={z} value={String(z)}>{z}x</SelectItem>)}
            </SelectContent>
          </Select>
        </Label>
        <Label className="gap-1 font-normal"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> grid</Label>
        <span className="text-muted-foreground">{doc.width}x{doc.height} · {interact === "rig" ? (selectedBone ?? "no bone") : (selectedLayer ?? "no layer")}</span>
      </div>
      <canvas
        ref={ref}
        style={{ cursor: interact === "rig" ? "grab" : "crosshair", maxWidth: "100%" }}
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
      />
    </section>
  );
}
