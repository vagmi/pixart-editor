// Tiny hash router (no dependency): #/ gallery, #/new create,
// #/c/<slug> character, #/c/<slug>/edit editor. Query after "?" in the hash.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Route =
  | { page: "gallery" }
  | { page: "new"; q: URLSearchParams }
  | { page: "character"; slug: string; q: URLSearchParams }
  | { page: "edit"; slug: string };

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, "") || "/";
  const [path = "/", query = ""] = raw.split("?");
  const q = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "new") return { page: "new", q };
  if (parts[0] === "c" && parts[1]) {
    return parts[2] === "edit" ? { page: "edit", slug: parts[1] } : { page: "character", slug: parts[1], q };
  }
  return { page: "gallery" };
}

export function href(route: { page: "gallery" } | { page: "new"; q?: Record<string, string> } | { page: "character" | "edit"; slug: string; q?: Record<string, string> }): string {
  const qs = "q" in route && route.q ? `?${new URLSearchParams(route.q).toString()}` : "";
  switch (route.page) {
    case "gallery":
      return "#/";
    case "new":
      return `#/new${qs}`;
    case "character":
      return `#/c/${encodeURIComponent(route.slug)}${qs}`;
    case "edit":
      return `#/c/${encodeURIComponent(route.slug)}/edit`;
  }
}

export function navigate(to: string, replace = false): void {
  if (replace) history.replaceState(null, "", to);
  else location.hash = to;
  if (replace) window.dispatchEvent(new HashChangeEvent("hashchange"));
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

/** Resolved workspace dir (from ?ws= or the server default). */
const WorkspaceContext = createContext<{ ws: string; setWs: (ws: string) => void; dirOf: (slug: string) => string } | null>(null);

/** Resolves the workspace (?ws= or the server's PIXART_WORKSPACE default)
 * BEFORE rendering pages, so deep links and reloads of #/c/<slug> work. */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [ws, setWs] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const requested = new URLSearchParams(location.search).get("ws") ?? "";
    fetch(`/api/workspace?ws=${encodeURIComponent(requested)}`)
      .then((r) => r.json() as Promise<{ ok: boolean; ws?: string; error?: string }>)
      .then((b) => (b.ok && b.ws ? setWs(b.ws) : setError(b.error ?? "cannot open workspace. Fix: restart the studio.")))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  if (error) return <p role="alert" className="p-6 text-destructive whitespace-pre-wrap">{error}</p>;
  if (ws === null) return <p role="status" className="p-6 text-muted-foreground">opening workspace…</p>;
  const dirOf = (slug: string): string => `${ws.replace(/\/+$/, "")}/${slug}`;
  return <WorkspaceContext.Provider value={{ ws, setWs, dirOf }}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): { ws: string; setWs: (ws: string) => void; dirOf: (slug: string) => string } {
  const v = useContext(WorkspaceContext);
  if (!v) throw new Error(`useWorkspace outside WorkspaceProvider. Fix: wrap the app in <WorkspaceProvider>.`);
  return v;
}
