// Shared localhost file handlers for the studio. Imported by the Vite dev
// plugin (vite.config.ts) and later by server.mjs for `vite preview` prod.
// Localhost-only: callers pass absolute or cwd-relative sprite dirs; every
// path is normalized and confined to <dir> (doc + layers/*.png only).
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, normalize, resolve, sep } from "node:path";
import { PNG } from "pngjs";

function fail(msg) {
  throw new Error(msg);
}

export function resolveSpriteDir(raw) {
  if (!raw || typeof raw !== "string") fail(`missing dir. Fix: pass ?dir=<sprite-dir> in the URL.`);
  const dir = resolve(normalize(raw));
  let st;
  try {
    st = statSync(dir);
  } catch {
    fail(`not a directory: ${dir}. Fix: run \`node bin/pixart.js init <dir>\` first.`);
  }
  if (!st.isDirectory()) fail(`not a directory: ${dir}. Fix: pass a sprite dir holding sprite.pixart.json.`);
  return dir;
}

/** Like resolveSpriteDir but creates the dir (new-sprite flow). */
export function ensureSpriteDir(raw) {
  if (!raw || typeof raw !== "string") fail(`missing dir. Fix: pass a sprite dir path.`);
  const dir = resolve(normalize(raw));
  mkdirSync(dir, { recursive: true });
  return dir;
}

function confine(dir, file) {
  const p = resolve(dir, normalize(file));
  if (p !== dir && !p.startsWith(dir + sep)) fail(`path escapes project: ${file}. Fix: stay inside ${dir}.`);
  return p;
}

export function findDocFile(dir) {
  const direct = join(dir, "sprite.pixart.json");
  if (existsSync(direct)) return direct;
  const hits = readdirSync(dir).filter((f) => f.endsWith(".pixart.json"));
  if (hits.length === 0) fail(`no *.pixart.json in ${dir}. Fix: run \`node bin/pixart.js init <dir>\`.`);
  return join(dir, hits.sort()[0]);
}

export function readProject(rawDir) {
  const dir = resolveSpriteDir(rawDir);
  const docFile = findDocFile(dir);
  let doc;
  try {
    doc = JSON.parse(readFileSync(docFile, "utf8"));
  } catch {
    fail(`cannot read ${docFile}. Fix: run \`node bin/pixart.js init <dir>\` to scaffold a project.`);
  }
  if (doc.version !== 1) fail(`unsupported version ${doc.version}. Fix: upgrade pixart-editor.`);
  return { dir, docFile: basename(docFile), doc };
}

export function readLayerBytes(rawDir, rawFile) {
  const dir = resolveSpriteDir(rawDir);
  if (!rawFile || typeof rawFile !== "string" || !rawFile.endsWith(".png")) {
    fail(`bad layer file: ${rawFile}. Fix: request layers/<name>.png.`);
  }
  const p = confine(dir, rawFile);
  if (!p.startsWith(join(dir, "layers") + sep)) fail(`not a layer: ${rawFile}. Fix: request layers/<name>.png.`);
  try {
    return new Uint8Array(readFileSync(p));
  } catch {
    fail(`cannot decode ${rawFile}. Fix: re-export the layer; do not hand-edit layer PNGs.`);
  }
}

export function saveLayerPng(rawDir, name, width, height, rgbaB64) {
  const dir = resolveSpriteDir(rawDir);
  if (!/^[A-Za-z0-9_-]+$/.test(name ?? "")) fail(`bad layer name: ${name}. Fix: use letters, digits, - or _.`);
  const rgba = new Uint8ClampedArray(Buffer.from(rgbaB64 ?? "", "base64"));
  if (rgba.length !== width * height * 4) fail(`rgba length mismatch. Fix: pass width*height*4 bytes.`);
  const png = new PNG({ width, height });
  Buffer.from(rgba).copy(png.data);
  const file = `layers/${name}.png`;
  mkdirSync(join(dir, "layers"), { recursive: true });
  writeFileSync(confine(dir, file), PNG.sync.write(png));
  return file;
}

export function saveDoc(rawDir, doc) {
  const dir = ensureSpriteDir(rawDir);
  if (!doc || doc.version !== 1) fail(`bad doc. Fix: reload the project and retry.`);
  if (!Number.isInteger(doc.width) || !Number.isInteger(doc.height)) {
    fail(`bad dimensions. Fix: set integer width/height.`);
  }
  let docFile;
  try {
    docFile = findDocFile(dir);
  } catch {
    docFile = join(dir, "sprite.pixart.json");
  }
  writeFileSync(docFile, JSON.stringify(doc, null, 2) + "\n");
  return basename(docFile);
}

const MODEL_IDS = {
  "nano-banana": "gemini-2.5-flash-image",
  "nano-banana-pro": "gemini-3-pro-image",
};

/**
 * Generate an image via the Gemini generateContent API (Nano Banana).
 * Server-side only: the key never reaches the browser. Returns PNG bytes
 * (base64) + dimensions; pixelize/segment run client-side on the result.
 */
export async function generateImage({ prompt, model = "nano-banana" }, opts = {}) {
  if (!prompt || typeof prompt !== "string" || !prompt.trim()) {
    fail(`missing prompt. Fix: describe the sprite to generate.`);
  }
  const apiKey = opts.apiKey ?? process.env["GEMINI_API_KEY"];
  if (!apiKey) fail(`missing API key. Fix: set GEMINI_API_KEY.`);
  const modelId = MODEL_IDS[model] ?? model;
  const url =
    opts.endpoint ??
    process.env["GEMINI_ENDPOINT"] ??
    `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent`;
  const fetchFn = opts.fetchFn ?? fetch;
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "1:1" },
      },
    }),
  });
  if (!res.ok) fail(`provider ${res.status}. Fix: check key/quota, or retry with a simpler prompt.`);
  const data = await res.json();
  if (data.error) fail(`provider error: ${data.error.message ?? "unknown"}. Fix: simplify the prompt and retry.`);
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const img = parts.find((p) => p.inlineData?.data)?.inlineData;
  if (!img?.data) fail(`no image in response. Fix: prompt must ask for an image (e.g. "game sprite of ...").`);
  const bytes = Buffer.from(img.data, "base64");
  let png;
  try {
    png = PNG.sync.read(bytes);
  } catch {
    fail(`provider returned a bad image. Fix: retry the request.`);
  }
  return { pngB64: bytes.toString("base64"), width: png.width, height: png.height };
}

// --- Workspace (gallery → create → candidates → pick) ----------------------
// Same tree as `pixart create/pick/export` (shared @pixart/ai/workspace).
import {
  exportCharacter, generateCandidates, listCharacters, makeAnimation, pickCandidate, removeAnimation, readMeta, saveCandidates, setEffects, startCharacter,
} from "@pixart/ai/workspace";
import { detectText, enhanceSpec, makeNanoBananaProvider } from "@pixart/ai/node";
import { encodePNGNode } from "@pixart/io/node";

export function resolveWorkspace(raw) {
  const ws = resolve(normalize(raw || process.env["PIXART_WORKSPACE"] || "assets"));
  mkdirSync(ws, { recursive: true });
  return ws;
}

export function workspace(rawWs) {
  const ws = resolveWorkspace(rawWs);
  return { ws, characters: listCharacters(ws) };
}

export function character(rawDir) {
  const dir = resolveSpriteDir(rawDir);
  const meta = readMeta(dir);
  let doc = null;
  try {
    doc = existsSync(join(dir, "sprite.pixart.json")) ? JSON.parse(readFileSync(join(dir, "sprite.pixart.json"), "utf8")) : null;
  } catch {
    doc = null;
  }
  const outFiles = existsSync(join(dir, "out")) ? readdirSync(join(dir, "out")).sort() : [];
  return { dir, meta, doc, outFiles };
}

const FILE_TYPES = { ".png": "image/png", ".gif": "image/gif", ".json": "application/json", ".js": "text/javascript" };

/** Read-only file access inside a character dir: layers/, candidates/, out/. */
export function readCharacterFile(rawDir, rawFile) {
  const dir = resolveSpriteDir(rawDir);
  const ext = (rawFile ?? "").slice((rawFile ?? "").lastIndexOf("."));
  const type = FILE_TYPES[ext];
  if (!type) fail(`unsupported file: ${rawFile}. Fix: request a .png, .gif, .json or .js.`);
  const p = confine(dir, rawFile);
  if (!["layers", "candidates", "out"].some((d) => p.startsWith(join(dir, d) + sep))) {
    fail(`not a character file: ${rawFile}. Fix: request layers/, candidates/ or out/ files.`);
  }
  try {
    return { bytes: new Uint8Array(readFileSync(p)), type };
  } catch {
    fail(`missing ${rawFile}. Fix: re-run export or pick a candidate.`);
  }
}

export async function enhance(rawSpec) {
  return { spec: await enhanceSpec(rawSpec) };
}

export function createCharacter(rawWs, spec, name, model) {
  const ws = resolveWorkspace(rawWs);
  const { slug, dir, meta } = startCharacter(ws, spec, { name, model });
  return { slug, dir, prompt: meta.prompt, spec: meta.spec };
}

/** Generate ONE candidate and append it. The studio fires N of these in
 * parallel so tiles fill in as each finishes. */
export async function addCandidate(rawDir) {
  const dir = resolveSpriteDir(rawDir);
  const meta = readMeta(dir);
  if (!meta) fail(`no character.json in ${dir}. Fix: create the character first.`);
  // Cut scenes must be text-free: vision-check, regenerate once, else flag.
  const checkText = meta.spec.kind === "scene" ? (img) => detectText(encodePNGNode(img.width, img.height, img.rgba)) : undefined;
  const { images, flags } = await generateCandidates(makeNanoBananaProvider({ model: meta.model ?? "nano-banana" }), meta.spec, 1, { checkText });
  const [file] = saveCandidates(dir, images, flags);
  return { file, flags: flags[0] ?? [] };
}

export function pick(rawDir, index) {
  const dir = resolveSpriteDir(rawDir);
  const { built, exported } = pickCandidate(dir, Number(index));
  return { layers: built.layers.map((l) => l.name), anims: Object.keys(built.anims), warnings: built.warnings, exported };
}

export function exportOut(rawDir) {
  return { exported: exportCharacter(resolveSpriteDir(rawDir)) };
}

export function updateEffects(rawDir, effects, color) {
  return setEffects(resolveSpriteDir(rawDir), effects, color);
}

/** Add or regenerate ONE named animation (others are kept). */
export async function animation(rawDir, opts) {
  const dir = resolveSpriteDir(rawDir);
  const meta = readMeta(dir);
  return makeAnimation(dir, makeNanoBananaProvider({ model: meta?.model ?? "nano-banana" }), opts ?? {});
}

export function deleteAnimation(rawDir, name) {
  return removeAnimation(resolveSpriteDir(rawDir), name);
}
