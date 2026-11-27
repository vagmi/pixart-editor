# Studio Build Plan — `apps/studio` (local-first Vite + React)

> Order update (2026-11-27): generation moved ahead of timeline — assets have
> to exist before there is anything to animate. Stage 4a (generate) is DONE;
> timeline is next.

## Goal

Build the local studio that the roadmap promises: `npx pixart-studio` (and
`node bin/pixart.js studio`) opens a project dir from disk, previews it on a
crisp Canvas2D, and lets humans refine what agents generated — layers,
palette, rig, clips, generate, export — while **files on disk stay the source
of truth**. First verifiable slice is deliberately small: **canvas + layers +
palette** over the dev-server file API. Rig (full editing, per quiz),
timeline, generate (proxied), export, and `check` land as staged follow-ups
in the same shell.

## Approach

- **Shell first, panels staged.** Scaffold `apps/studio` as a Vite + React +
  TS app (ADR 0001 default: React) that imports `packages/*` source directly
  in dev and built `dist` in prod. No new runtime deps — `react`,
  `react-dom`, `@vitejs/plugin-react` already exist at root. Any extra dep
  (e.g. zustand) needs an ADR entry, so state is `useState` + context.
- **Files on disk via dev-server API (quiz choice).** A tiny Vite plugin
  (`apps/studio/vite.config.ts` → `configureServer`) exposes
  `GET /api/project?dir=…`, `GET /api/layer?dir=…&file=…` (PNG bytes),
  `POST /api/save`, `POST /api/generate` (proxy keeps `GEMINI_API_KEY`
  server-side). Frontend talks `fetch` only — no `node:fs` in browser code,
  no File System Access permission dance. `bin/pixart.js studio` launches
  `vite` (or `vite preview` against a build) with `--projectDir`.
- **Canvas stays framework-free.** `src/canvas/render.ts` owns all Canvas2D
  code (`imageSmoothingEnabled = false`, checkerboard, zoom, layer
  compositing via `makeLayerStack`/`toRGBA`). React renders panels; canvas
  renders pixels outside the React render path (per ADR 0001).
- **Main trade-off.** Dev-server API means the studio only runs via our
  launcher (not as a static file drop). Payoff: the files-on-disk contract
  holds with zero browser-permission friction, and the generate proxy has
  somewhere to hide the key.

## Concrete steps

### Stage 0 — Scaffold + browser file bridge (prerequisite for everything)

1. `apps/studio/package.json` — private workspace `pixart-studio`, deps
   `react`, `react-dom`, `@pixart/core`, `@pixart/io`; devDeps `vite`,
   `@vitejs/plugin-react`, `typescript`. Vite lib-style external discipline
   per ADR 0002 (`rollupOptions.external: [/^node:/, /^@pixart\//]` where a
   package build touches node).
2. `apps/studio/vite.config.ts` — React plugin + `configureServer`
   middleware: `GET /api/health`, `GET /api/project`, `GET /api/layer`,
   `POST /api/save-layer`, `POST /api/save-doc`. All fs via `node:fs` in the
   plugin only. Validate `dir` stays inside cwd (no `..` escapes); errors
   return `{ ok: false, error, fix }` JSON, `Fix:` style like the CLI.
3. `packages/io/src/browser.ts` (new entry) + export map `./browser` —
   `decodePNGArg` via `createImageBitmap`/`Blob`, `encodePNG` via canvas
   `toBlob`; zero `pngjs` in browser bundle. Studio imports `./browser`,
   never `./node`.
4. `apps/studio/src/api/client.ts` — typed `fetch` client
   (`loadProject(dir)`, `loadLayer(dir, file) → ImageData`,
   `saveLayer`, `saveDoc`) mirroring `readPixartJson`/`loadLayerPNG` shapes.
5. `apps/studio/src/app.tsx` + `main.tsx` + `index.html` — project-dir input
   (default from `?dir=` query / launcher), loading/error states with
   `Fix:` text.

### Stage 1 — Canvas + layers + palette (first verifiable slice, quiz choice)

6. `apps/studio/src/canvas/render.ts` — `renderStack(canvas, layers, palette,
   opts)` : composite via `@pixart/core` (index-0 = clear), draw at integer
   zoom, checkerboard behind transparency, `imageSmoothingEnabled = false`.
7. `apps/studio/src/state/project.tsx` — context: `PixartDoc` + decoded
   `Uint8ClampedArray` per layer + palette; actions `toggleVisible`,
   `reorder`, `setPixel(layer, x, y, index)` (pencil), `addLayer/removeLayer`.
8. UI: `src/panels/CanvasPanel.tsx` (zoom 1/2/4/8x, grid toggle, pencil +
   eraser → index 0), `src/panels/LayersPanel.tsx` (visibility, opacity
   display, add/remove/reorder → `moveLayer`), `src/panels/PalettePanel.tsx`
   (swatches, selected index, add color). Save writes through `/api/save-*`
   (`saveLayerPNG` semantics server-side, `writePixartJson` for the doc).
9. Vitest (root config already includes `packages/*/test`; extend include to
   `apps/studio/src/**/*.test.ts`): pure tests for render helpers
   (index→RGBA mapping, zoom math) + client URL builders. No network.

### Stage 2 — Rig overlay + full editing (quiz: full, not view-only)

10. Schema: extend `PixartDoc` in `packages/io/src/project.ts`
    (`rig: { bones: BoneDef[]; bindings: SkinBinding[]; origin: Vec } | null`,
    `anims: Record<string, Clip>`). Keep `rig: null` readable (old docs);
    validation with `Fix:` on bad bone ids. This is the one lib-schema
    change; land it before rig UI.
11. `src/canvas/rigOverlay.ts` — draw bones (base→tip), joints, selected
    bone highlight, IK target handle. Hit-test helper (nearest joint within
    6/zoom px). — DONE, overlay + hit-test lib-tested and browser-verified.
12. `src/panels/RigPanel.tsx` — bone list CRUD (add child, rename, delete,
    restAngle/length/min/max/offset editors), binding editor
    (layer→bone dropdown), pose sliders (±clamped deltas via `clampDelta`),
    live `bakePose` preview on canvas. IK drag on canvas: dragging a tip
    runs `solveTwoBone` (2-bone chain) else `solveFABRIK`, writes pose deltas
    back to state (clamped). Pose save → `anims` scratch pose or rest update.
    — DONE (Radix Slider keyboard path exact, π/4 canvas drag verified,
    rig save roundtripped). Controls are shadcn/ui throughout (ADR 0004)
    after a native range input fell out of sync with React state.
13. Tests: FK/IK are already lib-tested; add studio tests for overlay
    hit-test + pose-slider clamping + binding validation errors.

### Stage 3 — Timeline (clip preview via existing bake path)

14. `src/panels/TimelinePanel.tsx` — clip picker (`doc.anims`), frame strip
    (thumbnails from `bakePose` + `bakeClip`/`poseAt`), fps editor, loop
    toggle, play/pause (`requestAnimationFrame`, step-first timing to match
    `poseAt`), frame1–32 cap enforced in UI. Dense frames only (sparse tracks
    stay deferred per plan).
15. Tests: `poseAt` timing math (frame at t), loop wrap, cap validation.

### Stage 4 — Generate (proxied) + export + check

16. `POST /api/generate` in the Vite plugin — reads `GEMINI_API_KEY` (or
    `GEMINI_ENDPOINT` override), calls `makeNanoBananaProvider().generate`,
    returns PNG bytes; never sends the key to the browser. Frontend
    `GeneratePanel.tsx`: prompt/size/seed/outW-outH/mode/palette-source,
    preview of `pixelize` + `addOutline` result (client-side, pure
    `@pixart/ai`), one-click save-to-layer (`saveLayerPNG` semantics).
    Masters ≥128px enforced in UI (skill rule). — GENERATE HALF DONE
    (2026-11-27): proxy + panel + single-layer + quadruped split/auto-rig +
    new-blank-sprite + `keyOutBackground`, all browser-verified. Also ported
    the segmenter to `@pixart/ai` (`segment.ts`) and refactored
    `examples/lib/quadruped.mjs` onto it (PNG frames/sheets byte-identical).
    Export + check panels still pending.
17. `ExportPanel.tsx` — client-side `packGrid` sheet preview + `sheet.json`
    view, `encodeGIF` preview (`<img>` blob), download buttons; Node writers
    (`writeSheet`/`writeGIF`/`writeFramesPNG`) invoked via `POST /api/export`
    so bytes land on disk in `out/`. Mixed-size guard surfaces `Fix:` text.
18. `CheckPanel.tsx` (or status bar) — runs project validation (doc schema,
    layer PNG decode, palette ≤256 for GIF, clip ≤32f) and renders `Fix:`
    lines; mirrors `bin/pixart.js check --json` output.
19. `bin/pixart.js studio` — `studio <dir> [--port]` launches
    `apps/studio` via `npx vite` (dev) or serves `dist/` (after
    `npm run build -w pixart-studio`); prints URL + `Fix:` on missing dir.
    Root `package.json` gains `studio` script.

### Stage 5 — Hardening (after studio exists, per roadmap)

20. Playwright smoke + golden canvas shots (studio running via launcher):
    load fixture project, screenshot canvas @2x, toggle layer, drag IK
    target, step timeline. Browsers not yet installed — `npx playwright
    install` is the first command here.
21. Docs: `docs/file-format.md` (`.pixart.json` + `rig`/`anims` schema),
    `docs/agent-guide.md`, provider setup; plan Phase 6 HyperFrames bridge
    note.

## Test strategy

- **Vitest** (existing `npm test`): pure-function tests for render math,
  API client URL/validation helpers, rig overlay hit-test, timeline timing.
  No network in tests — mock `fetch` for the client, mock `/api/generate`
  at the `fetchFn` level (same pattern as lib AI tests).
- **Manual/visual**: open `examples/pug` (or `examples/cat`) sprite dir in
  the studio — the two proven end-to-end outputs — and verify canvas matches
  `out/` PNGs pixel-for-pixel at 1x (byte-compare via `ffmpeg`/canvas
  readback, not eyeballing; lesson from the plan's fix #4).
- **Playwright** (Stage 5 only): smoke + golden screenshots once the studio
  serves; GIF-vs-PNG byte checks stay in `@pixart/export` lib tests where
  they already pass with the independent textbook decoder.
- **Gates**: `npm run build` (all workspaces incl. studio) + `npm test` green
  before each stage merges; `Fix:` errors user-visible everywhere.

## Open questions (deferred, not blocking Stage 0–1)

- React confirmed (no Solid spike). License / npm scope / publish
  (`pixart-editor`, `pixart-studio`) untouched until Publish stage.
- 512px / 32f caps kept (enforced in UI, not debated here).
- Whether `/api/save-*` needs file-watching/HMR refresh when agents write
  underneath the open studio — propose polling `mtime` in Stage 1 if it
  bites, not upfront.
- Sparse keyframe tracks, joint-limited FABRIK, Aseprite import, auth,
  multiplayer, hosted — explicitly deferred (roadmap §5).

## Risks

- **Vite plugin as file server** is the load-bearing hack: `configureServer`
  middleware is dev-only; `vite preview`/built serving needs a tiny
  `server.mjs` (same handlers, `node:http`) for `npx pixart-studio` prod.
  Mitigation: write handlers once as `apps/studio/server/handlers.mjs`
  imported by both the plugin and `server.mjs`.
- **Schema migration** (`rig: null` → rig object): old example docs must keep
  loading. Mitigation: optional field + validator defaults, fixture test
  with a `rig: null` doc.
- **Canvas perf** at 512px with per-frame `bakePose`: fine at ≤32f (nearest-
  neighbor loops are small), but keep bake off the keystroke path — preview
  on pose-commit, not slider-drag, if it janks.
