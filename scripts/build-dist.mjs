// Builds the consumable package at <repo>/dist — what `npm install
// github:vagmi/pixart-editor` ships (runs from `prepare`).
//   dist/<entry>.js      one self-contained ESM bundle per public subpath
//                        (@pixart/* inlined; only node:* and pngjs external)
//   dist/<entry>.d.ts    types (re-exporting dist/types/**)
//   dist/studio/         prebuilt studio UI
//   dist/studio-server.js  node server for it (`pixart studio`)
import { build } from "vite";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(repo, "dist");
const only = process.argv.slice(2); // e.g. `lib` or `studio`
const want = (s) => only.length === 0 || only.includes(s);

// public subpath → source file (also the @pixart/* alias table)
export const ENTRIES = {
  "core": "packages/core/src/index.ts",
  "rig": "packages/rig/src/index.ts",
  "io": "packages/io/src/index.ts",
  "io/node": "packages/io/src/node.ts",
  "io/project": "packages/io/src/project.ts",
  "io/browser": "packages/io/src/browser.ts",
  "export": "packages/export/src/index.ts",
  "export/node": "packages/export/src/node.ts",
  "ai": "packages/ai/src/index.ts",
  "ai/node": "packages/ai/src/node.ts",
  "ai/workspace": "packages/ai/src/workspace.ts",
};

// Longest first so "@pixart/io/node" wins over "@pixart/io".
const alias = Object.entries(ENTRIES)
  .sort((a, b) => b[0].length - a[0].length)
  .map(([k, src]) => ({ find: new RegExp(`^@pixart/${k}$`), replacement: join(repo, src) }));

const nodeExternal = [/^node:/, "pngjs"];

if (want("lib")) {
  rmSync(dist, { recursive: true, force: true });
  await build({
    configFile: false,
    logLevel: "warn",
    resolve: { alias },
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: "node22",
      minify: false,
      lib: { entry: Object.fromEntries(Object.entries(ENTRIES).map(([k, v]) => [k, join(repo, v)])), formats: ["es"] },
      rollupOptions: { external: nodeExternal, output: { chunkFileNames: "chunks/[name]-[hash].js" } },
    },
  });

  // Types: one tsc pass over every package, then point @pixart/* at the
  // emitted siblings so consumers never need the workspace packages.
  const types = join(dist, "types");
  const paths = Object.fromEntries(Object.entries(ENTRIES).map(([k, v]) => [`@pixart/${k}`, [`./${v}`]]));
  const tsconfig = join(repo, "tsconfig.dist.json");
  writeFileSync(tsconfig, JSON.stringify({
    extends: "./tsconfig.base.json",
    compilerOptions: { rootDir: "packages", outDir: "dist/types", paths, sourceMap: false, declarationMap: false },
    include: ["packages/*/src"],
  }, null, 2));
  try {
    execFileSync(process.execPath, [join(repo, "node_modules/typescript/bin/tsc"), "-p", tsconfig], { cwd: repo, stdio: "inherit" });
  } finally {
    rmSync(tsconfig, { force: true });
  }
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  for (const f of walk(types).filter((f) => f.endsWith(".d.ts"))) {
    const src = readFileSync(f, "utf8").replace(/(["'])@pixart\/([a-z]+(?:\/[a-z]+)?)\1/g, (m, q, k) => {
      if (!ENTRIES[k]) return m;
      const target = join(types, ENTRIES[k].replace(/^packages\//, "").replace(/\.ts$/, ".js"));
      let rel = relative(dirname(f), target);
      if (!rel.startsWith(".")) rel = "./" + rel;
      return q + rel + q;
    });
    writeFileSync(f, src);
  }
  for (const [k, v] of Object.entries(ENTRIES)) {
    const out = join(dist, `${k}.d.ts`);
    mkdirSync(dirname(out), { recursive: true });
    let rel = relative(dirname(out), join(types, v.replace(/^packages\//, "").replace(/\.ts$/, ".js")));
    if (!rel.startsWith(".")) rel = "./" + rel;
    writeFileSync(out, `export * from ${JSON.stringify(rel)};\n`);
  }
}

if (want("studio")) {
  const studio = join(repo, "apps/studio");
  // UI: the studio's own vite config (aliases @pixart/* → sources already).
  await build({ configFile: join(studio, "vite.config.ts"), root: studio, logLevel: "warn", build: { outDir: join(dist, "studio"), emptyOutDir: true } });
  // Server: API handlers + static files, one node bundle.
  await build({
    configFile: false,
    logLevel: "warn",
    resolve: { alias },
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: "node22",
      minify: false,
      ssr: true,
      rollupOptions: { input: { "studio-server": join(studio, "server/serve.mjs") }, external: nodeExternal, output: { format: "es", entryFileNames: "[name].js", chunkFileNames: "chunks/[name]-[hash].js" } },
    },
  });
}

if (!existsSync(join(dist, "ai/workspace.js")) && want("lib")) throw new Error("build-dist: dist/ai/workspace.js missing");
console.log(`build-dist: ${relative(process.cwd(), dist) || "."} ready (${only.join(",") || "lib,studio"})`);
