import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CanvasPanel } from "./panels/CanvasPanel.js";
import { LayersPanel } from "./panels/LayersPanel.js";
import { PalettePanel } from "./panels/PalettePanel.js";
import { RigPanel } from "./panels/RigPanel.js";
import { GeneratePanel } from "./panels/GeneratePanel.js";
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
    <div className="p-4 max-w-[1200px]">
      <header className="flex gap-2 items-center mb-1">
        <h1 className="text-base m-0 mr-3">pixart studio</h1>
        <form
          className="flex gap-1.5 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) void open(input.trim());
          }}
        >
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="sprite dir, e.g. /tmp/my-assets/hero"
            aria-label="sprite dir"
            className="flex-1"
          />
          <Button type="submit" disabled={loading}>{loading ? "opening…" : "open"}</Button>
        </form>
        <Button onClick={() => void save()} disabled={!dir || !dirty}>save{dirty ? " *" : ""}</Button>
      </header>
      <p className="opacity-65 mt-0" role="status">{status}</p>
      {error && <p role="alert" className="text-destructive whitespace-pre-wrap">{error}</p>}
      {dir ? (
        <main className="grid gap-4" style={{ gridTemplateColumns: "1fr 260px" }}>
          <CanvasPanel />
          <div className="flex flex-col gap-4">
            <LayersPanel />
            <PalettePanel />
            <RigPanel />
            <GeneratePanel />
          </div>
        </main>
      ) : (
        <main className="max-w-[420px]">
          <GeneratePanel />
        </main>
      )}
    </div>
  );
}
