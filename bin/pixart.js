#!/usr/bin/env node
// `pixart <command>` (npx pixart …) — local CLI. Every command supports --json.
// Failures print a `Fix:` line, HyperFrames-CLI style.
// Library code is loaded via the package's own exports ("pixart-editor/…" →
// dist/), so the CLI behaves the same in the repo and when installed.
import * as __fs from "node:fs";
import { existsSync as __exists } from "node:fs";
import { fileURLToPath as __path } from "node:url";

const PKG_ROOT = __path(new URL("..", import.meta.url));
const DIST_READY = __exists(new URL("../dist/ai/workspace.js", import.meta.url));

const args = process.argv.slice(2);
const asJson = args.includes("--json");

function out(obj, text) {
  if (asJson) console.log(JSON.stringify(obj));
  else console.log(text);
}

function help() {
  out(
    { ok: true, commands: ["init", "create", "pick", "export", "effects", "animate", "sequence", "check", "studio", "skills", "version"] },
    `pixart — local pixel-art toolkit (npx pixart …)

  init [workspace]                 set up a game project: ./assets workspace + agent
                                   skills in .claude/skills (--no-skills, --force)
  create <workspace> --kind humanoid|quadruped|monster|item|obstacle|scene --subject <preset|text>
         [--details "red cape"] [--size 64] [--style chunky16|nes8|gba|hd]
         [--proportions default|chibi|heroic] [--name N] [-n 4] [--pick I]
         [--spec spec.json] [--prompt "override"] [--model nano-banana]
         [--effects glow,float] [--color "#ffd479"] [--animations attack,defeat] [--no-enhance]
         [--aspect 16:9|1:1|9:16]  (scene: --size = long side, e.g. 320 → 320x180;
                                   candidates are checked for text and regenerated once)
                                   generate candidates (no prompt writing needed;
                                   appearance is enriched by gemini-3.5-flash-lite)
  animate <asset-dir> <attack|taunt|hurt|defeat|jump|cast|explode|break|collect|activate>
          [--fps 8] [--loop] [--hold|--return]   add/regenerate ONE animation (others kept)
  animate <asset-dir> --name wave --frames "raises a hand|waves it side to side" [--return]
  animate <asset-dir> --remove <name> | --list
                                   (alias: sequence) frames are edits of the picked image
  effects <asset-dir> <list> [--color "#hex"]
                                   set runtime Phaser effects (glow, glow-pulse, hit-flash,
                                   rainbow, float, spin, coin-flip, pulse; "none" clears)
  pick <character-dir> <i>         build candidate i: layers + rig + anims + out/
  export <character-dir>           re-bake out/ (gif, sheets) after edits
  studio [workspace|sprite-dir] [--port N] [--dev]  open the local studio (default ./assets)
  skills install [dir]             copy agent skills to dir (default .claude/skills; --force)
  skills list                      list bundled skills
  check [workspace]                every asset picked + exported? (default ./assets)
  --help                           this help
`,
  );
}

if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  help();
  process.exit(0);
}

const [cmd, ...rest] = args.filter((a) => a !== "--json");

function flag(name, fallback) {
  const i = rest.indexOf(name);
  return i === -1 ? fallback : rest[i + 1];
}

function fail(msg) {
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
  else console.error(msg);
  process.exit(1);
}

// --- skills -----------------------------------------------------------------
function resolveSkillsSrc() {
  return __path(new URL("../skills", import.meta.url));
}
function skillNames() {
  const { readdirSync } = __fs;
  const src = resolveSkillsSrc();
  return readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory() && __exists(`${src}/${d.name}/SKILL.md`)).map((d) => d.name).sort();
}
/** Copy skills/<name>/ → <dir>/<name>/. Skips existing unless force. */
function installSkills(dir, force = false) {
  const { cpSync, mkdirSync } = __fs;
  mkdirSync(dir, { recursive: true });
  const done = [];
  for (const name of skillNames()) {
    const dest = `${dir}/${name}`;
    if (__exists(dest) && !force) continue;
    cpSync(`${resolveSkillsSrc()}/${name}`, dest, { recursive: true, force: true });
    done.push(name);
  }
  return done;
}
const existsSync = __exists;

const NEEDS_LIB = ["create", "animate", "sequence", "effects", "pick", "export"];
if (NEEDS_LIB.includes(cmd) && !DIST_READY) {
  fail(`pixart-editor is not built (dist/ missing at ${PKG_ROOT}). Fix: in a repo checkout run \`npm install && npm run build:dist\`; when installed from GitHub, reinstall (\`npm install github:vagmi/pixart-editor\`) so its prepare step runs.`);
}

if (cmd === "create") {
  const ws = rest[0];
  if (!ws || ws.startsWith("-")) fail(`missing workspace. Fix: \`pixart create ./assets --kind quadruped --subject pug\`.`);
  // Reject anything we don't understand — silently defaulting (e.g. a
  // quoted "--kind item --subject orb" arriving as ONE arg) makes dogs.
  const VALUED = ["--kind", "--subject", "--details", "--size", "--style", "--proportions", "--name", "-n", "--pick", "--spec", "--prompt", "--model", "--effects", "--color", "--sequence", "--animations", "--aspect"];
  const BOOL = ["--no-enhance"];
  for (let i = 1; i < rest.length; i++) {
    const a = rest[i];
    if (VALUED.includes(a)) { i++; continue; }
    if (BOOL.includes(a)) continue;
    fail(`unexpected argument: ${JSON.stringify(a)}. Fix: pass flags separately, e.g. --kind item --subject orb (known: ${[...VALUED, ...BOOL].join(" ")}).`);
  }
  // Validate cheap things BEFORE any paid generation or disk writes.
  const animList = [flag("--animations"), flag("--sequence")].filter(Boolean).join(",").split(",").map((a) => a.trim()).filter(Boolean);
  if (animList.length && flag("--pick") === undefined) fail(`--animations needs --pick. Fix: add --pick 0 (frames are edits of the picked image).`);
  if (animList.length) {
    const { SEQUENCE_TEMPLATES } = await import("pixart-editor/ai");
    const bad = animList.filter((a) => !SEQUENCE_TEMPLATES.some((t) => t.id === a));
    if (bad.length) fail(`unknown animation: ${bad.join(", ")}. Fix: use ${SEQUENCE_TEMPLATES.map((t) => t.id).join(", ")}.`);
  }
  const { readFileSync } = await import("node:fs");
  const { startCharacter, generateCandidates, saveCandidates, pickCandidate } = await import("pixart-editor/ai/workspace");
  const { makeNanoBananaProvider, enhanceSpec, detectText } = await import("pixart-editor/ai/node");
  const { encodePNGNode } = await import("pixart-editor/io/node");
  try {
    const fromFile = flag("--spec") ? JSON.parse(readFileSync(flag("--spec"), "utf8")) : {};
    const size = flag("--size");
    const raw = {
      ...fromFile,
      ...Object.fromEntries(Object.entries({
        kind: flag("--kind"), subject: flag("--subject"), details: flag("--details"),
        size: size === undefined ? undefined : Number(size), style: flag("--style"),
        proportions: flag("--proportions"), promptOverride: flag("--prompt"),
        effects: flag("--effects") === undefined ? undefined : flag("--effects") === "none" ? [] : flag("--effects").split(","),
        effectColor: flag("--color"),
        aspect: flag("--aspect"),
      }).filter(([, v]) => v !== undefined)),
    };
    const model = flag("--model", "nano-banana");
    const n = Math.max(1, Math.min(8, Number(flag("-n", "1"))));
    const warnings = [];
    let spec = raw;
    if (!rest.includes("--no-enhance") && !raw.promptOverride && !raw.description) {
      try {
        spec = await enhanceSpec(raw);
        if (!asJson) console.error(`enhanced: ${spec.description}`);
      } catch (e) {
        warnings.push(`enhance skipped: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const { dir, slug, meta } = startCharacter(ws, spec, { name: flag("--name"), model });
    if (!asJson) console.error(`[${slug}] generating ${n} candidate(s): ${meta.prompt}`);
    const checkText = meta.spec.kind === "scene" ? (img) => detectText(encodePNGNode(img.width, img.height, img.rgba)) : undefined;
    const { images, errors: genErrors, flags } = await generateCandidates(makeNanoBananaProvider({ model }), meta.spec, n, { checkText });
    const errors = [...warnings, ...genErrors, ...flags.flatMap((f, i) => (f.includes("text") ? [`candidate ${i} still contains text after a retry — prefer another`] : []))];
    const candidates = saveCandidates(dir, images, flags);
    const pickArg = flag("--pick");
    const picked = pickArg === undefined ? null : pickCandidate(dir, Number(pickArg));
    const animations = [];
    if (animList.length) {
      const { makeAnimation } = await import("pixart-editor/ai/workspace");
      // Sequential: each one may grow the shared canvas.
      for (const a of animList) {
        if (!asJson) console.error(`[${slug}] generating ${a} frames…`);
        const r = await makeAnimation(dir, makeNanoBananaProvider({ model }), { template: a });
        animations.push({ name: r.name, frames: r.frames });
        picked.exported = r.exported;
      }
    }
    out(
      { ok: true, dir, slug, prompt: meta.prompt, description: meta.spec.description ?? null, candidates, errors, picked: picked ? { exported: picked.exported, warnings: picked.built.warnings } : null, animations },
      `created ${dir}\n${candidates.map((c) => "  " + c).join("\n")}${errors.length ? `\nwarnings: ${errors.join("; ")}` : ""}\n` +
        (picked ? `picked ${pickArg}: ${picked.exported.join(", ")}${picked.built.warnings.length ? `\n${picked.built.warnings.join("\n")}` : ""}` : `Fix: n/a — view the PNGs, then \`pixart pick ${dir} <i>\`.`),
    );
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
} else if (cmd === "animate" || cmd === "sequence") {
  const dir = rest[0];
  const template = rest[1] && !rest[1].startsWith("--") ? rest[1] : undefined;
  if (!dir) fail(`usage. Fix: \`pixart animate ./assets/slime attack\` (or --list, --remove <name>, --frames "a|b").`);
  const ws = await import("pixart-editor/ai/workspace");
  try {
    if (rest.includes("--list")) {
      const meta = ws.readMeta(dir);
      const doc = JSON.parse((await import("node:fs")).readFileSync(`${dir}/sprite.pixart.json`, "utf8"));
      const list = Object.entries(doc.flipbooks ?? {}).map(([name, f]) => ({ name, frames: f.frames.length, fps: f.fps, loop: f.loop, end: f.end ?? "hold", template: meta?.animations?.[name]?.template ?? null }));
      const clips = Object.keys(doc.anims ?? {});
      out({ ok: true, dir, animations: list, rigClips: clips }, [...list.map((a) => `  ${a.name}: ${a.frames} frames @ ${a.fps}fps, ${a.loop ? "loop" : a.end}`), ...(clips.length ? [`  rig clips: ${clips.join(", ")}`] : [])].join("\n") || "  (none)");
    } else if (flag("--remove")) {
      const r = ws.removeAnimation(dir, flag("--remove"));
      out({ ok: true, dir, ...r }, `removed ${r.removed}; remaining: ${r.remaining.join(", ") || "(none)"}`);
    } else {
      const frames = flag("--frames");
      if (!template && !frames) fail(`usage. Fix: \`pixart animate ${dir} attack\` or --name wave --frames "raise hand|wave".`);
      const { makeNanoBananaProvider } = await import("pixart-editor/ai/node");
      const fps = flag("--fps");
      const end = rest.includes("--hold") ? "hold" : rest.includes("--return") ? "return" : undefined;
      const r = await ws.makeAnimation(dir, makeNanoBananaProvider({ model: flag("--model", "nano-banana") }), {
        template, frames: frames ? frames.split("|") : undefined, name: flag("--name"),
        fps: fps === undefined ? undefined : Number(fps), loop: rest.includes("--loop") ? true : undefined, end,
      });
      out({ ok: true, dir, ...r }, `${r.name}: ${r.frames.length} frames (${r.frames.join(", ")}) @ ${r.width}x${r.height}\n${r.exported.filter((f) => f.includes(r.name) || f.includes("phaser")).map((f) => "  " + f).join("\n")}`);
    }
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
} else if (cmd === "effects") {
  const [dir, list] = rest;
  if (!dir || list === undefined) fail(`usage. Fix: \`pixart effects ./assets/orb glow-pulse,float --color "#7df9ff"\` (or "none").`);
  const { setEffects } = await import("pixart-editor/ai/workspace");
  try {
    const r = setEffects(dir, list === "none" ? [] : list, flag("--color"));
    out({ ok: true, dir, ...r }, `effects: ${r.effects.join(", ") || "(none)"} · color ${r.color}\n${r.exported.filter((f) => f.includes("phaser")).map((f) => "  " + f).join("\n")}`);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
} else if (cmd === "pick" || cmd === "export") {
  const dir = rest[0];
  if (!dir) fail(`missing character dir. Fix: \`pixart ${cmd} ./assets/pug${cmd === "pick" ? " 0" : ""}\`.`);
  const { pickCandidate, exportCharacter } = await import("pixart-editor/ai/workspace");
  try {
    if (cmd === "pick") {
      const i = Number(rest[1] ?? NaN);
      if (!Number.isInteger(i)) fail(`missing candidate index. Fix: \`pixart pick ${dir} 0\`.`);
      const { built, exported } = pickCandidate(dir, i);
      out({ ok: true, dir, layers: built.layers.map((l) => l.name), anims: Object.keys(built.anims), exported, warnings: built.warnings },
        `built ${dir}: layers ${built.layers.map((l) => l.name).join(", ")}; anims ${Object.keys(built.anims).join(", ")}\n${exported.map((f) => "  " + f).join("\n")}${built.warnings.length ? "\n" + built.warnings.join("\n") : ""}`);
    } else {
      const exported = exportCharacter(dir);
      out({ ok: true, dir, exported }, exported.map((f) => "  " + f).join("\n"));
    }
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
} else if (cmd === "version") {
  const { version } = JSON.parse(__fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  out({ ok: true, version }, version);
} else if (cmd === "init") {
  // Game-project setup: asset workspace + agent skills. Idempotent.
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { join, resolve } = await import("node:path");
  const ws = rest.find((a) => !a.startsWith("--")) ?? "assets";
  mkdirSync(ws, { recursive: true });
  const cfg = join(ws, "pixart.config.json");
  if (!existsSync(cfg)) writeFileSync(cfg, JSON.stringify({ version: 1 }, null, 2) + "\n");
  const installed = rest.includes("--no-skills") ? [] : installSkills(resolve(".claude", "skills"), rest.includes("--force"));
  out({ ok: true, workspace: ws, skills: installed },
    `workspace ${ws}/ ready${installed.length ? `\nskills → .claude/skills/: ${installed.join(", ")}` : ""}\n` +
    `Fix: n/a — next: \`npx pixart create ${ws} --kind humanoid --subject knight --size 48 -n 4\`, then import ${ws}/<slug>/out/phaser.js from your game.`);
} else if (cmd === "skills") {
  // `pixart skills install [dir]` copies the agent skills into a project
  // (default .claude/skills) so Claude Code / other agents discover them.
  const { resolve } = await import("node:path");
  const sub = rest[0] ?? "list";
  if (sub === "install") {
    const dir = resolve(rest[1] && !rest[1].startsWith("--") ? rest[1] : ".claude/skills");
    const installed = installSkills(dir, rest.includes("--force"));
    out({ ok: true, dir, installed }, `installed ${installed.length} skill(s) → ${dir}\n${installed.map((n) => "  " + n).join("\n")}`);
  } else if (sub === "list") {
    const names = skillNames();
    out({ ok: true, skills: names, source: resolveSkillsSrc() }, names.map((n) => "  " + n).join("\n"));
  } else fail(`unknown skills subcommand: ${sub}. Fix: \`pixart skills install\` or \`pixart skills list\`.`);
} else if (cmd === "check") {
  const { readdirSync, statSync } = await import("node:fs");
  const ws = rest.find((a) => !a.startsWith("--")) ?? "assets";
  if (!existsSync(ws)) fail(`no workspace at ${ws}. Fix: run \`npx pixart init\` (creates ./assets + installs skills).`);
  const problems = [];
  const assets = [];
  for (const slug of readdirSync(ws)) {
    const dir = `${ws}/${slug}`;
    if (!statSync(dir).isDirectory() || !existsSync(`${dir}/character.json`)) continue;
    const picked = existsSync(`${dir}/out/phaser.js`);
    assets.push({ slug, picked });
    if (!picked) problems.push(`${slug}: no out/ yet. Fix: look at ${dir}/candidates/*.png then \`npx pixart pick ${dir} <i>\`.`);
    else if (!existsSync(`${dir}/out/phaser.d.ts`)) problems.push(`${slug}: out/ predates phaser.d.ts. Fix: \`npx pixart export ${dir}\`.`);
  }
  out({ ok: problems.length === 0, workspace: ws, assets, problems }, problems.length ? problems.join("\n") : `ok — ${assets.length} asset(s) in ${ws}`);
  if (problems.length) process.exit(1);
} else if (cmd === "studio") {
  const { mkdirSync, readdirSync } = await import("node:fs");
  const { resolve, dirname, join } = await import("node:path");
  const portFlag = rest.indexOf("--port");
  const portValue = portFlag === -1 ? undefined : rest[portFlag + 1];
  const port = portValue ?? "5174";
  const rawDir = rest.find((a) => !a.startsWith("--") && a !== portValue) ?? "assets";
  const dir = resolve(rawDir);
  mkdirSync(dir, { recursive: true });
  // A sprite dir opens the editor directly; anything else is a workspace.
  const isSprite = readdirSync(dir).some((f) => f.endsWith(".pixart.json"));
  process.env.PIXART_WORKSPACE = isSprite ? dirname(dir) : dir;
  const url = `http://localhost:${port}/?${isSprite ? "dir" : "ws"}=${encodeURIComponent(dir)}`;
  const devStudio = join(PKG_ROOT, "apps", "studio", "vite.config.ts");
  const prebuilt = join(PKG_ROOT, "dist", "studio-server.js");
  if (rest.includes("--dev") || !existsSync(prebuilt)) {
    // Repo checkout: live-reloading Vite dev server on the sources.
    if (!existsSync(devStudio)) fail(`studio not built. Fix: reinstall pixart-editor (prepare builds dist/studio) or run \`npm run build:dist\` in the repo.`);
    const { spawn } = await import("node:child_process");
    out({ ok: true, url, dir, mode: "dev" }, `pixart studio (dev) → ${url}\nFix: n/a — keep this running; Ctrl-C to stop.`);
    const child = spawn("npx", ["-y", "vite", "--port", port], { cwd: dirname(devStudio), stdio: "inherit", env: process.env });
    child.on("exit", (code) => process.exit(code ?? 0));
  } else {
    const { startStudio } = await import(prebuilt);
    try {
      await startStudio({ staticDir: join(PKG_ROOT, "dist", "studio"), port });
    } catch (e) {
      fail(`${e instanceof Error ? e.message : String(e)}. Fix: pick another port, e.g. \`npx pixart studio ${rawDir} --port 5175\`.`);
    }
    out({ ok: true, url, dir, mode: "prebuilt" }, `pixart studio → ${url}\nFix: n/a — keep this running; Ctrl-C to stop.`);
  }
} else {
  const msg = `unknown command: ${cmd}. Fix: run \`pixart --help\`.`;
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
  else console.error(msg);
  process.exit(1);
}
