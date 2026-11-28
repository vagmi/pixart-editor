// Left bar: the project's characters and assets, plus "New". Always visible
// except on the full-screen create flow.
import { useState, type ReactNode } from "react";
import { FolderOpen, LoaderCircle, Plus, Search } from "lucide-react";
import { isRigged } from "@pixart/ai";
import { Button } from "@/components/ui/button";
import { PixelImg } from "@/components/Chip";
import { KindIcon } from "@/components/KindIcon";
import { cn } from "@/lib/utils";
import { fileUrl, type CharacterSummary } from "../api/client.js";
import { generatingCount } from "../state/character.js";
import { href, navigate, useWorkspace } from "../router.js";

function Row({ c, active, ambiguous }: { c: CharacterSummary; active: boolean; ambiguous: boolean }) {
  const gen = generatingCount(c.dir);
  const status = gen > 0 ? "generating" : c.picked === null && c.candidates > 0 ? "pick one" : c.picked === null ? "empty" : null;
  return (
    <li>
      <a
        href={href({ page: "character", slug: c.slug })}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] transition-colors",
          active ? "bg-ring/15 text-foreground" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
        )}
      >
        <span className="size-9 shrink-0 rounded bg-[conic-gradient(#1f1e26_25%,#26252e_0_50%,#1f1e26_0_75%,#26252e_0)] bg-[length:8px_8px] flex items-center justify-center overflow-hidden">
          {c.preview ? <PixelImg src={fileUrl(c.dir, c.preview, c.updatedAt)} alt="" className="w-[90%] h-[90%]" /> : <KindIcon kind={c.kind} className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-foreground/90" title={c.slug}>
            {c.name}{ambiguous && <span className="ml-1 font-normal text-muted-foreground">({c.slug})</span>}
          </span>
          <span className="flex items-center gap-1 text-[11px] truncate">
            <KindIcon kind={c.kind} className="size-3 shrink-0" />
            {status === "generating" ? (
              <span className="flex items-center gap-1 text-ring"><LoaderCircle className="size-3 animate-spin" /> generating</span>
            ) : status ? (
              <span className="text-accent">{status}</span>
            ) : (
              <span className="truncate">{c.anims.length ? c.anims.join(" · ") : `${c.width}×${c.height}`}</span>
            )}
          </span>
        </span>
      </a>
    </li>
  );
}

export function ProjectSidebar({ activeSlug }: { activeSlug?: string }) {
  const { name, ws, characters } = useWorkspace();
  const [filter, setFilter] = useState("");
  const shown = characters
    .filter((c) => !filter || c.name.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const groups: [string, CharacterSummary[]][] = [
    ["Characters", shown.filter((c) => !c.kind || isRigged(c.kind) || c.kind === "monster")],
    ["Props & items", shown.filter((c) => c.kind === "item" || c.kind === "obstacle")],
    ["Cut scenes", shown.filter((c) => c.kind === "scene")],
  ];
  return (
    <aside className="w-[240px] shrink-0 border-r border-border flex flex-col min-h-0 bg-card/40" aria-label="project">
      <div className="p-3 space-y-2 border-b border-border">
        <a href={href({ page: "gallery" })} className="flex items-center gap-2 font-semibold hover:text-ring" title={ws}>
          <FolderOpen className="size-4 text-ring" />
          <span className="truncate">{name}</span>
        </a>
        <Button variant="default" className="w-full" onClick={() => navigate(href({ page: "new" }))}><Plus /> New character or asset</Button>
        <label className="relative block">
          <Search className="absolute left-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter"
            aria-label="filter characters"
            className="w-full h-7 rounded-md border border-input bg-transparent pl-7 pr-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
      </div>
      <nav className="flex-1 overflow-y-auto p-2 space-y-3" aria-label="characters and assets">
        {groups.map(([title, list]) => (
          <section key={title} aria-label={title}>
            <h2 className="px-2 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">{title} <span className="opacity-60">{list.length}</span></h2>
            {list.length ? (
              <ul className="list-none p-0 space-y-0.5">{list.map((c) => <Row key={c.slug} c={c} active={c.slug === activeSlug} ambiguous={characters.filter((o) => o.name === c.name).length > 1} />)}</ul>
            ) : (
              <p className="px-2 text-xs text-muted-foreground/70">none yet</p>
            )}
          </section>
        ))}
      </nav>
    </aside>
  );
}

/** Sidebar + the current screen. */
export function ProjectShell({ activeSlug, children }: { activeSlug?: string; children: ReactNode }) {
  return (
    <div className="h-screen flex overflow-hidden">
      <ProjectSidebar activeSlug={activeSlug} />
      <div className="flex-1 min-w-0 flex flex-col min-h-0">{children}</div>
    </div>
  );
}
