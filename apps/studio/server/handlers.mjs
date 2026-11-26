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
  const dir = resolveSpriteDir(rawDir);
  if (!doc || doc.version !== 1) fail(`bad doc. Fix: reload the project and retry.`);
  if (!Number.isInteger(doc.width) || !Number.isInteger(doc.height)) {
    fail(`bad dimensions. Fix: set integer width/height.`);
  }
  const docFile = findDocFile(dir);
  writeFileSync(docFile, JSON.stringify(doc, null, 2) + "\n");
  return basename(docFile);
}
