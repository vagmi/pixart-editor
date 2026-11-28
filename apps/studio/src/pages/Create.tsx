import { useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, LoaderCircle, Sparkles, WandSparkles } from "lucide-react";
import {
  DETAIL_HINTS, KINDS, PROPORTIONS, SCENE_ASPECTS, STYLES, VIEWS, sceneDims,
  buildPrompt, describeSpec, guessSpec, isRigged, kindInfo, presetFor, subjectsFor, validateSpec,
  type CharacterKind, type CharacterSpec, type EffectId,
} from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip, Section } from "@/components/Chip";
import { EffectPreview, EffectsPicker } from "@/components/Effects";
import { KIND_ICONS } from "@/components/KindIcon";
import { cn } from "@/lib/utils";
import { createCharacterApi, enhanceSpecApi } from "../api/client.js";
import { href, navigate, notifyProjectChanged, useWorkspace } from "../router.js";


const GROUPS = [
  { id: "character", title: "Characters", hint: "Auto-rigged with baked walk animations." },
  { id: "asset", title: "Game assets", hint: "One tight sprite; motion and sparkle come from Phaser filters." },
  { id: "scene", title: "Cut scenes", hint: "Story illustrations, no text." },
] as const;

function initialSpec(q: URLSearchParams): CharacterSpec {
  const text = q.get("q");
  return validateSpec(text ? guessSpec(text) : { kind: "humanoid", subject: "knight" });
}

/** Character creator: every choice is a click; text is optional. */
export function CreatePage({ q }: { q: URLSearchParams }) {
  const { ws } = useWorkspace();
  const [spec, setSpec] = useState<CharacterSpec>(() => initialSpec(q));
  const [count, setCount] = useState(4);
  const [model, setModel] = useState("nano-banana");
  const [enhancing, setEnhancing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const presets = subjectsFor(spec.kind);
  const isPreset = presets.some((p) => p.id === spec.subject);
  const [customSubject, setCustomSubject] = useState(isPreset ? "" : spec.subject);
  const prompt = useMemo(() => buildPrompt(spec), [spec]);

  /** Any change to what we're making invalidates an enhanced description. */
  const patch = (p: Partial<CharacterSpec>, keepDescription = false): void =>
    setSpec((s) => ({ ...s, ...p, ...(keepDescription ? {} : { description: undefined }) }));

  /** Effects + color follow the preset until you pick another subject. */
  const presetDefaults = (kind: CharacterKind, subject: string): Partial<CharacterSpec> => {
    const p = presetFor({ kind, subject });
    return { effects: p?.effects ?? [], effectColor: p?.color ?? "#ffd479" };
  };

  const setKind = (kind: CharacterKind): void => {
    if (kind === spec.kind) return;
    const info = kindInfo(kind);
    patch({ kind, subject: info.defaultSubject, size: info.defaultSize, details: undefined, aspect: kind === "scene" ? "16:9" : undefined, ...presetDefaults(kind, info.defaultSubject) });
    setCustomSubject("");
  };

  const setSubject = (subject: string): void => patch({ subject, ...presetDefaults(spec.kind, subject) });
  const info = kindInfo(spec.kind);
  const effects = (spec.effects ?? []) as EffectId[];
  const color = spec.effectColor ?? "#ffd479";
  const rigged = isRigged(spec.kind);
  const scene = spec.kind === "scene";

  const addHint = (h: string): void => {
    const cur = spec.details?.trim();
    if (cur?.toLowerCase().includes(h)) return;
    patch({ details: cur ? `${cur}, ${h}` : h });
  };

  const onEnhance = async (): Promise<void> => {
    setEnhancing(true);
    setError(null);
    try {
      const { spec: enhanced } = await enhanceSpecApi(spec);
      setSpec((s) => ({ ...s, description: enhanced.description }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setEnhancing(false);
    }
  };

  const onCreate = async (): Promise<void> => {
    setCreating(true);
    setError(null);
    try {
      const valid = validateSpec(spec);
      const { slug } = await createCharacterApi(ws, valid, undefined, model);
      notifyProjectChanged();
      navigate(href({ page: "character", slug, q: { gen: String(count) } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCreating(false);
    }
  };

  return (
    <div className="max-w-[860px] mx-auto px-6 py-6 space-y-6">
      <header className="flex items-center gap-3">
        <Button variant="ghost" size="icon" aria-label="back to project" onClick={() => navigate(href({ page: "gallery" }))}><ArrowLeft /></Button>
        <WandSparkles className="size-5 text-ring" />
        <h1 className="text-lg font-semibold">Create {rigged ? "character" : scene ? "cut scene" : spec.kind}</h1>
      </header>

      <div className="grid gap-5 md:grid-cols-[2fr_3fr_1.1fr]">
        {GROUPS.map((g) => (
          <Section key={g.id} title={g.title} hint={g.hint}>
            <div className={cn("grid gap-3", g.id === "character" ? "grid-cols-2" : g.id === "scene" ? "grid-cols-1" : "grid-cols-3")} role="radiogroup" aria-label={g.title}>
              {KINDS.filter((k) => k.group === g.id).map(({ id, label, blurb }) => {
                const Icon = KIND_ICONS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={spec.kind === id}
                    onClick={() => setKind(id)}
                    className={cn(
                      "rounded-xl border p-3 flex flex-col items-center gap-1.5 text-center cursor-pointer transition-colors",
                      spec.kind === id ? "border-ring bg-ring/10" : "border-border bg-card hover:bg-secondary",
                    )}
                  >
                    <span className={cn("size-10 rounded-full flex items-center justify-center", spec.kind === id ? "bg-ring/80 text-background" : "bg-secondary")}>
                      <Icon className="size-5" />
                    </span>
                    <span className="font-semibold">{label}</span>
                    <span className="text-[11px] leading-tight text-muted-foreground">{blurb}</span>
                  </button>
                );
              })}
            </div>
          </Section>
        ))}
      </div>

      {scene ? (
        <Section title="Describe the scene" hint="What happens, where, when. Plain words — no prompt tricks needed. Text and lettering are always kept out.">
          <textarea
            value={isPreset ? "" : spec.subject}
            onChange={(e) => { setCustomSubject(e.target.value); patch({ subject: e.target.value || info.defaultSubject }); }}
            placeholder={presetFor(spec)?.phrase ?? "e.g. the hero finds a glowing sword in a flooded temple, shafts of light from above"}
            aria-label="scene description"
            rows={3}
            className={cn("w-full rounded-md border border-input bg-transparent px-3 py-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y", !isPreset && "border-ring")}
          />
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="scene ideas">
            <span className="text-xs text-muted-foreground self-center mr-1">Ideas:</span>
            {presets.map((p) => (
              <Chip key={p.id} className="h-7 text-xs" active={spec.subject === p.id} onClick={() => { setSubject(p.id); setCustomSubject(""); }} title={p.phrase}>{p.label}</Chip>
            ))}
          </div>
        </Section>
      ) : (
      <Section title={info.subjectLabel} hint="Pick one, or type your own.">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="subject">
          {presets.map((p) => (
            <Chip key={p.id} active={spec.subject === p.id} onClick={() => { setSubject(p.id); setCustomSubject(""); }}>{p.label}</Chip>
          ))}
          <Input
            value={customSubject}
            onChange={(e) => { setCustomSubject(e.target.value); if (e.target.value.trim()) patch({ subject: e.target.value }); }}
            placeholder={({ humanoid: "other… e.g. space pirate", quadruped: "other… e.g. axolotl", monster: "other… e.g. jellyfish", item: "other… e.g. laser rifle", obstacle: "other… e.g. oil drum", scene: "" } as const)[spec.kind]}
            aria-label="custom subject"
            className={cn("h-8 w-[200px]", !isPreset && "border-ring")}
          />
        </div>
      </Section>
      )}

      <Section title="Details" hint="Optional. A few words is plenty — or click a suggestion.">
        <Input
          value={spec.details ?? ""}
          onChange={(e) => patch({ details: e.target.value || undefined })}
          placeholder={scene ? "e.g. at dawn, rainy, warm candlelight" : "e.g. red cape, glowing eyes"}
          aria-label="details"
          className="h-9 w-full"
        />
        <div className="flex flex-wrap gap-1.5">
          {DETAIL_HINTS[spec.kind].map((h) => (
            <button key={h} type="button" onClick={() => addHint(h)} className="text-xs px-2 py-0.5 rounded-full border border-border text-muted-foreground hover:bg-secondary cursor-pointer">+ {h}</button>
          ))}
        </div>
        <div className="rounded-lg border border-border bg-card p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {spec.description ? "Enhanced description (editable) — this is what gets drawn:" : "Let AI flesh out colors and features from your picks."}
            </p>
            <div className="flex gap-1.5">
              {spec.description && <Button size="sm" variant="ghost" onClick={() => patch({}, false)}>reset</Button>}
              <Button size="sm" variant="secondary" onClick={() => void onEnhance()} disabled={enhancing} aria-label="enhance description">
                {enhancing ? <LoaderCircle className="animate-spin" /> : <Sparkles />} {spec.description ? "Try another" : "Enhance"}
              </Button>
            </div>
          </div>
          {spec.description && (
            <textarea
              value={spec.description}
              onChange={(e) => setSpec((s) => ({ ...s, description: e.target.value }))}
              aria-label="enhanced description"
              rows={2}
              className="w-full rounded-md border border-input bg-transparent px-2 py-1.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring resize-y"
            />
          )}
        </div>
      </Section>

      <div className="grid gap-6 md:grid-cols-2">
        <Section title="Size" hint={info.sizeHint}>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="size">
            {info.sizes.map((s) => {
              const d = scene ? sceneDims({ size: s, aspect: spec.aspect }) : null;
              return <Chip key={s} active={spec.size === s} onClick={() => patch({ size: s }, true)}>{d ? `${d.w}×${d.h}` : `${s}px`}</Chip>;
            })}
          </div>
        </Section>
        {scene ? (
          <Section title="Frame">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="aspect">
              {SCENE_ASPECTS.map((a) => (
                <Chip key={a.id} active={spec.aspect === a.id} onClick={() => patch({ aspect: a.id }, true)}>
                  {a.label} <span className="opacity-60 ml-1">{a.id}</span>
                </Chip>
              ))}
            </div>
          </Section>
        ) : (
        <Section title="Camera view">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="view">
            {VIEWS.map((v) => <Chip key={v.id} active={spec.view === v.id} onClick={() => patch({ view: v.id }, true)}>{v.label}</Chip>)}
            <Chip disabled title="coming soon">Top-down</Chip>
            <Chip disabled title="coming soon">8 directions</Chip>
          </div>
        </Section>
        )}
        <Section title="Style">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="style">
            {STYLES.map((s) => <Chip key={s.id} active={spec.style === s.id} onClick={() => patch({ style: s.id }, true)}>{s.label}</Chip>)}
          </div>
        </Section>
        {(rigged || spec.kind === "monster") && (
          <Section title="Proportions">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="proportions">
              {PROPORTIONS.map((p) => <Chip key={p.id} active={spec.proportions === p.id} onClick={() => patch({ proportions: p.id })}>{p.label}</Chip>)}
            </div>
          </Section>
        )}
      </div>

      {!scene && <Section
        title="Effects"
        hint={rigged ? "Optional runtime effects (Phaser 4 filters/tweens) — e.g. hit flash when damaged." : "Runtime Phaser 4 filters/tweens — the sprite stays clean; change these any time without regenerating."}
      >
        <div className="flex gap-4 items-start">
          <div className="flex-1"><EffectsPicker effects={effects} color={color} onChange={(e, c) => patch({ effects: e, effectColor: c }, true)} /></div>
          <div className="size-24 shrink-0 rounded-lg border border-border bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)] bg-[length:12px_12px] overflow-hidden" aria-label="effects preview">
            <EffectPreview effects={effects} color={color}>
              {(() => { const Icon = KIND_ICONS[spec.kind]; return <Icon className="size-10 text-foreground" />; })()}
            </EffectPreview>
          </div>
        </div>
      </Section>}

      <div className="rounded-lg border border-border">
        <button type="button" onClick={() => setShowAdvanced((v) => !v)} aria-expanded={showAdvanced} className="w-full flex items-center justify-between px-3 py-2 text-sm cursor-pointer">
          Advanced options
          <ChevronDown className={cn("size-4 transition-transform", showAdvanced && "rotate-180")} />
        </button>
        {showAdvanced && (
          <div className="px-3 pb-3 space-y-3 border-t border-border pt-3">
            <div className="flex flex-wrap gap-4 items-center">
              <span className="text-xs text-muted-foreground">Candidates</span>
              <div className="flex gap-1.5" role="radiogroup" aria-label="candidates">
                {[1, 2, 4].map((n) => <Chip key={n} active={count === n} onClick={() => setCount(n)}>{n}</Chip>)}
              </div>
              <span className="text-xs text-muted-foreground">Image model</span>
              <div className="flex gap-1.5" role="radiogroup" aria-label="image model">
                {["nano-banana", "nano-banana-pro"].map((m) => <Chip key={m} active={model === m} onClick={() => setModel(m)}>{m}</Chip>)}
              </div>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-muted-foreground">Prompt sent to the image model (edit to override — you lose the automatic tuning)</span>
              <textarea
                value={spec.promptOverride ?? prompt}
                onChange={(e) => patch({ promptOverride: e.target.value === prompt ? undefined : e.target.value }, true)}
                aria-label="prompt"
                rows={4}
                className="w-full rounded-md border border-input bg-transparent px-2 py-1.5 text-xs font-mono outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>
          </div>
        )}
      </div>

      {error && <p role="alert" className="text-destructive whitespace-pre-wrap">{error}</p>}

      <footer className="sticky bottom-0 bg-background/95 backdrop-blur border-t border-border -mx-6 px-6 py-3 flex items-center gap-3">
        <p className="flex-1 text-muted-foreground truncate" aria-live="polite">
          {describeSpec(spec)} · {count} candidate{count > 1 ? "s" : ""}
        </p>
        <Button variant="default" className="h-9 px-5" onClick={() => void onCreate()} disabled={creating || !spec.subject.trim()}>
          {creating ? <LoaderCircle className="animate-spin" /> : <WandSparkles />} Create
        </Button>
      </footer>
    </div>
  );
}
