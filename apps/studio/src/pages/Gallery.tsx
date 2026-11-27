import { useEffect, useState } from "react";
import { Plus, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PixelImg } from "@/components/Chip";
import { KindIcon } from "@/components/KindIcon";
import { fileUrl, getWorkspace, type CharacterSummary } from "../api/client.js";
import { href, navigate, useWorkspace } from "../router.js";

/** Characters in the workspace + a one-line "describe it" quick start. */
export function GalleryPage() {
  const { ws, setWs } = useWorkspace();
  const [chars, setChars] = useState<CharacterSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    getWorkspace(ws)
      .then((r) => {
        if (r.ws !== ws) setWs(r.ws);
        setChars(r.characters);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [ws, setWs]);

  const quick = (e: React.FormEvent): void => {
    e.preventDefault();
    navigate(href({ page: "new", q: q.trim() ? { q: q.trim() } : {} }));
  };

  return (
    <div className="max-w-[1100px] mx-auto px-6 py-8 space-y-8">
      <form onSubmit={quick} className="flex gap-2 max-w-[720px] mx-auto">
        <div className="relative flex-1">
          <WandSparkles className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-ring" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Describe anything… a cute pug, a floating power-up orb, an explosive barrel"
            aria-label="describe a character"
            className="h-10 pl-9 text-sm w-full"
          />
        </div>
        <Button type="submit" variant="default" className="h-10 px-5">Create</Button>
      </form>

      {error && <p role="alert" className="text-destructive whitespace-pre-wrap text-center">{error}</p>}
      {chars && (
        <p className="text-xs text-muted-foreground text-center">workspace: <code>{ws}</code></p>
      )}

      {chars && chars.length === 0 && (
        <div className="max-w-[420px] mx-auto rounded-xl border border-border bg-card p-8 text-center space-y-3">
          <WandSparkles className="size-10 mx-auto text-ring" />
          <h1 className="text-base font-semibold">Create your first character</h1>
          <p className="text-muted-foreground">Pick a type, a species or class, a size — we handle the prompting, background removal, rigging and animation.</p>
          <Button variant="default" onClick={() => navigate(href({ page: "new" }))}>Create character</Button>
        </div>
      )}

      {chars && chars.length > 0 && (
        <ul className="grid gap-4 list-none p-0" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))" }} aria-label="characters">
          <li>
            <button
              onClick={() => navigate(href({ page: "new" }))}
              className="w-full h-full min-h-[220px] rounded-xl border border-dashed border-border flex flex-col items-center justify-center gap-2 text-muted-foreground hover:bg-card cursor-pointer"
            >
              <Plus className="size-6" />
              New asset
            </button>
          </li>
          {chars.map((c) => (
            <li key={c.slug}>
              <a
                href={href({ page: "character", slug: c.slug })}
                className="block rounded-xl border border-border bg-card hover:border-ring/60 transition-colors overflow-hidden"
              >
                <div className="aspect-square bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)] bg-[length:16px_16px] flex items-center justify-center">
                  {c.preview ? (
                    <PixelImg src={fileUrl(c.dir, c.preview, c.updatedAt)} alt={c.name} className={c.anims.length ? "w-4/5 h-4/5" : "w-1/2 h-1/2"} />
                  ) : c.candidates > 0 ? (
                    <span className="text-xs text-muted-foreground">pick a candidate</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">no image yet</span>
                  )}
                </div>
                <div className="px-3 py-2 space-y-0.5">
                  <p className="flex items-center gap-1.5 font-medium truncate">
                    <KindIcon kind={c.kind} className="size-3.5 shrink-0" />
                    <span className="truncate">{c.name}</span>
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {c.width ? `${c.width}×${c.height}` : "—"} · {c.anims.length ? c.anims.join(", ") : c.width ? (c.effects.length ? c.effects.join(", ") : "sprite") : "not built"}
                  </p>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
