// Frame sequences for simple assets (explode, break apart, defeat, collect,
// custom). Each generated frame is an image EDIT of the picked render, so the
// object stays the same; the result is a flipbook sheet + one-shot Phaser anim.
import { useState } from "react";
import { Film, LoaderCircle, Plus, X } from "lucide-react";
import { templatesFor, type CharacterKind } from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { Chip, PixelImg } from "@/components/Chip";
import { fileUrl, sequenceApi, type CharacterMeta, type PixartDoc } from "../api/client.js";

export function SequencePanel({
  dir, kind, meta, doc, version, busy, setBusy, onDone, onError,
}: {
  dir: string;
  kind: CharacterKind;
  meta: CharacterMeta;
  doc: PixartDoc;
  version: number;
  busy: boolean;
  setBusy: (msg: string | null) => void;
  onDone: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const templates = templatesFor(kind);
  const existing = meta.sequence;
  const [templateId, setTemplateId] = useState<string>(existing?.template ?? (existing ? "custom" : templates[0]?.id ?? "custom"));
  const [frames, setFrames] = useState<string[]>(existing?.instructions ?? templates[0]?.frames ?? ["", "", ""]);
  const [fps, setFps] = useState(existing?.fps ?? templates[0]?.fps ?? 8);

  const choose = (id: string): void => {
    setTemplateId(id);
    const t = templates.find((x) => x.id === id);
    setFrames(t ? [...t.frames] : ["", "", ""]);
    if (t) setFps(t.fps);
  };

  const run = async (): Promise<void> => {
    const list = frames.map((f) => f.trim()).filter(Boolean);
    if (!list.length) return onError("describe at least one frame. Fix: pick a template or type what happens.");
    setBusy(`generating ${list.length} frames (each is an edit of the picked image)…`);
    try {
      const t = templates.find((x) => x.id === templateId);
      const unchanged = t && t.frames.length === list.length && t.frames.every((f, i) => f === list[i]);
      await sequenceApi(dir, unchanged ? { template: t!.id, fps } : { frames: list, fps });
      await onDone();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const fb = Object.entries(doc.flipbooks ?? {})[0];
  return (
    <section className="md:col-span-2 space-y-3 rounded-xl border border-border p-4" aria-label="frame sequence">
      <div className="flex items-center gap-2">
        <Film className="size-4 text-ring" />
        <h2 className="text-sm font-semibold flex-1">Frame sequence</h2>
        <span className="text-xs text-muted-foreground">sprite sheet for hits, explosions, defeats — frame 0 is your sprite</span>
      </div>

      {fb && (
        <div className="space-y-1.5">
          <div className="flex gap-2 overflow-x-auto pb-1" aria-label={`${fb[0]} frames`}>
            {fb[1].frames.map((f, i) => (
              <figure key={f} className="shrink-0 w-[120px] space-y-1">
                <div className="rounded-md border border-border bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)] bg-[length:12px_12px] aspect-square flex items-center justify-center">
                  <PixelImg src={fileUrl(dir, `layers/${f}.png`, version)} alt={`frame ${i}`} className="w-[88%] h-[88%]" />
                </div>
                <figcaption className="text-[11px] leading-tight text-muted-foreground line-clamp-2">
                  {i}: {i === 0 ? "original" : existing?.instructions[i - 1] ?? ""}
                </figcaption>
              </figure>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            <code>{fb[0]}</code> · {fb[1].frames.length} frames · {doc.width}×{doc.height} · {fb[1].fps} fps · plays once in Phaser via <code>sprite.play{fb[0][0]!.toUpperCase() + fb[0].slice(1)}()</code>
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center" role="radiogroup" aria-label="sequence template">
        {templates.map((t) => <Chip key={t.id} active={templateId === t.id} onClick={() => choose(t.id)} title={t.blurb}>{t.label}</Chip>)}
        <Chip active={templateId === "custom"} onClick={() => choose("custom")}>Custom</Chip>
      </div>
      <ol className="space-y-1.5 list-none p-0" aria-label="frame descriptions">
        <li className="text-xs text-muted-foreground">0 · your sprite as-is</li>
        {frames.map((f, i) => (
          <li key={i} className="flex gap-1.5 items-start">
            <span className="text-xs text-muted-foreground w-4 pt-1.5">{i + 1}</span>
            <textarea
              value={f}
              onChange={(e) => setFrames((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))}
              rows={1}
              placeholder="what happens in this frame, e.g. bursting into a fireball"
              aria-label={`frame ${i + 1} description`}
              className="flex-1 rounded-md border border-input bg-transparent px-2 py-1 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
            />
            <Button size="icon" variant="ghost" aria-label={`remove frame ${i + 1}`} onClick={() => setFrames((xs) => xs.filter((_, j) => j !== i))} disabled={frames.length <= 1}><X /></Button>
          </li>
        ))}
      </ol>
      <div className="flex items-center gap-2 flex-wrap">
        <Button size="sm" variant="ghost" onClick={() => setFrames((xs) => [...xs, ""])} disabled={frames.length >= 7}><Plus /> frame</Button>
        <label className="text-xs text-muted-foreground flex items-center gap-1.5">fps
          <input type="number" min={1} max={30} value={fps} onChange={(e) => setFps(Math.max(1, Math.min(30, Number(e.target.value) || 8)))} className="w-14 h-7 rounded-md border border-input bg-transparent px-1.5" aria-label="fps" />
        </label>
        <span className="flex-1" />
        <Button variant="default" onClick={() => void run()} disabled={busy}>
          {busy ? <LoaderCircle className="animate-spin" /> : <Film />} {fb ? "Regenerate" : "Generate"} {frames.filter((f) => f.trim()).length} frames
        </Button>
      </div>
      {fb && <p className="text-xs text-muted-foreground">Regenerating replaces the current sequence (and pixel edits to its frames).</p>}
    </section>
  );
}
