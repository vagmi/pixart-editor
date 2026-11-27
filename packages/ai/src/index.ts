// @pixart/ai — provider interface + pixelize pipeline (pure).
export { downscaleArea, extractPalette, cleanupIsolated, pixelize, addOutline, keyOutBackground } from "./pixelize.js";
export { rowRuns, findLegs, detectFacingRight, dedupeLegs, groupSides, splitSideMasks, splitQuadruped } from "./segment.js";
export type { RunRow, LegTrack, LuminanceAt, QuadrupedSplit } from "./segment.js";
export type {
  GenerateRequest,
  GeneratedImage,
  ImageProvider,
  PixelizeMode,
  PixelizeOptions,
  Pixelized,
} from "./pixelize.js";
