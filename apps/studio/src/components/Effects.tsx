// Effects UI: a picker (chips + color) and a CSS preview that approximates
// the Phaser 4 filters/tweens that phaser.js applies at runtime. Each effect
// gets its own wrapper so transforms (float vs pulse) and filters (glow vs
// rainbow) never overwrite each other.
import { useState, type CSSProperties, type ReactNode } from "react";
import { EFFECTS, normalizeEffects, type EffectId } from "@pixart/ai";
import { Chip } from "@/components/Chip";

const WRAP: Record<EffectId, (color: string) => { className: string; style?: CSSProperties }> = {
  "glow": (c) => ({ className: "", style: { filter: `drop-shadow(0 0 3px ${c}) drop-shadow(0 0 6px ${c})` } }),
  "glow-pulse": (c) => ({ className: "fx-glow-pulse", style: { ["--fx-color" as string]: c } }),
  "rainbow": () => ({ className: "fx-rainbow" }),
  "hit-flash": () => ({ className: "" }),
  "float": () => ({ className: "fx-float" }),
  "spin": () => ({ className: "fx-spin" }),
  "coin-flip": () => ({ className: "fx-coin" }),
  "pulse": () => ({ className: "fx-pulse" }),
};

/** Wraps children in one element per effect. Click flashes when hit-flash is on. */
export function EffectPreview({ effects, color, children }: { effects: EffectId[]; color: string; children: ReactNode }) {
  const [flash, setFlash] = useState(false);
  const canFlash = effects.includes("hit-flash");
  let node: ReactNode = (
    <div
      className="w-full h-full flex items-center justify-center"
      style={flash ? { filter: "brightness(3)" } : undefined}
    >
      {children}
    </div>
  );
  for (const id of effects) {
    const { className, style } = WRAP[id](color);
    node = <div className={`w-full h-full flex items-center justify-center ${className}`} style={style}>{node}</div>;
  }
  return (
    <div
      className="w-full h-full"
      onClick={canFlash ? () => { setFlash(true); setTimeout(() => setFlash(false), 90); } : undefined}
      title={canFlash ? "click to test hit-flash" : undefined}
      style={canFlash ? { cursor: "pointer" } : undefined}
    >
      {node}
    </div>
  );
}

/** Multi-select effect chips + color. Conflicting pairs resolve the way
 * the library does (normalizeEffects), so what you see is what exports. */
export function EffectsPicker({
  effects, color, onChange,
}: { effects: EffectId[]; color: string; onChange: (effects: EffectId[], color: string) => void }) {
  const toggle = (id: EffectId): void => {
    if (effects.includes(id)) return onChange(effects.filter((e) => e !== id), color);
    // Picking one side of a conflict replaces the other.
    const without = effects.filter((e) => !(
      (id === "spin" && e === "coin-flip") || (id === "coin-flip" && e === "spin") ||
      (id === "glow" && e === "glow-pulse") || (id === "glow-pulse" && e === "glow")
    ));
    onChange(normalizeEffects([...without, id]), color);
  };
  const colored = effects.some((e) => EFFECTS.find((d) => d.id === e)?.colored);
  return (
    <div className="space-y-2">
      {(["filter", "tween"] as const).map((type) => (
        <div key={type} className="flex flex-wrap gap-2 items-center" role="group" aria-label={type === "filter" ? "filters" : "motion"}>
          <span className="text-xs text-muted-foreground w-[52px]">{type === "filter" ? "Filters" : "Motion"}</span>
          {EFFECTS.filter((e) => e.type === type).map((e) => (
            <Chip key={e.id} active={effects.includes(e.id)} onClick={() => toggle(e.id)} title={e.blurb}>{e.label}</Chip>
          ))}
        </div>
      ))}
      {colored && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Glow color
          <input type="color" value={color} onChange={(e) => onChange(effects, e.target.value)} aria-label="effect color" className="h-7 w-10 bg-transparent border border-border rounded cursor-pointer" />
          <code>{color}</code>
        </label>
      )}
    </div>
  );
}
