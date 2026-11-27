// Bake a pose to pixels: rigid region skinning. Each bound layer moves with
// its bone (rotate + translate about the bone base, nearest-neighbor, integer
// output). Unbound layers copy through. Pure + deterministic.
import type { LayerStack, PixelBuffer } from "@pixart/core";
import { makePixelBuffer } from "@pixart/core";
import type { BoneDef, Pose, Vec } from "./rig.js";
import type { Clip } from "./anim.js";
import { forwardKinematics } from "./rig.js";

export interface SkinBinding {
  layer: string;
  bone: string;
}

function bakeLayer(src: PixelBuffer, rest: { x: number; y: number; angle: number }, posed: { x: number; y: number; angle: number }): PixelBuffer {
  const out = makePixelBuffer(src.width, src.height, 0);
  const d = posed.angle - rest.angle;
  const cos = Math.cos(-d);
  const sin = Math.sin(-d);
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const dx = x - posed.x;
      const dy = y - posed.y;
      const sx = Math.round(rest.x + dx * cos - dy * sin);
      const sy = Math.round(rest.y + dx * sin + dy * cos);
      out.set(x, y, src.get(sx, sy));
    }
  }
  return out;
}

export function bakePose(
  stack: LayerStack,
  bones: BoneDef[],
  rest: Pose,
  pose: Pose,
  bindings: SkinBinding[],
  origin: Vec = { x: 0, y: 0 },
): PixelBuffer {
  const restFk = forwardKinematics(bones, rest, origin);
  const posedFk = forwardKinematics(bones, pose, origin);
  const bound = new Map(bindings.map((b) => [b.layer, b.bone]));
  const out = makePixelBuffer(stack.layers[0]?.buffer.width ?? 1, stack.layers[0]?.buffer.height ?? 1, 0);

  for (const layer of stack.layers) {
    if (!layer.visible) continue;
    const boneId = bound.get(layer.name);
    if (!boneId) {
      out.blit(layer.buffer, 0, 0);
      continue;
    }
    const r = restFk[boneId];
    const p = posedFk[boneId];
    if (!r || !p) throw new Error(`binding to unknown bone ${boneId}. Fix: bind to a bone id in the rig.`);
    const moved = bakeLayer(layer.buffer, { x: r.base.x, y: r.base.y, angle: r.angle }, { x: p.base.x, y: p.base.y, angle: p.angle });
    for (let y = 0; y < out.height; y++) {
      for (let x = 0; x < out.width; x++) {
        const v = moved.get(x, y);
        if (v !== 0) out.set(x, y, v);
      }
    }
  }
  return out;
}

/** Integer whole-buffer translation; pixels shifted off-canvas are dropped. */
export function translateBuffer(src: PixelBuffer, dx: number, dy: number): PixelBuffer {
  const ix = Math.round(dx);
  const iy = Math.round(dy);
  if (ix === 0 && iy === 0) return src;
  const out = makePixelBuffer(src.width, src.height, 0);
  out.blit(src, ix, iy);
  return out;
}

/**
 * Bake every frame of a clip, applying `clip.offsets[i]` as a post-bake
 * translation. (Passing a per-frame `origin` to bakePose does NOT move the
 * sprite: rest and posed FK share the origin, so it cancels out.)
 */
export function bakeClipFrames(
  stack: LayerStack,
  bones: BoneDef[],
  bindings: SkinBinding[],
  clip: Clip,
  origin: Vec = { x: 0, y: 0 },
): PixelBuffer[] {
  return clip.frames.map((pose, i) => {
    const flat = bakePose(stack, bones, {}, pose, bindings, origin);
    const o = clip.offsets?.[i];
    return o ? translateBuffer(flat, o.x, o.y) : flat;
  });
}
