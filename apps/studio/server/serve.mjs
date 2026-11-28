// Production studio server: static prebuilt UI (dist/studio) + the JSON API.
// Bundled to dist/studio-server.js by scripts/build-dist.mjs; started by
// `pixart studio` when the package is installed (no Vite/Tailwind needed).
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { apiMiddleware } from "./api.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".ico": "image/x-icon", ".woff2": "font/woff2" };

export function startStudio({ staticDir, port = 5174, host = "localhost" }) {
  const root = resolve(staticDir);
  const index = join(root, "index.html");
  if (!existsSync(index)) throw new Error(`studio UI missing at ${root}. Fix: reinstall pixart-editor (its prepare step builds dist/studio).`);
  const server = createServer((req, res) => {
    apiMiddleware(req, res, () => {
      const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
      let file = resolve(root, "." + normalize(path));
      if (file !== root && !file.startsWith(root + sep)) file = index;
      if (!existsSync(file) || statSync(file).isDirectory()) file = index; // SPA fallback
      const body = readFileSync(file);
      res.statusCode = 200;
      res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
      res.setHeader("content-length", body.length);
      res.end(body);
    });
  });
  return new Promise((ok, fail) => {
    server.once("error", fail);
    server.listen(Number(port), host, () => ok(server));
  });
}
