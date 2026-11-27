// @pixart/ai — provider interface + pixelize pipeline (pure).
export { downscaleArea, extractPalette, cleanupIsolated, pixelize, addOutline, keyOutBackground, estimateBackdrop } from "./pixelize.js";
export {
  rowRuns, findLegs, detectFacingRight, dedupeLegs, groupSides, splitSideMasks, splitQuadruped,
  findBipedLegs, splitBiped,
} from "./segment.js";
export type { RunRow, LegTrack, LuminanceAt, QuadrupedSplit, BipedSplit } from "./segment.js";
export {
  QUADRUPED_SUBJECTS, HUMANOID_SUBJECTS, STYLES, PROPORTIONS, SIZES, VIEWS, DETAIL_HINTS, DEFAULT_SPEC,
  subjectsFor, validateSpec, subjectPhrase, buildPrompt, describeSpec, slugify, guessSpec,
  cleanDescription, buildEnhanceRequest, backdropFor,
} from "./character.js";
export type {
  CharacterSpec, CharacterKind, CharacterView, CharacterStyle, CharacterProportions, Preset,
} from "./character.js";
export { buildCharacter, rigPixelized, pixelizeForSpec, bakeAnimation, scaleMask, SEGMENT_SIZE } from "./build.js";
export type { BuiltCharacter, BuiltLayer } from "./build.js";
export type {
  GenerateRequest,
  GeneratedImage,
  ImageProvider,
  PixelizeMode,
  PixelizeOptions,
  Pixelized,
} from "./pixelize.js";
