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
    { ok: true, commands: ["init", "check", "version"] },
    `pixart — local pixel-art toolkit\n\n  node bin/pixart.js init <dir>     scaffold a project tree\n  node bin/pixart.js check [--json]  validate the project tree\n  node bin/pixart.js --help           this help\n`,
  );
}

if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  help();
  process.exit(0);
}

const [cmd, ...rest] = args.filter((a) => a !== "--json");

if (cmd === "version") {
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
} else {
  const msg = `unknown command: ${cmd}. Fix: run \`node bin/pixart.js --help\`.`;
  if (asJson) console.log(JSON.stringify({ ok: false, error: msg }));
  else console.error(msg);
  process.exit(1);
}
