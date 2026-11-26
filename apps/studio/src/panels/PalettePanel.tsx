import { useState } from "react";
import { paletteCss } from "../canvas/render.js";
import { useProject } from "../state/project.js";

function toHex([r, g, b]: [number, number, number, number?]): string {
  return `#${[r, g, b].map((v) => v!.toString(16).padStart(2, "0")).join("")}`;
}

export function PalettePanel() {
  const { palette, selectedColor, selectColor, addColor } = useProject();
  const [pick, setPick] = useState("#ffffff");
  const css = paletteCss(palette);
  return (
    <section aria-label="palette">
      <h2>palette</h2>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {palette.map((c, i) => (
          <button
            key={i}
            title={`${i}: ${toHex(c)}${(c[3] ?? 255) < 128 ? " (clear)" : ""}`}
            onClick={() => selectColor(i)}
            style={{
              width: 24, height: 24, padding: 0,
              background: i === 0 ? "repeating-conic-gradient(#666 0 25%, #fff 0 50%) 0 0 / 12px 12px" : css[i],
              border: i === selectedColor ? "2px solid #fff" : "1px solid #555",
            }}
          />
        ))}
      </div>
      <p style={{ opacity: 0.6 }}>index 0 = clear · selected {selectedColor}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = parseInt(pick.slice(1, 3), 16);
          const g = parseInt(pick.slice(3, 5), 16);
          const b = parseInt(pick.slice(5, 7), 16);
          addColor([r, g, b, 255]);
        }}
      >
        <input type="color" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="new color" />
        <button type="submit">add color</button>
      </form>
    </section>
  );
}
