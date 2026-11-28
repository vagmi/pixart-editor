// Right-panel editor for ONE animation: edit/regenerate/delete an existing
// flipbook, or draft a new one from a template or as custom. Generated frames
// are image EDITS of the picked image on the asset's shared grid.
import { useEffect, useState } from "react";
import { Check, Film, LoaderCircle, Plus, Trash2, X } from "lucide-react";
import { templateFrames, templatesFor, type CharacterKind } from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip } from "@/components/Chip";
import { animationApi, removeAnimationApi, type CharacterMeta, type PixartDoc } from "../api/client.js";

type End = "hold" | "return";
interface Draft { name: string; template: string | null; frames: string[]; fps: number; loop: boolean; end: End }

export type EditorMode = { type: "edit"; name: string } | { type: "add" };

export function AnimationEditor({
  dir, kind, meta, doc, mode, busy, act, onSelect,
}: {
  dir: string;
  kind: CharacterKind;
  meta: CharacterMeta;
  doc: PixartDoc;
  mode: EditorMode;
  busy: boolean;
  act: (label: string, fn: () => Promise<unknown>) => Promise<boolean>;
  /** Called with the animation to show after generate/delete. */
  onSelect: (name: string | null) => void;
}) {
  const templates = templatesFor(kind);
  const existing = new Set(Object.keys(doc.flipbooks ?? {}));

  const fromExisting = (name: string): Draft => {
    const a = meta.animations?.[name];
    const fb = doc.flipbooks?.[name];
    return { name, template: a?.template ?? null, frames: a?.instructions ?? ["", ""], fps: a?.fps ?? fb?.fps ?? 8, loop: a?.loop ?? fb?.loop ?? false, end: a?.end ?? fb?.end ?? "return" };
  };
  const fromTemplate = (id: string): Draft => {
    const t = templates.find((x) => x.id === id)!;
    return existing.has(id) ? fromExisting(id) : { name: id, template: id, frames: templateFrames(t, kind), fps: t.fps, loop: t.loop, end: t.end };
  };
  const blank = (): Draft => ({ name: "", template: null, frames: ["", ""], fps: 8, loop: false, end: "return" });

  const [draft, setDraft] = useState<Draft | null>(mode.type === "edit" ? fromExisting(mode.name) : null);
  useEffect(() => { setDraft(mode.type === "edit" ? fromExisting(mode.name) : null); }, [mode.type, mode.type === "edit" ? mode.name : ""]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (d: Draft): Promise<void> => {
    const frames = d.frames.map((f) => f.trim()).filter(Boolean);
    const name = d.name.toLowerCase().replace(/[^a-z0-9_-]/g, "");
    if (!frames.length || !name) return;
    const t = d.template ? templates.find((x) => x.id === d.template) : undefined;
    const untouched = t && templateFrames(t, kind).join("\n") === frames.join("\n");
    const ok = await act(`generating ${name}: ${frames.length} frames (edits of the picked image)…`, () =>
      animationApi(dir, { ...(untouched ? { template: t!.id } : { frames }), name, fps: d.fps, loop: d.loop, end: d.end }));
    if (ok) onSelect(name);
  };

  const remove = async (name: string): Promise<void> => {
    if (!window.confirm(`Delete the "${name}" animation? Its frames (and pixel edits to them) are removed; other animations stay.`)) return;
    if (await act(`removing ${name}…`, () => removeAnimationApi(dir, name))) onSelect(null);
  };

  const isEdit = mode.type === "edit";
  const valid = !!draft && !!draft.name.trim() && draft.frames.some((f) => f.trim());

  return (
    <div className="space-y-3" aria-label="animation editor">
      {!isEdit && (
        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">Start from a template</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="animation templates">
            {templates.map((t) => (
              <Chip key={t.id} className="h-7 text-xs" active={draft?.template === t.id} onClick={() => setDraft(fromTemplate(t.id))} title={t.blurb}>
                {existing.has(t.id) && <Check className="inline size-3 mr-0.5 text-ring" />}{t.label}
              </Chip>
            ))}
            <Chip className="h-7 text-xs" active={!!draft && draft.template === null} onClick={() => setDraft(blank())}><Plus className="inline size-3 mr-0.5" />Custom</Chip>
          </div>
        </div>
      )}

      {draft && (
        <div className="space-y-2">
          <label className="text-xs text-muted-foreground flex items-center gap-1.5">Name
            <Input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. wave" aria-label="animation name" className="h-7 flex-1" disabled={isEdit} />
          </label>
          {!isEdit && existing.has(draft.name) && <p className="text-xs text-accent">“{draft.name}” exists — generating replaces only it.</p>}
          <ol className="space-y-1.5 list-none p-0" aria-label="frame descriptions">
            <li className="text-xs text-muted-foreground">0 · base sprite (shared by every animation)</li>
            {draft.frames.map((f, i) => (
              <li key={i} className="flex gap-1 items-start">
                <span className="text-xs text-muted-foreground w-3 pt-1.5">{i + 1}</span>
                <textarea
                  value={f}
                  onChange={(e) => setDraft({ ...draft, frames: draft.frames.map((x, j) => (j === i ? e.target.value : x)) })}
                  rows={2}
                  placeholder="what happens in this frame"
                  aria-label={`frame ${i + 1} description`}
                  className="flex-1 rounded-md border border-input bg-transparent px-2 py-1 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
                />
                <Button size="icon" variant="ghost" aria-label={`remove frame ${i + 1}`} onClick={() => setDraft({ ...draft, frames: draft.frames.filter((_, j) => j !== i) })} disabled={draft.frames.length <= 1}><X /></Button>
              </li>
            ))}
          </ol>
          <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, frames: [...draft.frames, ""] })} disabled={draft.frames.length >= 7}><Plus /> frame</Button>
          <div className="flex items-center gap-2 flex-wrap">
            <label className="text-xs text-muted-foreground flex items-center gap-1.5">fps
              <input type="number" min={1} max={30} value={draft.fps} onChange={(e) => setDraft({ ...draft, fps: Math.max(1, Math.min(30, Number(e.target.value) || 8)) })} className="w-12 h-7 rounded-md border border-input bg-transparent px-1.5 text-xs" aria-label="fps" />
            </label>
            <div className="flex gap-1 flex-wrap" role="radiogroup" aria-label="when it ends">
              <Chip className="h-7 text-xs" active={!draft.loop && draft.end === "return"} onClick={() => setDraft({ ...draft, loop: false, end: "return" })} title="back to rest / idle">Return</Chip>
              <Chip className="h-7 text-xs" active={!draft.loop && draft.end === "hold"} onClick={() => setDraft({ ...draft, loop: false, end: "hold" })} title="stay on the last frame">Hold</Chip>
              <Chip className="h-7 text-xs" active={draft.loop} onClick={() => setDraft({ ...draft, loop: !draft.loop })}>Loop</Chip>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="default" className="flex-1" onClick={() => void run(draft)} disabled={busy || !valid}>
              {busy ? <LoaderCircle className="animate-spin" /> : <Film />} {isEdit || existing.has(draft.name) ? "Regenerate" : "Generate"} {draft.frames.filter((f) => f.trim()).length} frames
            </Button>
            {isEdit && <Button variant="ghost" onClick={() => void remove(draft.name)} disabled={busy} aria-label={`delete ${draft.name}`}><Trash2 /></Button>}
          </div>
          <p className="text-[11px] text-muted-foreground">Each frame is an edit of the picked image, drawn on this asset’s shared grid so every animation lines up. Regenerating replaces pixel edits to this animation only.</p>
        </div>
      )}
      {!draft && !isEdit && <p className="text-xs text-muted-foreground">Pick a template above, or Custom to describe your own.</p>}
    </div>
  );
}
