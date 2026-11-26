import { useEffect, useState } from "react";
import { CanvasPanel } from "./panels/CanvasPanel.js";
import { LayersPanel } from "./panels/LayersPanel.js";
import { PalettePanel } from "./panels/PalettePanel.js";
import { useProject } from "./state/project.js";

export function App() {
  const { dir, open, save, dirty, status, error, loading } = useProject();
  const [input, setInput] = useState("");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("dir");
    if (q) {
      setInput(q);
      void open(q);
    }
  }, [open]);

  return (
    <div style={{ padding: 16, maxWidth: 1200 }}>
      <header style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
        <h1 style={{ fontSize: 16, margin: "0 12px 0 0" }}>pixart studio</h1>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) void open(input.trim());
          }}
          style={{ display: "flex", gap: 6, flex: 1 }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="sprite dir, e.g. /tmp/my-assets/hero"
            aria-label="sprite dir"
            style={{ flex: 1 }}
          />
          <button type="submit" disabled={loading}>{loading ? "opening…" : "open"}</button>
        </form>
        <button onClick={() => void save()} disabled={!dir || !dirty}>save{dirty ? " *" : ""}</button>
      </header>
      <p style={{ opacity: 0.65, marginTop: 0 }} role="status">{status}</p>
      {error && <p role="alert" style={{ color: "#ff9d9d", whiteSpace: "pre-wrap" }}>{error}</p>}
      {dir && (
        <main style={{ display: "grid", gridTemplateColumns: "1fr 240px", gap: 16 }}>
          <CanvasPanel />
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <LayersPanel />
            <PalettePanel />
          </div>
        </main>
      )}
    </div>
  );
}
