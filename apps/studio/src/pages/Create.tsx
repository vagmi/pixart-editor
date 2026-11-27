import { useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, LoaderCircle, PawPrint, Sparkles, User, WandSparkles } from "lucide-react";
import {
  DETAIL_HINTS, PROPORTIONS, SIZES, STYLES, VIEWS,
  buildPrompt, describeSpec, guessSpec, subjectsFor, validateSpec,
  type CharacterKind, type CharacterSpec,
} from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Chip, Section } from "@/components/Chip";
import { cn } from "@/lib/utils";
import { createCharacterApi, enhanceSpecApi } from "../api/client.js";
import { href, navigate, useWorkspace } from "../router.js";

const KIND_CARDS: { id: CharacterKind; label: string; blurb: string; Icon: typeof User }[] = [
  { id: "humanoid", label: "Humanoid", blurb: "Knights, wizards, robots — walks on two legs", Icon: User },
  { id: "quadruped", label: "Quadruped", blurb: "Dogs, cats, horses — walks on four legs", Icon: PawPrint },
];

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

  const setKind = (kind: CharacterKind): void => {
    if (kind === spec.kind) return;
    patch({ kind, subject: subjectsFor(kind)[0]!.id, details: undefined });
    setCustomSubject("");
  };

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
      navigate(href({ page: "character", slug, q: { gen: String(count) } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setCreating(false);
    }
  };

  return (
    <div className="max-w-[860px] mx-auto px-6 py-6 space-y-6">
      <header className="flex items-center gap-3">
        <Button variant="ghost" size="icon" aria-label="back to characters" onClick={() => navigate(href({ page: "gallery" }))}><ArrowLeft /></Button>
        <WandSparkles className="size-5 text-ring" />
        <h1 className="text-lg font-semibold">Create character</h1>
      </header>

      <Section title="Character type">
        <div className="grid grid-cols-2 gap-3" role="radiogroup" aria-label="character type">
          {KIND_CARDS.map(({ id, label, blurb, Icon }) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={spec.kind === id}
              onClick={() => setKind(id)}
              className={cn(
                "rounded-xl border p-4 flex flex-col items-center gap-2 text-center cursor-pointer transition-colors",
                spec.kind === id ? "border-ring bg-ring/10" : "border-border bg-card hover:bg-secondary",
              )}
            >
              <span className={cn("size-12 rounded-full flex items-center justify-center", spec.kind === id ? "bg-ring/80 text-background" : "bg-secondary")}>
                <Icon className="size-6" />
              </span>
              <span className="font-semibold">{label}</span>
              <span className="text-xs text-muted-foreground">{blurb}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title={spec.kind === "humanoid" ? "Class" : "Animal"} hint="Pick one, or type your own.">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="subject">
          {presets.map((p) => (
            <Chip key={p.id} active={spec.subject === p.id} onClick={() => { patch({ subject: p.id }); setCustomSubject(""); }}>{p.label}</Chip>
          ))}
          <Input
            value={customSubject}
            onChange={(e) => { setCustomSubject(e.target.value); if (e.target.value.trim()) patch({ subject: e.target.value }); }}
            placeholder={spec.kind === "humanoid" ? "other… e.g. space pirate" : "other… e.g. axolotl"}
            aria-label="custom subject"
            className={cn("h-8 w-[200px]", !isPreset && "border-ring")}
          />
        </div>
      </Section>

      <Section title="Details" hint="Optional. A few words is plenty — or click a suggestion.">
        <Input
          value={spec.details ?? ""}
          onChange={(e) => patch({ details: e.target.value || undefined })}
          placeholder="e.g. red cape, glowing eyes"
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
        <Section title="Size" hint="Height of the final sprite in pixels.">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="size">
            {SIZES.map((s) => <Chip key={s} active={spec.size === s} onClick={() => patch({ size: s }, true)}>{s}px</Chip>)}
          </div>
        </Section>
        <Section title="Camera view">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="view">
            {VIEWS.map((v) => <Chip key={v.id} active={spec.view === v.id} onClick={() => patch({ view: v.id }, true)}>{v.label}</Chip>)}
            <Chip disabled title="coming soon">Top-down</Chip>
            <Chip disabled title="coming soon">8 directions</Chip>
          </div>
        </Section>
        <Section title="Style">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="style">
            {STYLES.map((s) => <Chip key={s.id} active={spec.style === s.id} onClick={() => patch({ style: s.id }, true)}>{s.label}</Chip>)}
          </div>
        </Section>
        <Section title="Proportions">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="proportions">
            {PROPORTIONS.map((p) => <Chip key={p.id} active={spec.proportions === p.id} onClick={() => patch({ proportions: p.id })}>{p.label}</Chip>)}
          </div>
        </Section>
      </div>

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
