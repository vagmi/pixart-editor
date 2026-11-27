// Chain IK posed as bone deltas. Pure: joints in, clamped deltas out.
// Callers drag a tip in pixel space; this returns the Pose to bake.
import type { BoneDef, Pose, Vec } from "./rig.js";
import { clampDelta, forwardKinematics } from "./rig.js";
import { solveFABRIK, solveTwoBone } from "./solvers.js";

function byIdOrThrow(bones: BoneDef[]): Map<string, BoneDef> {
  const byId = new Map<string, BoneDef>();
  for (const b of bones) byId.set(b.id, b);
  for (const b of bones) {
    if (b.parent !== null && !byId.has(b.parent)) {
      throw new Error(`bone ${b.id} has unknown parent ${b.parent}. Fix: add the parent bone first.`);
    }
  }
  return byId;
}

/**
 * Movable chain above a tip: walk up while bones have positive length.
 * A zero-length bone (e.g. the body root) pins the base instead of solving.
 * Returns ids root-first. Throws Fix: on unknown ids or zero-length tips.
 */
export function movableChain(bones: BoneDef[], tipId: string): string[] {
  const byId = byIdOrThrow(bones);
  if (!byId.has(tipId)) throw new Error(`unknown bone ${tipId}. Fix: check the chain ids.`);
  const chain: string[] = [];
  let cur: string | null = tipId;
  while (cur !== null) {
    const b: BoneDef = byId.get(cur)!;
    if (b.length <= 0) break;
    chain.unshift(cur);
    cur = b.parent;
  }
  if (chain.length === 0) throw new Error(`bone ${tipId} cannot move. Fix: drag a bone with length > 0.`);
  return chain;
}

/**
 * Solve a tip drag to clamped pose deltas. Two-bone chains use the analytic
 * solver (limit-aware); longer chains use FABRIK with snapped joints, then
 * convert positions back to angles. Unmentioned bones keep their pose.
 */
export function solveChainToPose(
  bones: BoneDef[],
  pose: Pose,
  chain: string[],
  target: Vec,
  origin: Vec = { x: 0, y: 0 },
): Pose {
  if (chain.length === 0) throw new Error(`empty chain. Fix: pass at least one bone id.`);
  const byId = byIdOrThrow(bones);
  for (const id of chain) {
    const b = byId.get(id);
    if (!b) throw new Error(`unknown bone ${id}. Fix: check the chain ids.`);
    if (b.length <= 0) throw new Error(`bone ${id} has no length. Fix: solve with bones of length > 0.`);
  }
  const fk = forwardKinematics(bones, pose, origin);
  const joints: Vec[] = [{ ...fk[chain[0]!]!.base }];
  for (const id of chain) joints.push({ ...fk[id]!.tip });
  const lengths = chain.map((id) => byId.get(id)!.length);
  const out: Pose = { ...pose };

  if (chain.length === 2) {
    const { angles } = solveTwoBone(joints[0]!, lengths[0]!, lengths[1]!, target);
    chain.forEach((id, i) => {
      const b = byId.get(id)!;
      out[id] = clampDelta(b, angles[i]! - b.restAngle);
    });
    return out;
  }
  const solved = solveFABRIK(joints, lengths, target, { snap: true });
  chain.forEach((id, i) => {
    const b = byId.get(id)!;
    const a = solved[i]!;
    const c = solved[i + 1]!;
    out[id] = clampDelta(b, Math.atan2(c.y - a.y, c.x - a.x) - b.restAngle);
  });
  return out;
}
