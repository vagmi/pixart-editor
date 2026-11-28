#!/usr/bin/env node
// `node bin/pixart.js <command>` — local CLI. Every command supports --json.
// Failures print a `Fix:` line, HyperFrames-CLI style.

const args = process.argv.slice(2);
const asJson = args.includes("--json");

function out(obj, text) {
  if (asJson) console.log(JSON.stringify(obj));
  else console.log(text);
}

function help() {
  out(
    { ok: true, commands: ["create", "pick", "export", "effects", "animate", "sequence", "init", "check", "studio", "version"] },
    `pixart — local pixel-art toolkit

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
  studio [workspace|sprite-dir] [--port N]  open the local studio (default ./assets)
  init <dir>                       scaffold a project tree
  check [--json]                   validate the project tree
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
    const { SEQUENCE_TEMPLATES } = await import("@pixart/ai");
    const bad = animList.filter((a) => !SEQUENCE_TEMPLATES.some((t) => t.id === a));
    if (bad.length) fail(`unknown animation: ${bad.join(", ")}. Fix: use ${SEQUENCE_TEMPLATES.map((t) => t.id).join(", ")}.`);
  }
  const { readFileSync } = await import("node:fs");
  const { startCharacter, generateCandidates, saveCandidates, pickCandidate } = await import("@pixart/ai/workspace");
  const { makeNanoBananaProvider, enhanceSpec, detectText } = await import("@pixart/ai/node");
  const { encodePNGNode } = await import("@pixart/io/node");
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
      const { makeAnimation } = await import("@pixart/ai/workspace");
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
  const ws = await import("@pixart/ai/workspace");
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
      const { makeNanoBananaProvider } = await import("@pixart/ai/node");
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
  const { setEffects } = await import("@pixart/ai/workspace");
  try {
    const r = setEffects(dir, list === "none" ? [] : list, flag("--color"));
    out({ ok: true, dir, ...r }, `effects: ${r.effects.join(", ") || "(none)"} · color ${r.color}\n${r.exported.filter((f) => f.includes("phaser")).map((f) => "  " + f).join("\n")}`);
  } catch (e) {
    fail(e instanceof Error ? e.message : String(e));
  }
} else if (cmd === "pick" || cmd === "export") {
  const dir = rest[0];
  if (!dir) fail(`missing character dir. Fix: \`pixart ${cmd} ./assets/pug${cmd === "pick" ? " 0" : ""}\`.`);
  const { pickCandidate, exportCharacter } = await import("@pixart/ai/workspace");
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
  out({ ok: true, version: "0.0.1" }, "0.0.1");
} else if (cmd === "init") {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = rest[0] ?? "my-assets";
  mkdirSync(join(dir, "hero", "layers"), { recursive: true });
  mkdirSync(join(dir, "hero", "anims"), { recursive: true });
  writeFileSync(
    join(dir, "pixart.config.json"),
    JSON.stringify({ version: 1, tileSize: 16, defaultPalette: "resurrect-64" }, null, 2) + "\n",
  );
  writeFileSync(
    join(dir, "hero", "hero.pixart.json"),
    JSON.stringify({ version: 1, width: 32, height: 32, layers: [], palette: [], rig: null, anims: {} }, null, 2) + "\n",
  );
  out({ ok: true, dir }, `initialized ${dir}\nFix: n/a — fresh scaffold, open it with the studio when it lands.`);
} else if (cmd === "check") {
  const { existsSync } = await import("node:fs");
  const missing = ["pixart.config.json"].filter((f) => !existsSync(f));
  if (missing.length > 0) {
    const msg = `missing ${missing.join(", ")}. Fix: run \`node bin/pixart.js init <dir>\` or cd into a project dir.`;
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
    else console.error(msg);
    process.exit(1);
  }
  out({ ok: true }, "ok");
} else if (cmd === "studio") {
  const { existsSync, mkdirSync, readdirSync } = await import("node:fs");
  const { resolve, dirname } = await import("node:path");
  const { spawn } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const portFlag = rest.indexOf("--port");
  const portValue = portFlag === -1 ? undefined : rest[portFlag + 1];
  const port = portValue ?? "5174";
  const rawDir = rest.find((a) => !a.startsWith("--") && a !== portValue) ?? "assets";
  const dir = resolve(rawDir);
  mkdirSync(dir, { recursive: true });
  // A sprite dir opens the editor directly; anything else is a workspace.
  const isSprite = readdirSync(dir).some((f) => f.endsWith(".pixart.json"));
  const studioDir = resolve(dirname(fileURLToPath(import.meta.url)), "..", "apps", "studio");
  if (!existsSync(studioDir)) {
    const msg = `studio not installed at ${studioDir}. Fix: pull the latest main; apps/studio ships with the repo.`;
    if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
    else console.error(msg);
    process.exit(1);
  }
  const url = `http://localhost:${port}/?${isSprite ? "dir" : "ws"}=${encodeURIComponent(dir)}`;
  out({ ok: true, url, dir }, `pixart studio → ${url}\nFix: n/a — keep this running; Ctrl-C to stop.`);
  if (!asJson) {
    const child = spawn("npx", ["-y", "vite", "--port", port], {
      cwd: studioDir, stdio: "inherit", env: { ...process.env, PIXART_WORKSPACE: isSprite ? dirname(dir) : dir },
    });
    child.on("exit", (code) => process.exit(code ?? 0));
  }
} else {
  const msg = `unknown command: ${cmd}. Fix: run \`node bin/pixart.js --help\`.`;
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
  else console.error(msg);
  process.exit(1);
}
