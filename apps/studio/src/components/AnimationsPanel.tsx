// Named animations (attack, taunt, hurt, defeat, explode…) that live side by
// side. Each generated frame is an image EDIT of the picked image, rendered on
// the asset's shared grid, so every animation lines up with the others.
import { useState } from "react";
import { Check, Film, LoaderCircle, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { templateFrames, templatesFor, type CharacterKind } from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip, PixelImg } from "@/components/Chip";
import { cn } from "@/lib/utils";
import { animationApi, fileUrl, removeAnimationApi, type CharacterMeta, type PixartDoc } from "../api/client.js";

type End = "hold" | "return";
interface Draft { key: string; name: string; template: string | null; frames: string[]; fps: number; loop: boolean; end: End }

export function AnimationsPanel({
  dir, kind, meta, doc, version, busy, setBusy, onDone, onError, onPlay,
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
  onPlay: (name: string) => void;
}) {
  const templates = templatesFor(kind);
  const flipbooks = Object.entries(doc.flipbooks ?? {});
  const existing = new Set(flipbooks.map(([n]) => n));
  const rigClips = Object.keys(doc.anims ?? {});
  const [draft, setDraft] = useState<Draft | null>(null);

  const fromTemplate = (id: string): Draft => {
    const t = templates.find((x) => x.id === id)!;
    const saved = meta.animations?.[id];
    return {
      key: id, name: id, template: id,
      frames: saved?.instructions ?? templateFrames(t, kind),
      fps: saved?.fps ?? t.fps, loop: saved?.loop ?? t.loop, end: saved?.end ?? t.end,
    };
  };
  const fromExisting = (name: string): Draft => {
    const a = meta.animations?.[name];
    const fb = doc.flipbooks?.[name];
    return {
      key: name, name, template: a?.template ?? null, frames: a?.instructions ?? ["", ""],
      fps: a?.fps ?? fb?.fps ?? 8, loop: a?.loop ?? fb?.loop ?? false, end: a?.end ?? fb?.end ?? "return",
    };
  };

  const run = async (d: Draft): Promise<void> => {
    const frames = d.frames.map((f) => f.trim()).filter(Boolean);
    if (!frames.length) return onError("describe at least one frame. Fix: pick a template or type what happens.");
    if (!d.name.trim()) return onError("name the animation. Fix: e.g. wave, dance, roar.");
    setBusy(`generating ${d.name}: ${frames.length} frames (edits of the picked image)…`);
    try {
      const t = d.template ? templates.find((x) => x.id === d.template) : undefined;
      const untouched = t && templateFrames(t, kind).join("\n") === frames.join("\n");
      await animationApi(dir, {
        ...(untouched ? { template: t!.id } : { frames }),
        name: d.name, fps: d.fps, loop: d.loop, end: d.end,
      });
      setDraft(null);
      await onDone();
      onPlay(d.name.toLowerCase().replace(/[^a-z0-9_-]/g, ""));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (name: string): Promise<void> => {
    if (!window.confirm(`Delete the "${name}" animation? Its frames (and pixel edits to them) are removed; other animations stay.`)) return;
    setBusy(`removing ${name}…`);
    try {
      await removeAnimationApi(dir, name);
      await onDone();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="md:col-span-2 space-y-3 rounded-xl border border-border p-4" aria-label="animations editor">
      <div className="flex items-center gap-2">
        <Film className="size-4 text-ring" />
        <h2 className="text-sm font-semibold flex-1">Animations</h2>
        <span className="text-xs text-muted-foreground">each one is its own sprite sheet; frame 0 is your sprite, so they all line up</span>
      </div>

      {rigClips.length > 0 && (
        <p className="text-xs text-muted-foreground">Rig clips (auto): {rigClips.join(", ")} — loop in-game; the animations below play on demand.</p>
      )}

      {flipbooks.length > 0 && (
        <ul className="space-y-2 list-none p-0" aria-label="animation list">
          {flipbooks.map(([name, fb]) => (
            <li key={name} className="rounded-lg border border-border bg-card p-2 flex gap-3 items-center">
              <button onClick={() => onPlay(name)} className="shrink-0 size-16 rounded-md border border-border bg-background cursor-pointer" aria-label={`preview ${name}`}>
                <PixelImg src={fileUrl(dir, `out/${name}.gif`, version)} alt={name} className="w-full h-full" />
              </button>
              <div className="flex-1 min-w-0 space-y-1">
                <p className="text-sm font-medium">{name} <span className="text-xs text-muted-foreground font-normal">· {fb.frames.length} frames · {fb.fps} fps · {fb.loop ? "loops" : fb.end === "return" ? "returns to rest" : "holds last frame"}</span></p>
                <div className="flex gap-1 overflow-x-auto">
                  {fb.frames.map((f, i) => (
                    <PixelImg key={f + i} src={fileUrl(dir, `layers/${f}.png`, version)} alt={`${name} frame ${i}`} className="size-10 shrink-0 rounded border border-border bg-background" />
                  ))}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Button size="sm" variant="ghost" onClick={() => setDraft(fromExisting(name))} disabled={busy}><RefreshCw /> Edit / regenerate</Button>
                <Button size="sm" variant="ghost" onClick={() => void remove(name)} disabled={busy} aria-label={`delete ${name}`}><Trash2 /> Delete</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">Add an animation</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="animation templates">
          {templates.map((t) => (
            <Chip key={t.id} active={draft?.key === t.id} onClick={() => setDraft(fromTemplate(t.id))} title={t.blurb}>
              {existing.has(t.id) && <Check className="inline size-3.5 mr-1 text-ring" />}{t.label}
            </Chip>
          ))}
          <Chip active={draft?.key === "__custom"} onClick={() => setDraft({ key: "__custom", name: "", template: null, frames: ["", ""], fps: 8, loop: false, end: "return" })}>
            <Plus className="inline size-3.5 mr-1" />Custom
          </Chip>
        </div>
      </div>

      {draft && (
        <div className="rounded-lg border border-ring/40 bg-ring/5 p-3 space-y-2" aria-label="animation draft">
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs text-muted-foreground flex items-center gap-1.5">Name
              <Input
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="e.g. wave"
                aria-label="animation name"
                className="h-7 w-[140px]"
                disabled={draft.template !== null && draft.key !== "__custom" && existing.has(draft.key)}
              />
            </label>
            {existing.has(draft.name) && <span className="text-xs text-accent">regenerating replaces “{draft.name}” only</span>}
            <span className="flex-1" />
            <Button size="icon" variant="ghost" aria-label="close draft" onClick={() => setDraft(null)}><X /></Button>
          </div>
          <ol className="space-y-1.5 list-none p-0" aria-label="frame descriptions">
            <li className="text-xs text-muted-foreground">0 · your sprite as-is (shared by every animation)</li>
            {draft.frames.map((f, i) => (
              <li key={i} className="flex gap-1.5 items-start">
                <span className="text-xs text-muted-foreground w-4 pt-1.5">{i + 1}</span>
                <textarea
                  value={f}
                  onChange={(e) => setDraft({ ...draft, frames: draft.frames.map((x, j) => (j === i ? e.target.value : x)) })}
                  rows={1}
                  placeholder="what happens in this frame, e.g. raises its claws"
                  aria-label={`frame ${i + 1} description`}
                  className="flex-1 rounded-md border border-input bg-transparent px-2 py-1 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                />
                <Button size="icon" variant="ghost" aria-label={`remove frame ${i + 1}`} onClick={() => setDraft({ ...draft, frames: draft.frames.filter((_, j) => j !== i) })} disabled={draft.frames.length <= 1}><X /></Button>
              </li>
            ))}
          </ol>
          <div className="flex items-center gap-3 flex-wrap">
            <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, frames: [...draft.frames, ""] })} disabled={draft.frames.length >= 7}><Plus /> frame</Button>
            <label className="text-xs text-muted-foreground flex items-center gap-1.5">fps
              <input type="number" min={1} max={30} value={draft.fps} onChange={(e) => setDraft({ ...draft, fps: Math.max(1, Math.min(30, Number(e.target.value) || 8)) })} className="w-14 h-7 rounded-md border border-input bg-transparent px-1.5" aria-label="fps" />
            </label>
            <div className="flex gap-1" role="radiogroup" aria-label="when it ends">
              {([["return", "Return to rest"], ["hold", "Hold last frame"]] as const).map(([v, label]) => (
                <Chip key={v} active={!draft.loop && draft.end === v} onClick={() => setDraft({ ...draft, loop: false, end: v })} className="h-7 text-xs">{label}</Chip>
              ))}
              <Chip active={draft.loop} onClick={() => setDraft({ ...draft, loop: !draft.loop })} className="h-7 text-xs">Loop</Chip>
            </div>
            <span className="flex-1" />
            <Button variant="default" onClick={() => void run(draft)} disabled={busy} className={cn(busy && "opacity-70")}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Film />} {existing.has(draft.name) ? "Regenerate" : "Generate"} {draft.frames.filter((f) => f.trim()).length} frames
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
