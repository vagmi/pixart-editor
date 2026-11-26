<CONTENT>
# ADR 0001: Libraries and Tooling

Date: 2026-11-26 · Status: accepted

## Context

`pixart-editor` must run headless in coding-agent sandboxes (Node, no canvas,
no native build tools) and in the browser studio from the same codebase. Files
on disk are the contract; the studio is a preview over them. No hosted app.

## Decisions

### Monorepo + runtime: npm workspaces, ESM-only, Node >= 22
- **npm workspaces** over pnpm/turborepo: zero extra installs for agents and
  `npx`-launched users; Node 22 ships npm 10+ with workspace support.
- **`"type": "module"` everywhere**, no bundler required to import
  `packages/*`. Studio bundles via Vite, but the library stays importable raw.
- **Node >= 22**: native `node:test`, `node:zlib`, `fetch`/`undici`, and
  `--test` runner remove dependencies for the core loop.

### Language: JavaScript (JSDoc types) for `packages/*`, TypeScript for `apps/studio`
- Packages stay plain `.js` + `JSDoc` so agents can read/write them without a
  build step and stack traces map to source. No `tsc` gate on the agent path.
- Studio uses TypeScript + React (Vite) where component types pay off; it
  imports the plain-JS packages as source.

### Tests: `node:test` + `node:assert` (no Vitest for v0.1)
- Zero-dependency: `npm test` → `node --test packages/*/test/*.test.js` works
  in any sandbox. Deterministic golden/snapshot tests via `node:assert`.
- Revisit Vitest only if watch-mode / browser-component testing demands it.
- **Playwright CLI** reserved for studio visual tests (canvas render, layer
  panel, timeline smoke) once `apps/studio` exists — not needed for pure
  packages.

### Image I/O: pure-JS PNG + GIF, zero native deps
- **PNG**: minimal `node:zlib`-based encode/decode owned in `packages/io`
  (or vendored `pngjs`-style codec). Rationale: `sharp`/`canvas` need native
  toolchains agents often lack; PNG is just zlib + filters.
- **GIF export**: pure-JS encoder in the `gifenc` style (LZW + sub-blocks),
  no native deps, suitable for sprite previews.
- **Spritesheets/frames**: composed from the same buffer ops; sidecar JSON is
  hand-rolled (no schema validator dep for v0.1 — small hand-written
  validator with `Fix:` messages, HyperFrames-CLI style).

### Math/rendering: hand-rolled, no three.js / fabric.js
- IK (FABRIK + CCD/analytic 2-bone) is ~100 lines of 2D vector math; pulling
  a 3D/Game engine obscures the pixel-snapping invariants we need.
- Canvas rendering is raw Canvas2D (`imageSmoothingEnabled = false`) in a
  framework-free `packages/canvas` helper so React, agents, and tests share it.

### Studio: Vite + React
- React over Solid/Svelte for v0.1: every coding agent knows it, hiring pool
  is largest, and the perf-critical canvas stays outside React's render path
  anyway. Keep the canvas module framework-free so a later port is cheap.
- Vite provides the local `npx pixart-studio` server + HMR + file watcher.

### AI: BYOK adapter interface, `fetch` only
- `packages/ai` defines `generate({prompt, size, paletteHint, seed})`.
  Adapters for Nano Banana / Nano Banana Pro ship first; OpenAI/Replicate/
  local-SD are stubs behind the same interface. No AI SDK dependency —
  plain `fetch` keeps keys client-side and avoids version churn.
- `pixelize()` (downscale → quantize → grid-snap → cleanup) lives in-core,
  provider-independent and fully tested with golden fixtures.

### Lint/format: none blocking for v0.1 (Prettier + ESLint later)
- Deliberately deferred: early velocity + fewer deps. Style is "match the
  neighbour, ESM, no comments unless the why is non-obvious."

## Consequences
- `npm install` should be near-instant (almost no deps); `npm test` works offline.
- PNG/GIF codecs are ours to maintain — keep them small, spec-pinned, and
  golden-tested.
- Adding any dependency requires a new ADR entry justifying why stdlib + a
  few lines of code could not do it.
</CONTENT>
