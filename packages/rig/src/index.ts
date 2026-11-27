// @pixart/rig — bones, IK solvers, clip sampler.
export { forwardKinematics, chainTips, clampDelta } from "./rig.js";
export type { Vec, BoneDef, Pose, BonePlacement } from "./rig.js";
export { solveFABRIK, solveTwoBone } from "./solvers.js";
export type { SolveOptions, TwoBoneSolution } from "./solvers.js";
export { makeClip, poseAt, bakeClip } from "./anim.js";
export type { Clip } from "./anim.js";
export { bakePose, bakeClipFrames, translateBuffer } from "./bake.js";
export type { SkinBinding } from "./bake.js";
export { movableChain, solveChainToPose } from "./ik.js";
