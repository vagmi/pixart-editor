import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ChevronDown, LoaderCircle, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CanvasPanel } from "../panels/CanvasPanel.js";
import { LayersPanel } from "../panels/LayersPanel.js";
import { PalettePanel } from "../panels/PalettePanel.js";
import { RigPanel } from "../panels/RigPanel.js";
import { GeneratePanel } from "../panels/GeneratePanel.js";
import { exportApi } from "../api/client.js";
import { useProject } from "../state/project.js";

function Collapsible({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border border-border">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="w-full flex items-center justify-between px-3 py-2 text-sm font-semibold cursor-pointer">
        {title}
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className="px-3 pb-3 border-t border-border pt-3">{children}</div>}
    </div>
  );
}

/** Pixel editor for one sprite dir. Saving also re-exports out/ so the
 * character page, GIFs and sheets never go stale after an edit. */
export function EditorPage({ dir, title, onBack }: { dir: string; title: string; onBack?: () => void }) {
  const { open, save, dirty, status, error, loading, doc } = useProject();
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void open(dir);
  }, [dir, open]);

  const onSave = async (): Promise<void> => {
    setSaving(true);
    setNote(null);
    try {
      await save();
      const { exported } = await exportApi(dir);
      setNote(`saved + re-exported ${exported.length} files`);
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        if (dirty) void onSave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="px-4 py-3 space-y-3">
      <header className="flex items-center gap-3">
        {onBack && <Button variant="ghost" size="icon" aria-label="back" onClick={onBack}><ArrowLeft /></Button>}
        <h1 className="text-base font-semibold flex-1 truncate">{title}</h1>
        <span className="text-xs text-muted-foreground truncate max-w-[45%]" role="status" title={note ?? status}>{loading ? "opening…" : note ?? status}</span>
        <Button variant="default" onClick={() => void onSave()} disabled={!dirty || saving} title="Save (⌘S) — also re-exports GIFs and sheets">
          {saving ? <LoaderCircle className="animate-spin" /> : <Save />} Save{dirty ? " *" : ""}
        </Button>
      </header>
      {error && <p role="alert" className="text-destructive whitespace-pre-wrap">{error}</p>}
      {doc && (
        <main className="grid gap-4" style={{ gridTemplateColumns: "minmax(0,1fr) 280px" }}>
          <CanvasPanel />
          <div className="flex flex-col gap-3">
            <PalettePanel />
            <LayersPanel />
            <Collapsible title="Rig (advanced)"><RigPanel /></Collapsible>
            <Collapsible title="Add layer with AI (advanced)"><GeneratePanel /></Collapsible>
          </div>
        </main>
      )}
    </div>
  );
}
