# ADR 0002: TypeScript + Vite Build Pipeline for the Library

Date: 2026-11-26 · Status: accepted · Supersedes: parts of ADR 0001 (language, tests)

## Context

ADR 0001 chose plain JS + `node:test` to keep the agent path dependency-free.
Decision reversed: the library goes through a real build pipeline — **TypeScript
source, Vite library builds, Vitest** — since we already use Vite for the
studio and want one toolchain, typed contracts for agents, and declaration
output the studio (TS/React) can consume.

## Decisions

- **TypeScript source** in `packages/*/src/*.ts`, `strict: true`, shared
  `tsconfig.base.json`. Types are the agent-readable contract (hover docs,
  catch shape errors before runtime).
- **Vite library mode** per package (`vite.config.ts`, `build.lib`, `es`
  format). One `npm run build` at root builds all workspaces to `dist/`.
  The `es` output stays ESM-only, preserving the Node + Browser dual-runtime
  goal — no platform APIs in `core`, Node-only code isolated in `io`.
- **Declarations via `tsc --emitDeclarationOnly`** alongside each Vite build
  (no `vite-plugin-dts` dependency for v0.1; revisit if it rots).
- **Vitest** replaces `node:test`. Same zero-browser pure-function tests, now
  with Vite resolution so tests import TS source directly. Playwright stays
  reserved for studio UI tests (unchanged from ADR 0001).
- Pinned devDeps at root: `typescript`, `vite`, `vitest`. `npm install` is
  still fast (~12 packages); `npm test` still works offline after install.

## Consequences

- Agents editing `packages/*` write TypeScript and must keep `npm run build`
  + `npm test` green; `dist/` is gitignored build output, `src/` is truth.
- Type errors are now build failures — good, since rig math and palette code
  break silently in JS.
- If a sandbox lacks network for `npm install`, the checked-in `src/` is
  still readable, but running tests needs the install. Acceptable: all target
  sandboxes (Claude Code, Codex) have network.
- **Vite lib builds default to browser externals**: any package importing
  `node:*` or another workspace must set
  `rollupOptions.external: [/^node:/, /^@pixart\//]` or the output silently
  bundles a dead `__vite-browser-external` stub (caught 2026-11-26).
