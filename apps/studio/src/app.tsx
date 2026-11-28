import { ProjectShell } from "./components/ProjectSidebar.js";
import { CreatePage } from "./pages/Create.js";
import { EditorPage } from "./pages/Editor.js";
import { GalleryPage } from "./pages/Gallery.js";
import { ScenePage } from "./pages/Scene.js";
import { href, navigate, useRoute, useWorkspace } from "./router.js";

/**
 * Project studio. Left bar = the project's characters/assets (every screen
 * except creation). Routes: #/ project home · #/new create (full screen) ·
 * #/c/<slug>?anim= character scene · #/c/<slug>/edit?anim= pixel editor.
 * Legacy `?dir=<sprite-dir>` opens the editor directly, as before.
 */
export function App() {
  const route = useRoute();
  const { dirOf } = useWorkspace();
  const legacyDir = new URLSearchParams(window.location.search).get("dir");

  if (legacyDir) return <div className="h-screen flex flex-col"><EditorPage dir={legacyDir} title={legacyDir} /></div>;

  switch (route.page) {
    case "new":
      return <CreatePage q={route.q} />;
    case "character":
      return (
        <ProjectShell activeSlug={route.slug}>
          <ScenePage key={route.slug} slug={route.slug} q={route.q} />
        </ProjectShell>
      );
    case "edit": {
      const anim = route.q.get("anim");
      const toScene = (): void => navigate(href({ page: "character", slug: route.slug, q: anim ? { anim } : {} }));
      return (
        <ProjectShell activeSlug={route.slug}>
          <EditorPage
            dir={dirOf(route.slug)} title={route.slug} anim={anim} onBack={toScene}
            onAnim={(name) => navigate(href({ page: "edit", slug: route.slug, q: name ? { anim: name } : {} }), true)}
          />
        </ProjectShell>
      );
    }
    default:
      return (
        <ProjectShell>
          <div className="flex-1 overflow-y-auto"><GalleryPage /></div>
        </ProjectShell>
      );
  }
}
