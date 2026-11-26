import { defineConfig } from "vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: resolve(dir, "src/index.ts"),
        node: resolve(dir, "src/node.ts"),
        project: resolve(dir, "src/project.ts"),
        browser: resolve(dir, "src/browser.ts"),
      },
      formats: ["es"],
    },
    outDir: "dist",
    target: "node22",
    rollupOptions: {
      external: [/^node:/, /^@pixart\//, /^pngjs/],
    },
  },
});
