// Character scene: stage (player) in the middle, animations timeline at the
// bottom, properties on the right. Pick a candidate first if none is picked.
import { useEffect, useMemo, useState } from "react";
import {
  Check, ChevronLeft, ChevronRight, Copy, Download, LoaderCircle, Pause, Pencil, Play, Plus, RefreshCw, Repeat, TriangleAlert,
} from "lucide-react";
import { describeSpec, isRigged, type EffectId } from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { PixelImg } from "@/components/Chip";
import { EffectPreview, EffectsPicker } from "@/components/Effects";
import { KindIcon } from "@/components/KindIcon";
import { SheetThumb, SpritePlayer, type FrameRect } from "@/components/SpritePlayer";
import { AnimationEditor, type EditorMode } from "@/components/AnimationEditor";
import { cn } from "@/lib/utils";
import { effectsApi, exportApi, fileUrl } from "../api/client.js";
import { generatingCount, useCharacter, type SheetInfo } from "../state/character.js";
import { href, navigate, useWorkspace } from "../router.js";

type AnimKind = "rest" | "clip" | "flipbook";
interface AnimEntry { name: string; kind: AnimKind; sheet: string; frames: FrameRect[]; fps: number; loop: boolean; end?: "hold" | "return"; sheetW: number; sheetH: number }

function sheetSize(info: SheetInfo): { w: number; h: number } {
  return { w: Math.max(...info.frames.map((f) => f.x + f.w)), h: Math.max(...info.frames.map((f) => f.y + f.h)) };
}

const CHECKER = "bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)]";

/** Tailwind aspect class for a cut scene frame (sprites are square tiles). */
function aspectClass(a: string | undefined): string {
  return a === "16:9" ? "aspect-video" : a === "9:16" ? "aspect-[9/16]" : "aspect-square";
}
type Tab = "animation" | "effects" | "export" | "info";

export function ScenePage({ slug, q }: { slug: string; q: URLSearchParams }) {
  const { dirOf } = useWorkspace();
  const dir = dirOf(slug);
  const ch = useCharacter(dir);
  const { data, version, sheets, busy } = ch;
  const meta = data?.meta ?? null;
  const doc = data?.doc ?? null;
  const built = !!doc && meta?.picked !== null;
  const [choosing, setChoosing] = useState(false);
  const [tab, setTab] = useState<Tab>("animation");
  const [editorMode, setEditorMode] = useState<EditorMode | null>(null);
  const [fxDraft, setFxDraft] = useState<{ effects: EffectId[]; color: string } | null>(null);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [loopPreview, setLoopPreview] = useState(true);
  const [copied, setCopied] = useState(false);

  // ?gen=N from the create screen: start generating once, then drop it.
  useEffect(() => {
    const gen = Number(q.get("gen") ?? 0);
    if (gen > 0) {
      history.replaceState(null, "", href({ page: "character", slug }));
      // Effects can run twice (StrictMode, fast remounts): never bill twice.
      // generate() bumps the shared in-flight count synchronously.
      if (generatingCount(dir) === 0) ch.generate(gen);
    }
    setChoosing(false);
    setEditorMode(null);
    setFxDraft(null);
  }, [slug]); // eslint-disable-line react-hooks/exhaustive-deps

  const anims = useMemo<AnimEntry[]>(() => {
    if (!doc) return [];
    const out: AnimEntry[] = [{ name: "rest", kind: "rest", sheet: "out/sprite.png", frames: [{ x: 0, y: 0, w: doc.width, h: doc.height }], fps: 1, loop: true, sheetW: doc.width, sheetH: doc.height }];
    const add = (name: string, kind: AnimKind, end?: "hold" | "return"): void => {
      const s = sheets[name];
      if (!s) return;
      const { w, h } = sheetSize(s);
      out.push({ name, kind, sheet: `out/${name}-sheet.png`, frames: s.frames, fps: s.fps, loop: s.loop, end, sheetW: w, sheetH: h });
    };
    for (const n of Object.keys(doc.anims ?? {})) add(n, "clip");
    for (const [n, fb] of Object.entries(doc.flipbooks ?? {})) add(n, "flipbook", fb.end);
    return out;
  }, [doc, sheets]);

  const requested = q.get("anim");
  const current = anims.find((a) => a.name === requested) ?? anims.find((a) => a.name === "idle") ?? anims[1] ?? anims[0];
  const select = (name: string | null): void => {
    navigate(href({ page: "character", slug, q: name ? { anim: name } : {} }), true);
    setFrame(0);
    setPlaying(true);
    const a = anims.find((x) => x.name === name);
    setEditorMode(a?.kind === "flipbook" ? { type: "edit", name: a.name } : null);
    setTab("animation");
  };

  // The Animation tab follows the selected animation (clicks AND deep links),
  // unless the user is drafting a new one.
  useEffect(() => {
    setEditorMode((m) => (m?.type === "add" ? m : current?.kind === "flipbook" ? { type: "edit", name: current.name } : null));
  }, [current?.name, current?.kind]);

  // Playback: one-shots stop on the last frame unless "loop preview" is on.
  useEffect(() => {
    if (!current || !playing || current.frames.length < 2) return;
    const id = window.setTimeout(() => {
      setFrame((f) => {
        const next = f + 1;
        if (next < current.frames.length) return next;
        if (current.loop || loopPreview) return 0;
        setPlaying(false);
        return f;
      });
    }, (1000 / current.fps) * (frame === current.frames.length - 1 && !current.loop ? 4 : 1));
    return () => window.clearTimeout(id);
  }, [current, playing, frame, loopPreview]);
  useEffect(() => { if (current && frame >= current.frames.length) setFrame(0); }, [current, frame]);

  const savedFx = { effects: (meta?.spec.effects ?? []) as EffectId[], color: meta?.spec.effectColor ?? "#ffd479" };
  const fx = fxDraft ?? savedFx;
  const rigged = meta ? isRigged(meta.spec.kind) : true;
  const isCutscene = meta?.spec.kind === "scene";

  return (
    <div className="flex-1 min-h-0 flex">
      {/* Center: stage + timeline */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <header className="h-12 shrink-0 border-b border-border flex items-center gap-2 px-4">
          <KindIcon kind={meta?.spec.kind} className="size-4 text-ring" />
          <h1 className="font-semibold truncate">{meta?.name ?? slug}</h1>
          <span className="text-xs text-muted-foreground truncate hidden lg:inline">{meta ? describeSpec(meta.spec) : ""}</span>
          <span className="flex-1" />
          {busy && <span role="status" className="flex items-center gap-1.5 text-xs text-ring"><LoaderCircle className="size-3.5 animate-spin" />{busy}</span>}
          {built && (
            <Button variant="default" size="sm" onClick={() => navigate(href({ page: "edit", slug, q: current && current.name !== "rest" ? { anim: current.name } : {} }))}>
              <Pencil /> Pixel editor
            </Button>
          )}
        </header>
        {ch.errors.length > 0 && <div role="alert" className="px-4 py-2 text-destructive text-sm whitespace-pre-wrap border-b border-border">{ch.errors.join("\n")}</div>}
        {built && meta?.warnings?.length ? (
          <p className="px-4 py-1.5 text-xs flex items-center gap-1.5 border-b border-border bg-accent/10"><TriangleAlert className="size-3.5 text-accent" />{meta.warnings.join(" ")}</p>
        ) : null}

        {!data ? (
          <p className="p-6 text-muted-foreground" role="status">loading…</p>
        ) : !built || choosing ? (
          <Candidates ch={ch} dir={dir} rigged={rigged} built={built} onDone={() => setChoosing(false)} />
        ) : (
          <>
            <section className={cn("flex-1 min-h-0 relative bg-[length:24px_24px]", CHECKER)} aria-label="stage">
              {current && (
                <EffectPreview effects={fx.effects} color={fx.color}>
                  <SpritePlayer src={fileUrl(dir, current.sheet, version)} rect={current.frames[frame] ?? current.frames[0]!} label={`${current.name} frame ${frame}`} />
                </EffectPreview>
              )}
              <span className="absolute left-3 top-2 text-xs text-muted-foreground">{doc!.width}×{doc!.height}px · {current?.name} · frame {frame + 1}/{current?.frames.length}</span>
            </section>
            {!isCutscene && <Timeline
              anims={anims} current={current} frame={frame} playing={playing} loopPreview={loopPreview} dir={dir} version={version}
              onSelect={select} onFrame={(f) => { setFrame(f); setPlaying(false); }} onPlay={() => setPlaying((p) => !p)}
              onStep={(d) => { setPlaying(false); setFrame((f) => (f + d + current!.frames.length) % current!.frames.length); }}
              onLoop={() => setLoopPreview((v) => !v)}
              onAdd={() => { setEditorMode({ type: "add" }); setTab("animation"); }}
              onEdit={() => navigate(href({ page: "edit", slug, q: current && current.name !== "rest" ? { anim: current.name } : {} }))}
            />}
          </>
        )}
      </div>

      {/* Right: properties */}
      {data && meta && (
        <aside className="w-[320px] shrink-0 border-l border-border flex flex-col min-h-0" aria-label="properties">
          <div className="flex border-b border-border" role="tablist">
            {(["animation", "effects", "export", "info"] as Tab[]).map((t) => (
              <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                className={cn("flex-1 h-10 text-xs capitalize cursor-pointer border-b-2", tab === t ? "border-ring text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>
                {t}
              </button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {tab === "animation" && (
              isCutscene ? (
                <div className="space-y-2 text-xs text-muted-foreground">
                  <h2 className="text-sm font-semibold text-foreground">Cut scene</h2>
                  <p>A still story moment ({doc ? `${doc.width}×${doc.height}` : meta.spec.aspect}). Phaser code shows it centered at the largest whole-number scale that fits the camera.</p>
                  <p>Candidates are checked for text (letters, captions, signs) and regenerated once if any is found.</p>
                </div>
              )
              : !built ? <p className="text-xs text-muted-foreground">Pick a candidate first — animations are edits of the picked image.</p>
              : editorMode ? (
                <>
                  <h2 className="text-sm font-semibold">{editorMode.type === "add" ? "New animation" : editorMode.name}</h2>
                  <AnimationEditor dir={dir} kind={meta.spec.kind} meta={meta} doc={doc!} mode={editorMode} busy={!!busy} act={ch.act} onSelect={select} />
                </>
              ) : current?.kind === "clip" ? (
                <div className="space-y-2 text-xs text-muted-foreground">
                  <h2 className="text-sm font-semibold text-foreground">{current.name}</h2>
                  <p>Rig clip — generated from the auto-rig ({doc!.rig?.bones.map((b) => b.id).join(", ")}), loops in-game. Edit the body parts in the pixel editor; the clip re-bakes on save.</p>
                  <Button size="sm" onClick={() => setEditorMode({ type: "add" })}><Plus /> Add an animation</Button>
                </div>
              ) : (
                <div className="space-y-2 text-xs text-muted-foreground">
                  <h2 className="text-sm font-semibold text-foreground">Base sprite</h2>
                  <p>Frame 0 of every animation. Add attack, taunt, hurt, defeat… — each is its own sprite sheet and they all line up.</p>
                  <Button size="sm" variant="default" onClick={() => setEditorMode({ type: "add" })}><Plus /> Add an animation</Button>
                </div>
              )
            )}

            {tab === "effects" && (
              <div className="space-y-3">
                <EffectsPicker effects={fx.effects} color={fx.color} onChange={(effects, color) => setFxDraft({ effects, color })} />
                <p className="text-[11px] text-muted-foreground">Runtime Phaser 4 filters/tweens — the stage previews them approximately{fx.effects.includes("hit-flash") ? "; click the stage to test hit flash" : ""}.</p>
                {fxDraft && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setFxDraft(null)}>Revert</Button>
                    <Button size="sm" variant="default" disabled={!!busy} onClick={() => void ch.act("updating effects…", () => effectsApi(dir, fxDraft.effects, fxDraft.color)).then((ok) => ok && setFxDraft(null))}>Apply</Button>
                  </div>
                )}
              </div>
            )}

            {tab === "export" && (
              <div className="space-y-3">
                <Button size="sm" onClick={() => void ch.act("exporting…", () => exportApi(dir))} disabled={!!busy || !built}><RefreshCw /> Re-export</Button>
                <ul className="list-none p-0 space-y-0.5" aria-label="downloads">
                  {data.outFiles.filter((f) => f !== "preview.png" && (!f.endsWith(".json") || f === "phaser.json")).map((f) => (
                    <li key={f}><a className="inline-flex items-center gap-1.5 text-ring hover:underline text-xs" href={fileUrl(dir, `out/${f}`, version)} download={`${slug}-${f}`}><Download className="size-3" /> {f}</a></li>
                  ))}
                </ul>
                {ch.code && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-semibold">Phaser 4 code</h3>
                      <Button size="sm" variant="ghost" onClick={() => { void navigator.clipboard?.writeText(ch.code!); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
                        {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    <pre className="rounded-md border border-border bg-card p-2 text-[10px] leading-snug overflow-x-auto max-h-[360px]"><code>{ch.code}</code></pre>
                  </div>
                )}
                <p className="text-[11px] text-muted-foreground break-all">On disk: {dir}/out</p>
              </div>
            )}

            {tab === "info" && (
              <div className="space-y-2 text-xs">
                <p className="text-muted-foreground">{describeSpec(meta.spec)}</p>
                {meta.spec.description && <p className="italic text-muted-foreground">“{meta.spec.description}”</p>}
                {doc && <p>{doc.width}×{doc.height}px · {doc.layers.length} layers · {doc.palette.length} colors</p>}
                {doc && <p className="text-muted-foreground">{doc.rig ? `rig: ${doc.rig.bones.map((b) => b.id).join(", ")}` : rigged ? "no rig (idle only)" : "single sprite + animations"}</p>}
                {built && <Button size="sm" onClick={() => setChoosing((v) => !v)}>{choosing ? "Back to scene" : `Other candidates (${meta.candidates.length})`}</Button>}
                <p className="text-[11px] text-muted-foreground break-all">{dir}</p>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

function Timeline({
  anims, current, frame, playing, loopPreview, dir, version, onSelect, onFrame, onPlay, onStep, onLoop, onAdd, onEdit,
}: {
  anims: AnimEntry[]; current: AnimEntry | undefined; frame: number; playing: boolean; loopPreview: boolean; dir: string; version: number;
  onSelect: (n: string) => void; onFrame: (f: number) => void; onPlay: () => void; onStep: (d: number) => void; onLoop: () => void; onAdd: () => void; onEdit: () => void;
}) {
  return (
    <section className="h-[176px] shrink-0 border-t border-border flex flex-col" aria-label="animations timeline">
      <div className="flex items-center gap-1 px-3 h-10 border-b border-border overflow-x-auto" role="tablist" aria-label="animations">
        {anims.map((a) => (
          <button key={a.name} role="tab" aria-selected={a.name === current?.name} onClick={() => onSelect(a.name)}
            className={cn("h-7 px-2.5 rounded-md text-xs cursor-pointer whitespace-nowrap border", a.name === current?.name ? "border-ring bg-ring/10" : "border-transparent text-muted-foreground hover:bg-secondary")}>
            {a.name}{a.kind === "clip" && <span className="ml-1 opacity-50">rig</span>}
          </button>
        ))}
        <Button size="sm" variant="ghost" onClick={onAdd}><Plus /> Add animation</Button>
      </div>
      {current && (
        <div className="flex-1 min-h-0 flex items-center gap-3 px-3">
          <div className="flex items-center gap-1 shrink-0">
            <Button size="icon" variant="ghost" aria-label="previous frame" onClick={() => onStep(-1)}><ChevronLeft /></Button>
            <Button size="icon" variant="outline" aria-label={playing ? "pause" : "play"} onClick={onPlay}>{playing ? <Pause /> : <Play />}</Button>
            <Button size="icon" variant="ghost" aria-label="next frame" onClick={() => onStep(1)}><ChevronRight /></Button>
            <Button size="icon" variant={loopPreview ? "secondary" : "ghost"} aria-label="loop preview" title="loop preview (one-shots normally stop)" onClick={onLoop}><Repeat /></Button>
          </div>
          <ol className="flex-1 min-w-0 flex gap-1.5 overflow-x-auto py-2 list-none p-0" aria-label={`${current.name} frames`}>
            {current.frames.map((r, i) => (
              <li key={i}>
                <button onClick={() => onFrame(i)} aria-label={`frame ${i + 1}`}
                  className={cn("flex flex-col items-center gap-0.5 rounded-md border p-1 cursor-pointer", CHECKER, "bg-[length:8px_8px]", i === frame ? "border-ring" : "border-border")}>
                  <span className="size-[64px] flex items-center justify-center"><SheetThumb src={fileUrl(dir, current.sheet, version)} rect={r} sheetW={current.sheetW} sheetH={current.sheetH} size={60} /></span>
                  <span className="text-[10px] text-muted-foreground">{i + 1}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="shrink-0 text-right space-y-1">
            <p className="text-[11px] text-muted-foreground">{current.kind === "rest" ? "base sprite" : `${current.fps} fps · ${current.loop ? "loops" : current.end === "return" ? "returns to rest" : current.kind === "clip" ? "loops" : "holds last frame"}`}</p>
            <Button size="sm" onClick={onEdit}><Pencil /> Edit frames</Button>
          </div>
        </div>
      )}
    </section>
  );
}

function Candidates({ ch, dir, rigged, built, onDone }: { ch: ReturnType<typeof useCharacter>; dir: string; rigged: boolean; built: boolean; onDone: () => void }) {
  const meta = ch.data?.meta;
  return (
    <section className="flex-1 overflow-y-auto p-6 space-y-4" aria-label="candidates">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{built ? "Pick a different candidate — rebuilds the sprite and REMOVES its animations (they were drawn from the current image)" : "Pick your favorite"}</h2>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => ch.generate(2)} disabled={ch.pending > 0}><RefreshCw /> 2 more</Button>
          <Button size="sm" onClick={() => ch.generate(4)} disabled={ch.pending > 0}><RefreshCw /> 4 more</Button>
        </div>
      </div>
      <ul className="grid gap-4 list-none p-0" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${meta?.spec.aspect === "16:9" ? 300 : meta?.spec.aspect === "9:16" ? 160 : 200}px, 1fr))` }}>
        {(meta?.candidates ?? []).filter((f) => /\/c\d+\.png$/.test(f)).map((f) => {
          const i = meta!.candidates.indexOf(f);
          return (
            <li key={f}>
              <button
                onClick={() => {
                  const n = Object.keys(ch.data?.doc?.flipbooks ?? {}).length;
                  if (built && n && !window.confirm(`Switch to candidate ${i + 1}? Its ${n} animation(s) were drawn from the current image and will be removed.`)) return;
                  void ch.pick(i).then(onDone);
                }}
                disabled={!!ch.busy} aria-label={`pick candidate ${i + 1}`}
                className={cn("relative w-full rounded-xl border bg-card p-2 cursor-pointer hover:border-ring", meta!.picked === i ? "border-ring" : "border-border")}>
                <PixelImg src={fileUrl(dir, f)} alt={`candidate ${i + 1}`} className={cn("w-full rounded-md bg-background", aspectClass(meta!.spec.aspect))} />
                <span className="text-xs text-muted-foreground">#{i + 1}{meta!.picked === i ? " · current" : ""}</span>
                {meta!.flags?.[f]?.includes("text") && (
                  <span className="absolute top-3 left-3 rounded bg-destructive/90 text-destructive-foreground text-[10px] px-1.5 py-0.5 flex items-center gap-1" title="The text check still found lettering after a retry — prefer another candidate">
                    <TriangleAlert className="size-3" /> has text
                  </span>
                )}
                {meta!.picked === i && <Check className="absolute top-3 right-3 size-5 text-ring" />}
              </button>
            </li>
          );
        })}
        {Array.from({ length: ch.pending }, (_, i) => (
          <li key={`p${i}`} aria-label="generating candidate" className={cn("rounded-xl border border-border bg-card flex flex-col items-center justify-center gap-2 text-muted-foreground", aspectClass(meta?.spec.aspect))}>
            <LoaderCircle className="size-6 animate-spin text-ring" /><span className="text-xs">generating…</span>
          </li>
        ))}
      </ul>
      {ch.pending === 0 && (meta?.candidates.length ?? 0) === 0 && <p className="text-muted-foreground">No candidates yet. <Button size="sm" onClick={() => ch.generate(4)}>Generate 4</Button></p>}
      <p className="text-xs text-muted-foreground">
        {meta?.spec.kind === "scene"
          ? "Picking crops to the frame and pixelizes the whole illustration (no background removal). Every candidate is checked for text."
          : rigged
            ? "Picking cleans the background, pixelizes, splits the legs, rigs and animates — automatically."
            : "Picking cleans the background, crops tight, pixelizes on the longest side and writes Phaser code."}
      </p>
    </section>
  );
}
