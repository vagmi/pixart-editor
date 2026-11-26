<CONTENT>
# pixart-editor

AI-enabled pixel art editor for games and motion video — local-first, agent-friendly.

- **Library**: canvas-agnostic ESM (`packages/*`) — pixel buffers, layers, palettes, rigs/IK, AI pixelize pipeline.
- **Studio**: local Vite + React app launched via `npx` — files on disk are the source of truth.
- **Agents**: coding agents (Claude Code, Codex) drive the JS library + `skills/` (Nano Banana / Nano Banana Pro) to fill pixel buffers.

See [`plans/pixart-editor.md`](plans/pixart-editor.md) for the roadmap and [`docs/adr/`](docs/adr/) for architecture decisions.

## Quick start (Phase 0)

```sh
npm install
node bin/pixart.js --help
npm test
```

## Repo layout

- `packages/core/` — PixelBuffer, LayerStack, Palette (pure, no DOM)
- `packages/io/` — `.pixart.json` + PNG layer I/O (planned)
- `packages/rig/` — bones, FABRIK/CCD IK (planned)
- `packages/ai/` — BYOK provider adapters + pixelize (planned)
- `apps/studio/` — local Vite + React studio (planned)
- `skills/` — agent skills (planned)
- `plans/` — tracked roadmap (source of truth for humans + agents)
- `docs/adr/` — architecture decision records
</CONTENT>
