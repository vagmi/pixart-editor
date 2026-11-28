---
name: rig-character
description: Add or edit a 2D bone rig (FK/IK, two-bone, FABRIK) on a pixart sprite so it can be posed. Use when a character's auto-rig is missing or needs custom bones.
---

# rig-character

Add a 2D bone rig to a sprite so it can be posed with IK. Pixel space,
y-down, angles in radians (0 = +x, positive = clockwise).

## When to use

Character, creature, or prop with limbs that must move (walk, attack, wave).

## Steps

1. Load the sprite's layers (`readPixartJson` + `loadLayerPNG`) and decide
   bones. One bone per rigid part. Bind whole layers (or whole sprite) to one
   bone each — no per-pixel skinning in v0.1.

2. Define the rig (parents listed before children is fine, any order works):

```js
import { forwardKinematics, solveTwoBone, solveFABRIK, bakePose } from "pixart-editor/rig";

const bones = [
  { id: "body", parent: null, restAngle: 0, length: 0, minAngle: 0, maxAngle: 0 },
  { id: "upper", parent: "body", restAngle: 0, length: 10, minAngle: -Math.PI, maxAngle: Math.PI },
  { id: "fore", parent: "upper", restAngle: 0, length: 8, minAngle: 0, maxAngle: Math.PI },
];
```

3. Pose with IK. Two-bone analytic for arms/legs, FABRIK for longer chains:

```js
const target = { x: 14, y: 6 };
const s = solveTwoBone({ x: 0, y: 0 }, 10, 8, target);
const pose = s.reachable ? { upper: s.angles[0], fore: s.angles[1] - s.angles[0] } : { upper: 0, fore: 0 };
// angles from solveTwoBone are absolute; pose deltas are rest-relative,
// so subtract restAngle per bone (rest is 0 above, no-op here).
```

FABRIK (positions; convert back to angles yourself if you need deltas):

```js
const pts = solveFABRIK([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 18, y: 0 }], [10, 8], target, { snap: true });
```

4. Check the pose before baking: `forwardKinematics(bones, pose)` gives
   base/tip per bone. Deltas outside `[minAngle, maxAngle]` are clamped.

5. Bake to pixels (rigid, nearest-neighbor, integer output):

```js
const flat = bakePose(stack, bones, {}, pose, [{ layer: "arm", bone: "fore" }]);
```

`rest` (`{}` = all-zero deltas) is the authored pose; `stack` is a
`makeLayerStack` with the sprite's buffers; unbound layers pass through.

6. Persist the rig: store `bones` + `bindings` in `sprite.pixart.json`
   (`rig: { bones, bindings }`) via `writePixartJson`.

## Rules

- `snap: true` on FABRIK targets for pixel output (avoids shimmer).
- Unreachable targets stretch straight — check `reachable` (2-bone) or compare
  tip distance (FABRIK) and either accept or move the target.
- Joint limits clamp silently — if a pose looks wrong, inspect `angle` in the
  FK output, not the solver.
