<CONTENT>
# Pixart Editor — Plan

## Goal

Build **pixart-editor**: an AI-enabled pixel-art editor for games and motion video, modelled on pixellab.ai but **local-first, not hosted**. It ships as (1) a canvas-agnostic **JS library (ESM, Node + Browser dual)** that coding agents (Claude Code, Codex) and humans use to read/write pixel buffers, layers, rigs, and animations as **raw files on disk**, plus (2) a **local studio** launched via `npx` (HyperFrames-style: files are the source of truth, the studio is a preview/editor over them) where human artists refine what agents generate. AI art comes from **pluggable BYOK providers plus agent skills** (e.g. Nano Banana / Nano Banana Pro) — the model renders an image, the pipeline derives pixel values into the buffer.

One sentence to correct early: **files on disk are the contract; the library mutates them, the studio previews them, skills let agents do it in one prompt.**

## Approach

- **Core-first, canvas-agnostic.** `PixelBuffer + LayerStack + Palette + Rig` are pure data + pure functions with zero DOM deps, so Node agents and the browser studio share one model. Rendering (Canvas2D) and UI are thin adapters.
- **Providers are adapters, pixelization is core.** Any image model can be a source; the moat is `pixelize()` (downscale → palette quantize → grid snap → cleanup) plus validation, so swapping Nano Banana for Replicate/SD/local changes one adapter.
- **Main trade-off:** breadth (gen + rig + IK + studio + export) risks a thin-everywhere v0.1. Mitigation: phase it so each slice is independently usable (core → I/O → IK → AI → studio), and defer hosted anything, auth, collaboration OT, and advanced timeline VFX.

## Architecture (proposed monorepo)

```
pixart-editor/
  packages/core/        # PixelBuffer, LayerStack, Palette, Project, ops (fill, blit, dither)
  packages/io/          # .pixart.json read/write, PNG encode/decode, Aseprite import (later)
  packages/export/      # spritesheet PNG+JSON, GIF/APNG, game-engine presets (Godot/Unity/Phaser), video frames
  packages/rig/         # Bone graph, FABRIK + CCD solvers, skinning (rigid + weight-blend), pose/anims
  packages/ai/          # Provider interface + adapters (NanoBanana, NanoBananaPro, OpenAI, Replicate, local), pixelize pipeline
  packages/agent/       # headless JS API facade for agents (generate → pixelize → save; rig → pose → export)
  apps/studio/          # Vite + React UI, served locally via `npx pixart-studio`
  skills/               # agent skills: generate-sprite.md, rig-character.md, animate-attack.md, export-games.md
  bin/pixart.js         # `npx pixart init|generate|pixelize|rig|export|studio`
```

**Decisions locked from quiz:** core = pixel buffer/layers/palette; runtime = dual ESM no-bundler; AI = BYOK adapters; IK = 2D FABRIK/CCD over pixel layers; agents = JS library + checked-in skills; studio = Vite + framework UI served locally.

**File contract (raw files, git-friendly):**
```
my-game-assets/
  pixart.config.json            # palette defaults, tile size, export presets
  hero/
    hero.pixart.json            # layers[], palette refs, rig{}, anims{}, meta
    hero.png                    # flattened preview (generated, not hand-edited)
    layers/00-body.png ...      # one PNG per layer (source of truth for pixels)
    anims/idle.json ...         # optional per-anim overrides
```
- Agents write code against `@pixart/core|rig|ai` that reads/writes this tree; humans open the same tree in studio. Studio file-watches and never holds unsaved state.

## Concrete steps

### Phase 0 — Scaffolding (0.5–1 wk)
1. Init monorepo: `pnpm workspaces` (or npm workspaces), ESM (`"type": "module"`), no-bundler imports, Node 22+, Vitest, ESLint+Prettier, Changesets.
2. Define `pixart.config.json` schema + `bin/pixart.js` skeleton (`init`, `studio` stubs). `npx pixart init ./my-assets` scaffolds the tree above.
3. Set up `apps/studio` Vite + React + TS scaffold (React recommended over Solid for v0.1: larger hiring pool, agent familiarity; keep rendering in framework-free canvas module so a later Solid/Svelte port is cheap).
4. Spike: prove Node PNG round-trip without native deps (`node:zlib` PNG encode/decode minimal, or `pngjs`-style vendored pure-JS) so headless agents work in sandboxes with no canvas.

### Phase 1 — Core: buffer + layers + palette
5. `packages/core`: `PixelBuffer` (Uint8 indexed + RGBA views), `LayerStack` (add/remove/reorder/merge, blend modes: normal, add, multiply), `Palette` (add/remap/quantize via median-cut + uniformity option), ops (`fillRect`, `setPixel`, `blit`, `flip`, ordered/Bayer dither).
6. Determinism rule: all ops pure + seeded RNG; same script → byte-identical PNGs (needed for agent eval + video-frame determinism).
7. Unit tests: buffer indexing, blend correctness, palette quantization snapshots.

### Phase 2 — I/O + export (games first)
8. `packages/io`: read/write `.pixart.json` (schema v1: width/height, layers, palette, rig, anims), PNG layer encode/decode, validation + repair (missing layer file → error with `Fix:` line, HyperFrames-CLI-style).
9. `packages/export`: spritesheet packer (grid + maxrects), JSON sidecars (Phaser/Godot/Unity-generic), animated GIF encoder (pure-JS, e.g. GifEncoder-style), frame-sequence export (`frames/frame_%04d.png`) for motion-video pipelines.
10. Game smoke test: export a 4-frame character → load in a sample Phaser/Godot stub page.

### Phase 3 — Rig + IK + animation model
11. `packages/rig`: `Bone {id, parent, length, angle, min/maxAngle}`, `Rig {bones, skinBindings: layerRegion → bone + weight}`. Binding is per-layer-region (whole layer, rect, or mask) to keep pixel-art crisp (no per-pixel smooth skinning by default).
12. Solvers: FABRIK (default, stable) + 2-bone CCD/analytic fallback; joint limits + flip-pole control; all in pixel space, integer-snapped output option to avoid shimmer.
13. Animation model: `Pose` (bone angles), `Track` (bone → keyframes), `Clip` (fps, loop), sampler (linear/step interpolation — step is the pixel-art default). Playback is a pure function `poseAt(clip, t)` so Node can bake frames without DOM.
14. Studio + headless share `poseAt` → bake to frames → export spritesheet/GIF/video frames. Tests: solver converges within N iterations on fixtures; golden poses for walk/attack presets.

### Phase 4 — AI: adapters + pixelize + skills
15. `packages/ai` provider interface: `generate({prompt, size, paletteHint, seed}) → PNG/RGBA`. Ship `NanoBanana` + `NanoBananaPro` adapters first (env `NANOBANANA_API_KEY`), plus `OpenAI` and `Replicate` stubs and a `local` stub (SD WebUI endpoint) — all behind the same interface so BYOK swap is config-only.
16. `pixelize()` pipeline: upscale-source → area downscale → palette quantize (project palette or auto) → grid snap → isolated-pixel cleanup → optional outline/shade pass. Expose `faithful` vs `clean` modes (mirrors PixelLab's Faithful/Standard distinction found in research).
17. `skills/`: one markdown skill per task with prompt templates + JS snippets agents paste/run: `generate-sprite.md` (prompt → PNG → pixelize → save layers), `rig-character.md` (auto-rig from layer masks + place joints), `animate-clip.md` (IK targets → bake frames), `export-games.md`. Skills call the JS library; they never shell out to hosted pixart services.
18. Golden tests: fixed seed image fixture → pixelize snapshot must be byte-stable; adapter tests mocked at HTTP boundary.

### Phase 5 — Studio (local, `npx`)
19. CLI: `npx pixart-studio ./my-assets` (or `npx pixart studio`) starts Vite preview build + file watcher on a random free port, prints URL, opens browser optionally. No account, no upload; all local. Mirror HyperFrames-CLI UX: every command supports `--json`, failures print `Fix:` lines.
20. Studio screens (React): (a) Canvas (zoom, grid, onion skin, palette panel), (b) Layers panel, (c) Rig panel (place bones, drag IK targets with live FABRIK), (d) Timeline (keyframes, step/linear, play, bake preview), (e) Generate panel (prompt, provider select, seed, pixelize preview before commit), (f) Export panel (spritesheet/GIF/frames presets).
21. Studio determinism: studio edits call the same `packages/*` functions agents call; add `pixart check --json` linter (missing refs, oversized frames, palette drift) and `pixart snapshot` frame renderer for review.

### Phase 6 — Motion-video bridge (HyperFrames-adjacent)
22. Frame-sequence + alpha export proven against a HyperFrames composition: import `frames/*.png` as a timed image sequence (document exact `data-start/duration` mapping). Do **not** fork HyperFrames; document interop in `docs/hyperframes-bridge.md`.
23. Optional later: `pixart render --composition` that bakes a rig clip directly to a HyperFrames-ready folder.

### Phase 7 — Docs + examples + release
24. `docs/`: `file-format.md` (the contract), `agent-guide.md` (how Claude Code/Codex drive the lib), `studio.md`, `export.md`, provider setup.
25. Examples: `examples/platformer-hero/` (gen → rig → walk clip → Godot export), `examples/vfx-slash/` (gen → 8-frame effect).
26. Publish: `pixart-editor` (lib) + `pixart-studio` (CLI) to npm; versioned skills in-repo + published to skill registries if applicable.

## Test strategy
- **Unit (Vitest):** buffer ops, blending, quantization, FABRIK convergence, pose sampler, pixelize determinism — all snapshot/golden where possible.
- **Round-trip:** write tree → read back → byte-identical; corrupt fixture → `check` reports expected `Fix:`.
- **Agent eval:** scripted Claude Code/Codex task ("generate a 32×32 slime, rig 2 bones, bake idle") must complete via library + skills with no studio; assert output files validate.
- **Visual review:** `snapshot` golden PNGs for studio canvas at fixed zoom; GIF/frame exports eyeballed once per phase.
- **Interop:** exported spritesheet loads in Phaser stub; frame sequence imports into a scratch HyperFrames project and renders without `check` errors.

## Open questions (for implementation kickoff)
1. React vs Solid for studio — plan assumes React; confirm before Phase 5 scaffold.
2. Nano Banana auth shape (API key vs OAuth) + exact image endpoint — adapter is stubbed until docs confirmed.
3. Aseprite `.ase` import: v0.1 or defer? (Plan defers; speak now if artists need it day one.)
4. Max sprite/frame caps for v0.1 (proposal: 512×512, 32 frames, mirroring PixelLab's documented limits).
5. License (MIT vs Apache-2.0) + npm scope (`pixart-*` vs `@pixart/*`).

## Risks
- AI output rarely looks like real pixel art (soft edges, color sprawl) → mitigated by pixelize pipeline + Faithful/Clean modes, not by prompt alone.
- IK on chunky pixels shimmers → integer-snap + step interpolation defaults, rigid-region skinning first.
- Scope creep into hosted multiplayer → explicitly out of scope; collab = git + files.
</CONTENT>
