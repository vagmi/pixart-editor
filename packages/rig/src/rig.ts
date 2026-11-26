// Bone graph + forward kinematics. Pixel space, y-down, angles in radians:
// 0 = +x, positive = clockwise (screen-natural). All pure functions.

export interface Vec {
  x: number;
  y: number;
}

export interface BoneDef {
  id: string;
  parent: string | null;
  /** Rest absolute angle (radians). */
  restAngle: number;
  length: number;
  /** Rest offset from the parent tip (world axes). Lets siblings pivot apart. */
  offset?: Vec;
  /** Clamp range for pose deltas (radians). */
  minAngle: number;
  maxAngle: number;
}

/** Bone id -> angle delta from rest (radians). Missing = 0. */
export type Pose = Record<string, number>;

export interface BonePlacement {
  base: Vec;
  tip: Vec;
  /** Absolute angle after clamping. */
  angle: number;
}

export function clampDelta(bone: BoneDef, delta: number): number {
  return Math.max(bone.minAngle, Math.min(bone.maxAngle, delta));
}

function orderBones(bones: BoneDef[]): BoneDef[] {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const out: BoneDef[] = [];
  const seen = new Set<string>();
  const visit = (b: BoneDef): void => {
    if (seen.has(b.id)) return;
    if (b.parent) {
      const p = byId.get(b.parent);
      if (!p) throw new Error(`bone ${b.id} has unknown parent ${b.parent}. Fix: add the parent bone first.`);
      visit(p);
    }
    seen.add(b.id);
    out.push(b);
  };
  for (const b of bones) visit(b);
  return out;
}

/** Absolute joint placements for a pose. Deltas are clamped to limits. */
export function forwardKinematics(bones: BoneDef[], pose: Pose, origin: Vec = { x: 0, y: 0 }): Record<string, BonePlacement> {
  const out: Record<string, BonePlacement> = {};
  for (const b of orderBones(bones)) {
    const anchor = b.parent ? out[b.parent]!.tip : origin;
    const ox = b.offset?.x ?? 0;
    const oy = b.offset?.y ?? 0;
    const base = { x: anchor.x + ox, y: anchor.y + oy };
    const angle = b.restAngle + clampDelta(b, pose[b.id] ?? 0);
    const tip = { x: base.x + Math.cos(angle) * b.length, y: base.y + Math.sin(angle) * b.length };
    out[b.id] = { base, tip, angle };
  }
  return out;
}

/** End-effector tips for a chain of bone ids (helper for solvers/tests). */
export function chainTips(bones: BoneDef[], pose: Pose, chain: string[], origin: Vec = { x: 0, y: 0 }): Vec[] {
  const fk = forwardKinematics(bones, pose, origin);
  return chain.map((id) => {
    const p = fk[id];
    if (!p) throw new Error(`unknown bone ${id}. Fix: check the chain ids.`);
    return { ...p.tip };
  });
}
