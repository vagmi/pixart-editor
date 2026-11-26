# ADR 0003: PNG via pngjs in Node, Platform Decode in Browser

Date: 2026-11-26 · Status: accepted · Amends: ADR 0001 (image I/O)

## Context

We hand-rolled a PNG codec (chunk framing, filters, CRC, inflate injection).
It decoded our own RGBA output but choked on the first real-world file —
Gemini returns 8-bit RGB — and large IDATs crashed on spread args. This is
exactly the maintenance swamp ADR 0001 accepted ("codecs are ours to
maintain"). Reversed: don't own the codec.

## Decisions

- **Node: `pngjs`** (pure JS, zero native toolchain) for PNG decode/encode in
  `@pixart/io/node`. Handles gray/RGB/RGBA, interlace, all filter types.
  Agent sandboxes keep working with no system deps.
- **Browser/studio: platform decode** (`createImageBitmap`, `<img>`, canvas) —
  the browser already decodes PNG; no JS codec ships to the client. A
  `./browser` entry lands with the studio slice.
- **No `sharp`, no `canvas`**: native modules break headless agent sandboxes;
  banned unless a later ADR justifies one with a fallback.
- Deleted `packages/io/src/png.ts` (~130 lines) and its inflate/deflate
  injection scheme. Net dependency: one small pure-JS package.

## Consequences

- `decodePNGNode` accepts whatever image models return (RGB PNG, RGBA, gray).
- GIF encoding stays hand-rolled (no equivalent tiny dependency; revisit if
  it rots — candidate: `gifenc`).
