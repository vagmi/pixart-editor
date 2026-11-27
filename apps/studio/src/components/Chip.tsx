import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Toggle chip: the main building block of the Create form (pick, don't type). */
export function Chip({
  active, onClick, children, disabled, title, className,
}: { active?: boolean; onClick?: () => void; children: ReactNode; disabled?: boolean; title?: string; className?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={!!active}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        "h-8 px-3 rounded-md border text-[13px] transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:cursor-not-allowed",
        active ? "border-ring bg-ring/10 text-foreground" : "border-border bg-card hover:bg-secondary text-muted-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Section({ title, hint, children, right }: { title: string; hint?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {right}
      </div>
      {hint && <p className="text-xs text-muted-foreground -mt-1">{hint}</p>}
      {children}
    </section>
  );
}

/** Pixel-crisp image (sprites, candidates, GIFs). */
export function PixelImg({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <img src={src} alt={alt} className={cn("[image-rendering:pixelated] object-contain", className)} draggable={false} />;
}
