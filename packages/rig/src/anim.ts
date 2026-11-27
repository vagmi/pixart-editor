// Animation: dense per-frame poses. Step-first (pixel-art default), pure
// sampler so Node can bake frames without DOM. Sparse keyframe tracks later.
import type { Pose, Vec } from "./rig.js";

export interface Clip {
  fps: number;
  loop: boolean;
  frames: Pose[];
  /** Optional per-frame whole-sprite translation in pixels (bob, hop,
   * gallop flight). Same length as frames; missing = no offset. */
  offsets?: Vec[];
}

export function makeClip(fps: number, frames: Pose[], loop = true, offsets?: Vec[]): Clip {
  if (!Number.isInteger(fps) || fps <= 0) throw new RangeError(`fps out of range: ${fps}`);
  if (frames.length === 0) throw new Error(`empty clip. Fix: add at least one frame pose.`);
  if (offsets && offsets.length !== frames.length) {
    throw new Error(`offsets length ${offsets.length} != frames ${frames.length}. Fix: one offset per frame.`);
  }
  const clip: Clip = { fps, loop, frames: frames.map((f) => ({ ...f })) };
  if (offsets) clip.offsets = offsets.map((o) => ({ x: Math.round(o.x), y: Math.round(o.y) }));
  return clip;
}

/** Pose at time t (seconds). Out-of-range clamps unless loop is set. */
export function poseAt(clip: Clip, t: number): Pose {
  const n = clip.frames.length;
  let frame = Math.floor(t * clip.fps);
  if (clip.loop) {
    frame = ((frame % n) + n) % n;
  } else {
    frame = Math.max(0, Math.min(n - 1, frame));
  }
  return { ...clip.frames[frame] };
}

/** Bake every frame to a pose list (headless export path). */
export function bakeClip(clip: Clip): Pose[] {
  return clip.frames.map((f) => ({ ...f }));
}
