import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Download, LoaderCircle, Pencil, PawPrint, RefreshCw, TriangleAlert, User } from "lucide-react";
import { describeSpec } from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { Chip, PixelImg } from "@/components/Chip";
import { cn } from "@/lib/utils";
import { addCandidateApi, exportApi, fileUrl, getCharacter, pickApi, type CharacterMeta, type PixartDoc } from "../api/client.js";
import { href, navigate, useWorkspace } from "../router.js";

/** Generation runs per dir survive re-mounts (StrictMode, navigation). */
const running = new Map<string, number>();

type Loaded = { meta: CharacterMeta | null; doc: PixartDoc | null; outFiles: string[] };

export function CharacterPage({ slug, q }: { slug: string; q: URLSearchParams }) {
  const { dirOf } = useWorkspace();
  const dir = dirOf(slug);
  const [data, setData] = useState<Loaded | null>(null);
  const [pending, setPending] = useState(running.get(dir) ?? 0);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [version, setVersion] = useState(Date.now());
  const [anim, setAnim] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    try {
      const r = await getCharacter(dir);
      if (!mounted.current) return;
      setData({ meta: r.meta, doc: r.doc, outFiles: r.outFiles });
      setVersion(Date.now());
    } catch (e) {
      setErrors((x) => [...x, e instanceof Error ? e.message : String(e)]);
    }
  }, [dir]);

  const generate = useCallback((n: number) => {
    running.set(dir, (running.get(dir) ?? 0) + n);
    setPending(running.get(dir)!);
    for (let i = 0; i < n; i++) {
      addCandidateApi(dir)
        .catch((e: unknown) => setErrors((x) => [...x, e instanceof Error ? e.message : String(e)]))
        .finally(() => {
          running.set(dir, Math.max(0, (running.get(dir) ?? 1) - 1));
          if (mounted.current) {
            setPending(running.get(dir)!);
            void reload();
          }
        });
    }
  }, [dir, reload]);

  useEffect(() => {
    mounted.current = true;
    void reload();
    const gen = Number(q.get("gen") ?? 0);
    if (gen > 0) {
      // Drop ?gen from the URL first so a refresh never re-bills.
      history.replaceState(null, "", href({ page: "character", slug }));
      if (!running.has(dir)) generate(gen);
    }
    return () => { mounted.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dir]);

  const onPick = async (i: number): Promise<void> => {
    setBusy(`building candidate ${i + 1}…`);
    setErrors([]);
    try {
      const r = await pickApi(dir, i);
      setAnim(r.anims.includes("walk") ? "walk" : r.anims[0] ?? null);
      setChoosing(false);
      await reload();
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(null);
    }
  };

  const onExport = async (): Promise<void> => {
    setBusy("exporting…");
    try {
      await exportApi(dir);
      await reload();
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(null);
    }
  };

  const meta = data?.meta;
  const doc = data?.doc;
  const built = !!doc && meta?.picked !== null;
  const anims = doc ? Object.keys(doc.anims) : [];
  const current = anim && anims.includes(anim) ? anim : anims.includes("walk") ? "walk" : anims[0];
  const showCandidates = !built || choosing;
  const KindIcon = meta?.spec.kind === "quadruped" ? PawPrint : User;

  return (
    <div className="max-w-[1100px] mx-auto px-6 py-6 space-y-6">
      <header className="flex items-center gap-3 flex-wrap">
        <Button variant="ghost" size="icon" aria-label="back to characters" onClick={() => navigate(href({ page: "gallery" }))}><ArrowLeft /></Button>
        <KindIcon className="size-5 text-ring" />
        <h1 className="text-lg font-semibold flex-1 truncate">{meta?.name ?? slug}</h1>
        {built && (
          <>
            <Button onClick={() => setChoosing((v) => !v)} variant={choosing ? "secondary" : "outline"}>{choosing ? "Close candidates" : "Other candidates"}</Button>
            <Button onClick={() => void onExport()} disabled={!!busy}><RefreshCw /> Re-export</Button>
            <Button variant="default" onClick={() => navigate(href({ page: "edit", slug }))}><Pencil /> Edit pixels</Button>
          </>
        )}
      </header>

      {meta && <p className="text-muted-foreground -mt-3">{describeSpec(meta.spec)}{meta.spec.description ? ` — “${meta.spec.description}”` : ""}</p>}
      {busy && <p role="status" className="flex items-center gap-2 text-ring"><LoaderCircle className="size-4 animate-spin" /> {busy}</p>}
      {errors.length > 0 && <div role="alert" className="text-destructive whitespace-pre-wrap text-sm">{errors.join("\n")}</div>}
      {built && meta?.warnings?.length ? (
        <p className="flex items-start gap-2 rounded-md border border-accent/40 bg-accent/10 px-3 py-2 text-sm">
          <TriangleAlert className="size-4 text-accent mt-0.5 shrink-0" />
          <span>{meta.warnings.join(" ")} Try another candidate, or regenerate.</span>
        </p>
      ) : null}

      {built && doc && !choosing && (
        <div className="grid gap-6 md:grid-cols-[1fr_300px]">
          <div className="rounded-xl border border-border bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)] bg-[length:24px_24px] aspect-square max-h-[560px] flex items-center justify-center">
            {current ? (
              <PixelImg src={fileUrl(dir, `out/${current}.gif`, version)} alt={`${current} animation`} className="w-[85%] h-[85%]" />
            ) : (
              <PixelImg src={fileUrl(dir, "out/preview.png", version)} alt="preview" className="w-[85%] h-[85%]" />
            )}
          </div>
          <aside className="space-y-5">
            <section className="space-y-2" aria-label="animations">
              <h2 className="text-sm font-semibold">Animations</h2>
              <div className="flex flex-wrap gap-2" role="radiogroup">
                {anims.map((a) => <Chip key={a} active={a === current} onClick={() => setAnim(a)}>{a}</Chip>)}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {anims.map((a) => (
                  <button key={a} onClick={() => setAnim(a)} className={cn("rounded-md border bg-card p-1 cursor-pointer", a === current ? "border-ring" : "border-border")} aria-label={`play ${a}`}>
                    <PixelImg src={fileUrl(dir, `out/${a}.gif`, version)} alt={a} className="w-full aspect-square" />
                    <span className="text-xs text-muted-foreground">{a}</span>
                  </button>
                ))}
              </div>
            </section>
            <section className="space-y-1 text-sm" aria-label="details">
              <h2 className="text-sm font-semibold">Details</h2>
              <p className="text-muted-foreground">{doc.width}×{doc.height}px · {doc.layers.length} layers · {doc.palette.length} colors</p>
              <p className="text-muted-foreground">{doc.rig ? `rig: ${doc.rig.bones.map((b) => b.id).join(", ")}` : "no rig (idle only)"}</p>
            </section>
            <section className="space-y-1" aria-label="downloads">
              <h2 className="text-sm font-semibold">Downloads</h2>
              <ul className="list-none p-0 space-y-0.5">
                {data!.outFiles.filter((f) => !f.endsWith(".json")).map((f) => (
                  <li key={f}>
                    <a className="inline-flex items-center gap-1.5 text-ring hover:underline text-sm" href={fileUrl(dir, `out/${f}`, version)} download={`${slug}-${f}`}>
                      <Download className="size-3.5" /> {f}
                    </a>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">On disk: <code className="break-all">{dir}/out</code></p>
            </section>
          </aside>
        </div>
      )}

      {showCandidates && (
        <section className="space-y-3" aria-label="candidates">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {built ? "Pick a different candidate (rebuilds layers, rig and animations — pixel edits are replaced)" : "Pick your favorite"}
            </h2>
            <div className="flex gap-2">
              <Button onClick={() => generate(2)} disabled={pending > 0}><RefreshCw /> 2 more</Button>
              <Button onClick={() => generate(4)} disabled={pending > 0}><RefreshCw /> 4 more</Button>
            </div>
          </div>
          <ul className="grid gap-4 list-none p-0" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))" }}>
            {(meta?.candidates ?? []).map((f, i) => (
              <li key={f}>
                <button
                  onClick={() => void onPick(i)}
                  disabled={!!busy}
                  aria-label={`pick candidate ${i + 1}`}
                  className={cn(
                    "relative w-full rounded-xl border bg-card p-2 cursor-pointer hover:border-ring transition-colors",
                    meta?.picked === i ? "border-ring" : "border-border",
                  )}
                >
                  <PixelImg src={fileUrl(dir, f)} alt={`candidate ${i + 1}`} className="w-full aspect-square rounded-md" />
                  <span className="text-xs text-muted-foreground">#{i + 1}{meta?.picked === i ? " · current" : ""}</span>
                  {meta?.picked === i && <Check className="absolute top-3 right-3 size-5 text-ring" />}
                </button>
              </li>
            ))}
            {Array.from({ length: pending }, (_, i) => (
              <li key={`p${i}`} aria-label="generating candidate" className="rounded-xl border border-border bg-card aspect-square flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <LoaderCircle className="size-6 animate-spin text-ring" />
                <span className="text-xs">generating…</span>
              </li>
            ))}
          </ul>
          {pending === 0 && (meta?.candidates.length ?? 0) === 0 && data && (
            <p className="text-muted-foreground">No candidates yet. <Button size="sm" onClick={() => generate(4)}>Generate 4</Button></p>
          )}
          <p className="text-xs text-muted-foreground">Picking cleans the background, pixelizes to {meta?.spec.size}px, splits the legs, rigs and animates — automatically.</p>
        </section>
      )}
    </div>
  );
}
