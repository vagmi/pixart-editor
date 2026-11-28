// One character's on-disk state for the scene, timeline and properties
// panel: doc + meta + exports, candidate generation, picking.
import { useCallback, useEffect, useRef, useState } from "react";
import { addCandidateApi, fileText, getCharacter, pickApi, type CharacterMeta, type PixartDoc } from "../api/client.js";
import { notifyProjectChanged } from "../router.js";

/** In-flight candidate generations per dir (survive navigation; the
 * sidebar reads them for "generating…" badges). */
const running = new Map<string, number>();
export function generatingCount(dir: string): number {
  return running.get(dir) ?? 0;
}

export interface CharacterData {
  meta: CharacterMeta | null;
  doc: PixartDoc | null;
  outFiles: string[];
}

/** Frame rects of an exported sheet (`out/<name>-sheet.json`). */
export interface SheetInfo {
  image: string;
  frames: { x: number; y: number; w: number; h: number }[];
  fps: number;
  loop: boolean;
}

export function useCharacter(dir: string) {
  const [data, setData] = useState<CharacterData | null>(null);
  const [version, setVersion] = useState(Date.now());
  const [code, setCode] = useState<string | null>(null);
  const [sheets, setSheets] = useState<Record<string, SheetInfo>>({});
  const [pending, setPending] = useState(generatingCount(dir));
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const mounted = useRef(true);

  const reload = useCallback(async () => {
    try {
      const r = await getCharacter(dir);
      if (!mounted.current) return;
      const v = Date.now();
      setData({ meta: r.meta, doc: r.doc, outFiles: r.outFiles });
      setVersion(v);
      setCode(r.outFiles.includes("phaser.js") ? await fileText(dir, "out/phaser.js").catch(() => null) : null);
      const names = r.outFiles.filter((f) => f.endsWith("-sheet.json")).map((f) => f.replace(/-sheet\.json$/, ""));
      const entries = await Promise.all(names.map(async (n) => {
        try { return [n, JSON.parse(await fileText(dir, `out/${n}-sheet.json`)) as SheetInfo] as const; } catch { return null; }
      }));
      if (mounted.current) setSheets(Object.fromEntries(entries.filter((e): e is NonNullable<typeof e> => !!e)));
    } catch (e) {
      setErrors((x) => [...x, e instanceof Error ? e.message : String(e)]);
    }
  }, [dir]);

  const generate = useCallback((n: number) => {
    running.set(dir, generatingCount(dir) + n);
    setPending(generatingCount(dir));
    notifyProjectChanged();
    for (let i = 0; i < n; i++) {
      addCandidateApi(dir)
        .catch((e: unknown) => setErrors((x) => [...x, e instanceof Error ? e.message : String(e)]))
        .finally(() => {
          running.set(dir, Math.max(0, generatingCount(dir) - 1));
          if (generatingCount(dir) === 0) running.delete(dir);
          notifyProjectChanged();
          if (mounted.current) {
            setPending(generatingCount(dir));
            void reload();
          }
        });
    }
  }, [dir, reload]);

  const pick = useCallback(async (i: number) => {
    setBusy(`building candidate ${i + 1}…`);
    setErrors([]);
    try {
      await pickApi(dir, i);
      await reload();
      notifyProjectChanged();
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
    } finally {
      setBusy(null);
    }
  }, [dir, reload]);

  /** Run an async action with a busy label; refresh character + project after. */
  const act = useCallback(async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setErrors([]);
    try {
      await fn();
      await reload();
      notifyProjectChanged();
      return true;
    } catch (e) {
      setErrors([e instanceof Error ? e.message : String(e)]);
      return false;
    } finally {
      setBusy(null);
    }
  }, [reload]);

  useEffect(() => {
    mounted.current = true;
    setData(null);
    setPending(generatingCount(dir));
    void reload();
    return () => { mounted.current = false; };
  }, [dir, reload]);

  return { data, version, code, sheets, pending, errors, setErrors, busy, setBusy, reload, generate, pick, act };
}
