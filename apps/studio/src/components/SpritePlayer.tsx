// Draws one frame of an exported sprite sheet at the largest integer zoom
// that fits the stage (crisp pixels). Frame selection is controlled by the
// parent (the timeline), so play/pause/step/scrub all share one state.
import { useEffect, useRef, useState } from "react";

export interface FrameRect { x: number; y: number; w: number; h: number }

const cache = new Map<string, HTMLImageElement>();
function loadImage(src: string): Promise<HTMLImageElement> {
  const hit = cache.get(src);
  if (hit?.complete) return Promise.resolve(hit);
  return new Promise((resolve, reject) => {
    const img = hit ?? new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`cannot load ${src}`));
    if (!hit) { img.src = src; cache.set(src, img); }
  });
}

export function SpritePlayer({ src, rect, label }: { src: string; rect: FrameRect | null; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    const c = canvas.current;
    if (!c || !rect || size.w === 0) return;
    void loadImage(src).then((img) => {
      if (!alive) return;
      const zoom = Math.max(1, Math.floor(Math.min(size.w / rect.w, size.h / rect.h) * 0.85));
      c.width = rect.w * zoom;
      c.height = rect.h * zoom;
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w * zoom, rect.h * zoom);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [src, rect?.x, rect?.y, rect?.w, rect?.h, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={box} className="w-full h-full flex items-center justify-center">
      <canvas ref={canvas} aria-label={label} role="img" />
    </div>
  );
}

/** A frame thumbnail cropped from a sheet with CSS (no canvas per thumb). */
export function SheetThumb({ src, rect, sheetW, sheetH, size = 44, className }: { src: string; rect: FrameRect; sheetW: number; sheetH: number; size?: number; className?: string }) {
  const k = size / Math.max(rect.w, rect.h);
  return (
    <span
      className={className}
      style={{
        display: "inline-block",
        width: rect.w * k,
        height: rect.h * k,
        backgroundImage: `url("${src}")`,
        backgroundRepeat: "no-repeat",
        backgroundSize: `${sheetW * k}px ${sheetH * k}px`,
        backgroundPosition: `-${rect.x * k}px -${rect.y * k}px`,
        imageRendering: "pixelated",
      }}
    />
  );
}
