# pixart-editor

AI-enabled pixel art editor for games and motion video — local-first, agent-friendly.

- **Library**: canvas-agnostic ESM (`packages/*`) — pixel buffers, layers, palettes, rigs/IK, AI pixelize pipeline.
- **Studio**: local Vite + React app launched via `npx` — files on disk are the source of truth.
- **Agents**: coding agents (Claude Code, Codex) drive the JS library + `skills/` (Nano Banana / Nano Banana Pro) to fill pixel buffers.

See [`plans/pixart-editor.md`](plans/pixart-editor.md) for the roadmap and [`docs/adr/`](docs/adr/) for architecture decisions.

## Use it in a game project

```sh
npm install -D github:vagmi/pixart-editor   # builds dist/ on install (Node >= 22)
npx pixart init                             # ./assets + agent skills in .claude/skills
export GEMINI_API_KEY=...
npx pixart create assets --kind humanoid --subject knight --size 48 -n 3 --json
npx pixart pick assets/knight 0
```

Then `import * as knight from "./assets/knight/out/phaser.js"` in a Phaser 4
scene: `knight.preload(this)` / `knight.add(this, x, y)`. Image URLs are
module-relative, so Vite bundles them; `phaser.d.ts` covers TypeScript.
Library: `import { … } from "pixart-editor/ai/workspace"` (also `/core`,
`/rig`, `/io`, `/io/node`, `/io/project`, `/export`, `/export/node`,
`/ai`, `/ai/node`). Skills can also be installed as a Claude Code plugin:
`/plugin marketplace add vagmi/pixart-editor` then `/plugin install pixart@pixart`.

## Develop (this repo)

```sh
npm install          # also builds dist/ (prepare)
node bin/pixart.js --help
npm test
npm run build:dist   # after source changes, so the CLI picks them up
```

## Repo layout

- `packages/core/` — PixelBuffer, LayerStack, Palette (pure, no DOM)
- `packages/io/` — `.pixart.json` + PNG layer I/O (planned)
- `packages/rig/` — bones, FABRIK/CCD IK (planned)
- `packages/ai/` — BYOK provider adapters + pixelize (planned)
- `apps/studio/` — local Vite + React studio (planned)
- `skills/<name>/SKILL.md` — agent skills (`npx pixart skills install`)
- `plans/` — tracked roadmap (source of truth for humans + agents)
- `docs/adr/` — architecture decision records
