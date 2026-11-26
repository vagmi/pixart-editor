import { useEffect, useRef, useState } from "react";
import { renderStack, screenToPixel } from "../canvas/render.js";
import { useProject } from "../state/project.js";

export function CanvasPanel() {
  const { doc, layers, palette, selectedLayer, selectedColor, zoom, setZoom, setPixel } = useProject();
  const ref = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<"pencil" | "eraser">("pencil");
  const [grid, setGrid] = useState(true);
  const painting = useRef(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !doc) return;
    renderStack(canvas, layers, palette, doc.width, doc.height, zoom, grid);
  }, [doc, layers, palette, zoom, grid]);

  if (!doc) return <section aria-label="canvas"><p>no project open</p></section>;

  const paint = (e: React.MouseEvent) => {
    const canvas = ref.current;
    if (!canvas || !selectedLayer) return;
    const p = screenToPixel(canvas, e.clientX, e.clientY, doc.width, doc.height);
    if (!p) return;
    setPixel(p.x, p.y, tool === "eraser" ? 0 : selectedColor);
  };

  return (
    <section aria-label="canvas">
      <div style={{ display: "flex", gap: 8, marginBottom: 8, alignItems: "center" }}>
        <button onClick={() => setTool("pencil")} disabled={tool === "pencil"}>pencil</button>
        <button onClick={() => setTool("eraser")} disabled={tool === "eraser"}>eraser</button>
        <label>zoom
          <select value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
            {[1, 2, 4, 8, 16].map((z) => <option key={z} value={z}>{z}x</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> grid</label>
        <span style={{ opacity: 0.6 }}>{doc.width}x{doc.height} · {selectedLayer ?? "no layer"}</span>
      </div>
      <canvas
        ref={ref}
        style={{ cursor: "crosshair", maxWidth: "100%" }}
        onMouseDown={(e) => { painting.current = true; paint(e); }}
        onMouseMove={(e) => { if (painting.current) paint(e); }}
        onMouseUp={() => { painting.current = false; }}
        onMouseLeave={() => { painting.current = false; }}
      />
    </section>
  );
}
