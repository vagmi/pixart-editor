# Pixart Editor — Plan (living status as of 2026-11-26)

## Goal (unchanged)

AI-enabled pixel-art editor for games and motion video, PixelLab-like but
**local-first, not hosted**: (1) a canvas-agnostic **JS/TS library (ESM, Node +
Browser dual)** that coding agents and humans use to read/write pixel buffers,
layers, rigs, animations as **raw files on disk**, plus (2) a **local studio**
launched via `npx` where humans refine what agents generate. AI art via
**pluggable BYOK providers + agent skills** (Nano Banana via Gemini API).

**Contract (validated): files on disk are the source of truth; the library
mutates them, the studio previews them, skills let agents do it in one prompt.**

## Where we are

Library pipeline COMPLETE and proven end-to-end twice (pug, then a cat with
zero animal-specific tuning). 52 tests green, ~20 commits on `main`, all
checks passing (`npm run build`, `npm test`).

### Done

- **Phase 0 — Scaffolding.** npm workspaces monorepo, ESM, TypeScript strict
  source + Vite library builds + Vitest (ADR 0002), `bin/pixart.js`
  (`init`/`check --json`/`version`, `Fix:` errors), Node >= 22.
- **Phase 1 — Core (`@pixart/core`).** PixelBuffer, Palette
  (median-ish extract + nearest), LayerStack, `closePinholes` (fills
  fully-enclosed clear pixels), seeded `mulberry32`. Deterministic + pure.
- **Phase 2 — I/O (`@pixart/io`).** PNG via **pngjs** (ADR 0003 — deleted our
  hand-rolled codec after Gemini returned RGB PNGs it couldn't read),
  `.pixart.json` project tree + layer PNG read/write with `Fix:` errors.
  Separate `./node` (pngjs/fs) and future `./browser` (platform decode).
- **Phase 3 — Rig (`@pixart/rig`).** BoneDef (+`offset` for sibling pivots),
  clamped FK, FABRIK (pin/snap/stretch), analytic 2-bone, dense-frame
  `Clip` + `poseAt`/`bakeClip`, rigid `bakePose` (region skinning,
  nearest-neighbor). No holes punched in body — unpunched body + leg-behind
  compositing can't open slits by construction (learned the hard way).
- **Phase 4 — AI (`@pixart/ai`).** Provider interface; Nano Banana adapter
  speaking Gemini `generateContent`, key from `GEMINI_API_KEY`
  (model map nano-banana/-pro). `pixelize()`: coverage-correct area
  downscale (opaque-only RGB avg), auto/project palette, faithful/clean
  (clean snaps alpha to binary, compacts palette, index 0 = sole
  transparent), `cleanupIsolated`, `addOutline` (selective silhouette).
- **Export (`@pixart/export`).** Grid spritesheet + `sheet.json`, pure-TS
  GIF89a encoder (LZW verified by independent textbook decoder in tests;
  `toIndices` never maps opaque pixels to transparent — fixed black-pupil
  bug), `writeSheet`/`writeGIF`/`writeFramesPNG`.
- **Skills (all real, tested by use).** `generate-sprite`, `rig-character`,
  `animate-clip`, `export-games`. Rules now: masters **>= 128x128**,
  always `addOutline`, clips <= 32 frames.
- **Examples.** `examples/lib/quadruped.mjs` — generic `runGait()`:
  cached-or-generate source, bg key-out, facing detection, run-tracked leg
  detection (split row, fork on divergence, fat-branch drop, dedupe,
  outermost-first pairing, shade-split fallback), rig, walk + gallop bake,
  export. `examples/pug/` (idle + gaits), `examples/cat/` (walk + gallop,
  first-try generalization). Outputs in `out/` (gitignored, regenerable).

### Key fixes worth remembering (fresh session: read these first)

1. **Transparent specks had 4 stacked causes**: sub-pixel rotation gaps
   (`closePinholes`), semi-transparent palette entries (alpha snap +
   compact), low-res detail loss (128px min + outline), seam slits (no
   static holes — dynamic coverage instead).
2. **GIF-only bugs mean `toIndices`/encoder** — PNG frames bypass them.
   Cross-check GIFs with `ffmpeg` decode, not just our own decoder.
3. **Vite lib builds need `rollupOptions.external: [/^node:/,
   /^@pixart\//, ...]`** or imports become dead `__vite-browser-external`
   stubs (ADR 0002). `tsconfig.base.json` needs `"types": ["node"]`.
4. Byte-verify: bake output vs file, GIF-vs-PNG via ffmpeg, don't trust
   thumbnail eyeballing (one false "still broken" from a stale view).

## Not started (next session picks up here)

1. **Studio (`apps/studio`) — Stage 0–1 landed (2026-11-26).** Vite + React +
   TS, dev-server `/api/*` file bridge (`server/handlers.mjs` shared with the
   future prod server), `@pixart/io/browser` platform PNG codec, canvas
   (Canvas2D, smoothing off) + layers + palette panels with pencil/eraser,
   save roundtrip verified byte-identical, `bin/pixart.js studio <dir>`
   launcher. Next: rig overlay + full editing (needs `PixartDoc.rig` schema
   extension), timeline, generate proxy, export/check panels, Playwright
   goldens (see `.slop/plans/studio.md`).
2. **Playwright visual tests** — studio smoke + golden canvas shots once
   the studio exists (CLI available, browsers not yet installed).
3. **Docs** — `docs/file-format.md`, `agent-guide.md`, provider setup;
   plan Phase 6 HyperFrames bridge doc.
4. **Examples** — platformer-hero end-to-end, VFX slash clip.
5. **Deferred explicitly** — Aseprite import, hosted anything, auth,
   multiplayer, sparse keyframe tracks, joint-limited FABRIK.
6. **Publish** — npm (`pixart-editor`, `pixart-studio`), skill registry.

## Open questions (unchanged)

React vs Solid (default: React), Nano Banana endpoint shape (using
Gemini default; override via `GEMINI_ENDPOINT`), license (MIT vs
Apache-2.0), npm scope, 512px/32f caps (kept).

## Test strategy (as executed)

Vitest unit + golden (47+ lib tests), round-trips, independent GIF decoder,
ffmpeg GIF-vs-PNG byte checks, script-level agent eval (pug → cat),
`--json` + `Fix:` CLI style throughout. No network in tests (mocked fetch).
