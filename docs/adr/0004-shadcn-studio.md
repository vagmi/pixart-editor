# ADR 0004: shadcn/ui (Radix + Tailwind) for Studio Controls

Date: 2026-11-27 · Status: accepted

## Context

The studio's hand-rolled native controls bit us: a controlled `<input
type="range">` pose slider fell out of sync with React state (DOM showed a
dragged value the state never committed, then a stuck offset), and native
selects/buttons carry no accessible names, focus rings, or keyboard behavior
without hand-building each one. Debugging bespoke control semantics is not
where studio time should go.

## Decisions

- **shadcn/ui components (hand-placed source, not CLI-managed)** in
  `apps/studio/src/components/ui/`: `button`, `input`, `label`, `select`,
  `slider`. Radix primitives own focus/keyboard/ARIA; `cva` owns variants.
  New-York style, dark tokens matching the existing `#141318` theme.
- **Tailwind v4** via `@tailwindcss/vite` + CSS-first `@theme inline` tokens
  in `src/index.css`. No `tailwind.config.js`, no global CSS reset beyond the
  preflight (the studio is a fresh surface; no legacy styles to protect).
- **Scope: studio only.** No library package depends on Radix/Tailwind;
  `@pixart/*` stay pure. Native elements remain where they are already the
  right tool (checkbox, color swatch buttons with custom visuals, canvas).
- New deps (all in `apps/studio`): `tailwindcss`, `@tailwindcss/vite`,
  `class-variance-authority`, `clsx`, `tailwind-merge`,
  `@radix-ui/react-{label,select,slider,slot}`, `lucide-react`.

## Consequences

- Pose state flows through Radix `Slider` `onValueChange` (real numbers, no
  string parsing, no uncontrolled drift) — the bug class that motivated this
  is gone by construction.
- Radix `Select` needs a non-empty sentinel for "unbound" (`__none__` mapped
  back to `null`) — empty-string items are unreliable.
- `paths: {"@/*": ["./src/*"]}` in the studio tsconfig for the `@/components`
  convention. TS 7 removed `baseUrl`; `paths` alone suffices under
  `moduleResolution: Bundler`.
