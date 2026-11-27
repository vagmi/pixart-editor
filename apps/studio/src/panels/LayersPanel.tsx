import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useProject } from "../state/project.js";

export function LayersPanel() {
  const { layers, selectedLayer, selectLayer, toggleVisible, moveLayer, addLayer } = useProject();
  const [name, setName] = useState("");
  return (
    <section aria-label="layers" className="space-y-2">
      <h2 className="text-sm font-semibold">layers</h2>
      <ul className="list-none p-0 space-y-0.5">
        {layers.map((l) => (
          <li key={l.name} className="flex gap-1.5 items-center">
            <input type="checkbox" checked={l.visible} onChange={() => toggleVisible(l.name)} aria-label={`visible ${l.name}`} />
            <Button
              size="sm"
              variant={l.name === selectedLayer ? "default" : "ghost"}
              className="flex-1 justify-start"
              onClick={() => selectLayer(l.name)}
            >
              {l.name}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => moveLayer(l.name, -1)} aria-label={`lower ${l.name}`}>↓</Button>
            <Button size="sm" variant="ghost" onClick={() => moveLayer(l.name, 1)} aria-label={`raise ${l.name}`}>↑</Button>
          </li>
        ))}
      </ul>
      <form
        className="flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            addLayer(name.trim());
            setName("");
          }
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="new layer" aria-label="new layer name" className="h-6" />
        <Button size="sm" type="submit">add</Button>
      </form>
    </section>
  );
}
