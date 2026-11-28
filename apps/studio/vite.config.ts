import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { apiMiddleware as ApiMiddleware } from "./server/api.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const repo = resolve(root, "..", "..");

// The JSON API lives in server/api.mjs so the prebuilt studio server
// (server/serve.mjs → dist/studio-server.js) serves exactly the same routes.
// Imported lazily: `vite build` (e.g. the package's prepare step on a fresh
// clone) must not need the workspace packages' dist/ to load this config.
function studioApi(): { name: string; configureServer: (server: { middlewares: { use: (fn: typeof ApiMiddleware) => void } }) => Promise<void> } {
  return {
    name: "pixart-studio-api",
    async configureServer(server) {
      // Opaque specifier so Vite's config bundler leaves it as a runtime import.
      const api = new URL("./server/api.mjs", import.meta.url).href;
      const { apiMiddleware } = (await import(/* @vite-ignore */ api)) as { apiMiddleware: typeof ApiMiddleware };
      server.middlewares.use(apiMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), studioApi()],
  root,
  server: { port: 5174, strictPort: false },
  resolve: {
    alias: [
      { find: /^@\//, replacement: `${resolve(root, "src")}/` },
      { find: /^@pixart\/core$/, replacement: resolve(repo, "packages/core/src/index.ts") },
      { find: /^@pixart\/io\/browser$/, replacement: resolve(repo, "packages/io/src/browser.ts") },
      { find: /^@pixart\/io$/, replacement: resolve(repo, "packages/io/src/index.ts") },
      { find: /^@pixart\/rig$/, replacement: resolve(repo, "packages/rig/src/index.ts") },
      { find: /^@pixart\/ai$/, replacement: resolve(repo, "packages/ai/src/index.ts") },
      { find: /^@pixart\/export$/, replacement: resolve(repo, "packages/export/src/index.ts") },
    ],
  },
});
