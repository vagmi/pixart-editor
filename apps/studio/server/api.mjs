// The studio's localhost JSON API as a connect-style middleware. Shared by
// the Vite dev plugin (vite.config.ts) and the prebuilt server (serve.mjs).
import {
  readLayerBytes, readProject, saveDoc, saveLayerPng, generateImage,
  workspace, character, readCharacterFile, enhance, createCharacter, addCandidate, pick, exportOut, updateEffects, animation, deleteAnimation,
} from "./handlers.mjs";

function send(res, code, body, type = "application/json") {
  const bytes = Buffer.from(body);
  res.statusCode = code;
  res.setHeader("content-type", type);
  res.setHeader("content-length", bytes.length);
  res.end(bytes);
}

const ok = (res, payload) => send(res, 200, JSON.stringify({ ok: true, ...payload }));
const err = (res, e) => send(res, 400, JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) }));

function readBody(req, limit = 50 * 1024 * 1024) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", (c) => {
      n += c.length;
      if (n > limit) reject(new Error(`body too large. Fix: keep layers <= 512x512.`));
      else chunks.push(c);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const json = async (req) => JSON.parse(await readBody(req));

/** @type {(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => Promise<void>} */
export async function apiMiddleware(req, res, next) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const q = (k) => url.searchParams.get(k) ?? "";
  const route = `${req.method} ${url.pathname}`;
  try {
    switch (route) {
      case "GET /api/health": return ok(res, {});
      case "GET /api/project": return ok(res, readProject(q("dir")));
      case "GET /api/layer": return send(res, 200, readLayerBytes(q("dir"), q("file")), "image/png");
      case "POST /api/save-layer": { const b = await json(req); return ok(res, { file: saveLayerPng(b.dir, b.name, b.width, b.height, b.rgbaB64) }); }
      case "POST /api/save-doc": { const b = await json(req); return ok(res, { docFile: saveDoc(b.dir, b.doc) }); }
      case "POST /api/generate": { const b = await json(req); return ok(res, await generateImage({ prompt: b.prompt, model: b.model })); }
      case "GET /api/workspace": return ok(res, workspace(q("ws")));
      case "GET /api/character": return ok(res, character(q("dir")));
      case "GET /api/file": {
        const f = readCharacterFile(q("dir"), q("file"));
        res.setHeader("cache-control", "no-store");
        return send(res, 200, f.bytes, f.type);
      }
      case "POST /api/enhance": { const b = await json(req); return ok(res, await enhance(b.spec)); }
      case "POST /api/create": { const b = await json(req); return ok(res, createCharacter(b.ws, b.spec, b.name, b.model)); }
      case "POST /api/candidate": { const b = await json(req); return ok(res, await addCandidate(b.dir)); }
      case "POST /api/pick": { const b = await json(req); return ok(res, pick(b.dir, b.index)); }
      case "POST /api/animation":
      case "POST /api/sequence": {
        const b = await json(req);
        return ok(res, await animation(b.dir, { template: b.template, frames: b.frames, name: b.name, fps: b.fps, loop: b.loop, end: b.end }));
      }
      case "POST /api/animation/remove": { const b = await json(req); return ok(res, deleteAnimation(b.dir, b.name)); }
      case "POST /api/effects": { const b = await json(req); return ok(res, updateEffects(b.dir, b.effects, b.color)); }
      case "POST /api/export": { const b = await json(req); return ok(res, exportOut(b.dir)); }
      default: return next();
    }
  } catch (e) {
    err(res, e);
  }
}
