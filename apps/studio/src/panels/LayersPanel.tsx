import { useState } from "react";
import { useProject } from "../state/project.js";

export function LayersPanel() {
  const { layers, selectedLayer, selectLayer, toggleVisible, moveLayer, addLayer } = useProject();
  const [name, setName] = useState("");
  return (
    <section aria-label="layers">
      <h2>layers</h2>
      <ul style={{ listStyle: "none", padding: 0 }}>
        {layers.map((l) => (
          <li key={l.name} style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: l.name === selectedLayer ? "bold" : "normal" }}>
            <input type="checkbox" checked={l.visible} onChange={() => toggleVisible(l.name)} aria-label={`visible ${l.name}`} />
            <button onClick={() => selectLayer(l.name)} style={{ flex: 1, textAlign: "left" }}>{l.name}</button>
            <button onClick={() => moveLayer(l.name, -1)} aria-label={`lower ${l.name}`}>↓</button>
            <button onClick={() => moveLayer(l.name, 1)} aria-label={`raise ${l.name}`}>↑</button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            addLayer(name.trim());
            setName("");
          }
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="new layer" aria-label="new layer name" />
        <button type="submit">add</button>
      </form>
    </section>
  );
}
