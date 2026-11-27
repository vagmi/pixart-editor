import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  readLayerBytes, readProject, saveDoc, saveLayerPng, generateImage,
  workspace, character, readCharacterFile, enhance, createCharacter, addCandidate, pick, exportOut, updateEffects, animation, deleteAnimation,
} from "./server/handlers.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const repo = resolve(root, "..", "..");

function send(res: ServerResponse, code: number, body: string | Uint8Array, type = "application/json"): void {
  const bytes = typeof body === "string" ? Buffer.from(body) : Buffer.from(body);
  res.statusCode = code;
  res.setHeader("content-type", type);
  res.setHeader("content-length", bytes.length);
  res.end(bytes);
}

function ok(res: ServerResponse, payload: Record<string, unknown>): void {
  send(res, 200, JSON.stringify({ ok: true, ...payload }));
}

function err(res: ServerResponse, e: unknown): void {
  const message = e instanceof Error ? e.message : String(e);
  send(res, 400, JSON.stringify({ ok: false, error: message }));
}

function readBody(req: IncomingMessage, limit = 50 * 1024 * 1024): Promise<string> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let n = 0;
    req.on("data", (c: Buffer) => {
      n += c.length;
      if (n > limit) reject(new Error(`body too large. Fix: keep layers <= 512x512.`));
      else chunks.push(c);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function studioApi(): { name: string; configureServer: (server: { middlewares: { use: (fn: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void } }) => void } {
  return {
    name: "pixart-studio-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        try {
          if (req.method === "GET" && url.pathname === "/api/health") {
            ok(res, {});
          } else if (req.method === "GET" && url.pathname === "/api/project") {
            ok(res, readProject(url.searchParams.get("dir") ?? ""));
          } else if (req.method === "GET" && url.pathname === "/api/layer") {
            const bytes = readLayerBytes(url.searchParams.get("dir") ?? "", url.searchParams.get("file") ?? "");
            send(res, 200, bytes, "image/png");
          } else if (req.method === "POST" && url.pathname === "/api/save-layer") {
            const body = JSON.parse(await readBody(req)) as { dir: string; name: string; width: number; height: number; rgbaB64: string };
            ok(res, { file: saveLayerPng(body.dir, body.name, body.width, body.height, body.rgbaB64) });
          } else if (req.method === "POST" && url.pathname === "/api/save-doc") {
            const body = JSON.parse(await readBody(req)) as { dir: string; doc: Parameters<typeof saveDoc>[1] };
            ok(res, { docFile: saveDoc(body.dir, body.doc) });
          } else if (req.method === "POST" && url.pathname === "/api/generate") {
            const body = JSON.parse(await readBody(req)) as { prompt: string; model?: string };
            ok(res, await generateImage({ prompt: body.prompt, model: body.model }));
          } else if (req.method === "GET" && url.pathname === "/api/workspace") {
            ok(res, workspace(url.searchParams.get("ws") ?? ""));
          } else if (req.method === "GET" && url.pathname === "/api/character") {
            ok(res, character(url.searchParams.get("dir") ?? ""));
          } else if (req.method === "GET" && url.pathname === "/api/file") {
            const f = readCharacterFile(url.searchParams.get("dir") ?? "", url.searchParams.get("file") ?? "");
            res.setHeader("cache-control", "no-store");
            send(res, 200, f.bytes, f.type);
          } else if (req.method === "POST" && url.pathname === "/api/enhance") {
            const body = JSON.parse(await readBody(req)) as { spec: unknown };
            ok(res, await enhance(body.spec));
          } else if (req.method === "POST" && url.pathname === "/api/create") {
            const body = JSON.parse(await readBody(req)) as { ws: string; spec: unknown; name?: string; model?: string };
            ok(res, createCharacter(body.ws, body.spec, body.name, body.model));
          } else if (req.method === "POST" && url.pathname === "/api/candidate") {
            const body = JSON.parse(await readBody(req)) as { dir: string };
            ok(res, await addCandidate(body.dir));
          } else if (req.method === "POST" && url.pathname === "/api/pick") {
            const body = JSON.parse(await readBody(req)) as { dir: string; index: number };
            ok(res, pick(body.dir, body.index));
          } else if (req.method === "POST" && (url.pathname === "/api/animation" || url.pathname === "/api/sequence")) {
            const body = JSON.parse(await readBody(req)) as { dir: string; template?: string; frames?: string[]; name?: string; fps?: number; loop?: boolean; end?: "hold" | "return" };
            ok(res, await animation(body.dir, { template: body.template, frames: body.frames, name: body.name, fps: body.fps, loop: body.loop, end: body.end }));
          } else if (req.method === "POST" && url.pathname === "/api/animation/remove") {
            const body = JSON.parse(await readBody(req)) as { dir: string; name: string };
            ok(res, deleteAnimation(body.dir, body.name));
          } else if (req.method === "POST" && url.pathname === "/api/effects") {
            const body = JSON.parse(await readBody(req)) as { dir: string; effects: string[]; color?: string };
            ok(res, updateEffects(body.dir, body.effects, body.color));
          } else if (req.method === "POST" && url.pathname === "/api/export") {
            const body = JSON.parse(await readBody(req)) as { dir: string };
            ok(res, exportOut(body.dir));
          } else {
            next();
          }
        } catch (e) {
          err(res, e);
        }
      });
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
