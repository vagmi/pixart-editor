// Tiny hash router (no dependency) + project (workspace) state.
// Routes: #/ project home · #/new create (full screen) ·
// #/c/<slug>?anim=<name> character scene · #/c/<slug>/edit?anim=<name> pixel editor.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { getWorkspace, type CharacterSummary } from "./api/client.js";

export type Route =
  | { page: "gallery" }
  | { page: "new"; q: URLSearchParams }
  | { page: "character"; slug: string; q: URLSearchParams }
  | { page: "edit"; slug: string; q: URLSearchParams };

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, "") || "/";
  const [path = "/", query = ""] = raw.split("?");
  const q = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "new") return { page: "new", q };
  if (parts[0] === "c" && parts[1]) {
    return parts[2] === "edit" ? { page: "edit", slug: parts[1], q } : { page: "character", slug: parts[1], q };
  }
  return { page: "gallery" };
}

export function href(route: { page: "gallery" } | { page: "new"; q?: Record<string, string> } | { page: "character" | "edit"; slug: string; q?: Record<string, string> }): string {
  const qs = "q" in route && route.q && Object.keys(route.q).length ? `?${new URLSearchParams(route.q).toString()}` : "";
  switch (route.page) {
    case "gallery":
      return "#/";
    case "new":
      return `#/new${qs}`;
    case "character":
      return `#/c/${encodeURIComponent(route.slug)}${qs}`;
    case "edit":
      return `#/c/${encodeURIComponent(route.slug)}/edit${qs}`;
  }
}

export function navigate(to: string, replace = false): void {
  if (replace) {
    history.replaceState(null, "", to);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else location.hash = to;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = (): void => setRoute(parseHash(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

/** Fire after anything that changes the project's asset list or thumbnails. */
export function notifyProjectChanged(): void {
  window.dispatchEvent(new Event("pixart:changed"));
}

interface WorkspaceValue {
  ws: string;
  /** Folder name, shown as the project name. */
  name: string;
  setWs: (ws: string) => void;
  dirOf: (slug: string) => string;
  characters: CharacterSummary[];
  refresh: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

/** Resolves the project (?ws= or the server's PIXART_WORKSPACE default)
 * BEFORE rendering pages, so deep links and reloads of #/c/<slug> work, and
 * keeps the asset list fresh for the sidebar. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [ws, setWs] = useState<string | null>(null);
  const [characters, setCharacters] = useState<CharacterSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (requested: string) => {
    try {
      const r = await getWorkspace(requested);
      setWs(r.ws);
      setCharacters(r.characters);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load(new URLSearchParams(location.search).get("ws") ?? "");
  }, [load]);

  const refresh = useCallback(async () => { if (ws !== null) await load(ws); }, [ws, load]);

  useEffect(() => {
    const on = (): void => void refresh();
    window.addEventListener("pixart:changed", on);
    return () => window.removeEventListener("pixart:changed", on);
  }, [refresh]);

  if (error) return <p role="alert" className="p-6 text-destructive whitespace-pre-wrap">{error}</p>;
  if (ws === null) return <p role="status" className="p-6 text-muted-foreground">opening project…</p>;
  const dirOf = (slug: string): string => `${ws.replace(/\/+$/, "")}/${slug}`;
  const name = ws.split(/[\\/]/).filter(Boolean).pop() ?? "project";
  return <WorkspaceContext.Provider value={{ ws, name, setWs, dirOf, characters, refresh }}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceValue {
  const v = useContext(WorkspaceContext);
  if (!v) throw new Error(`useWorkspace outside WorkspaceProvider. Fix: wrap the app in <WorkspaceProvider>.`);
  return v;
}
