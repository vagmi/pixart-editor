import { CharacterPage } from "./pages/Character.js";
import { CreatePage } from "./pages/Create.js";
import { EditorPage } from "./pages/Editor.js";
import { GalleryPage } from "./pages/Gallery.js";
import { href, navigate, useRoute, useWorkspace } from "./router.js";

/**
 * Routes: #/ gallery · #/new create · #/c/<slug> character · #/c/<slug>/edit.
 * Legacy `?dir=<sprite-dir>` (and `pixart studio <sprite-dir>`) opens the
 * editor directly, as before.
 */
export function App() {
  const route = useRoute();
  const { dirOf } = useWorkspace();
  const legacyDir = new URLSearchParams(window.location.search).get("dir");

  if (legacyDir) return <EditorPage dir={legacyDir} title={legacyDir} />;

  switch (route.page) {
    case "new":
      return <CreatePage q={route.q} />;
    case "character":
      return <CharacterPage key={route.slug} slug={route.slug} q={route.q} />;
    case "edit":
      return (
        <EditorPage
          dir={dirOf(route.slug)}
          title={route.slug}
          onBack={() => navigate(href({ page: "character", slug: route.slug }))}
        />
      );
    default:
      return <GalleryPage />;
  }
}
