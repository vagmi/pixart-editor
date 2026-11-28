// @pixart/ai — provider interface + pixelize pipeline (pure).
export { downscaleArea, extractPalette, cleanupIsolated, pixelize, addOutline, keyOutBackground, estimateBackdrop, colorEdges } from "./pixelize.js";
export {
  rowRuns, findLegs, detectFacingRight, dedupeLegs, groupSides, splitSideMasks, splitQuadruped,
  findBipedLegs, splitBiped,
} from "./segment.js";
export type { RunRow, LegTrack, LuminanceAt, QuadrupedSplit, BipedSplit } from "./segment.js";
export {
  QUADRUPED_SUBJECTS, HUMANOID_SUBJECTS, MONSTER_SUBJECTS, ITEM_SUBJECTS, OBSTACLE_SUBJECTS, SCENE_SUBJECTS, SCENE_ASPECTS, sceneDims, buildScenePrompt, isScene, KINDS, kindInfo, isRigged, presetFor, STYLES, PROPORTIONS, SIZES, VIEWS, DETAIL_HINTS, DEFAULT_SPEC,
  subjectsFor, validateSpec, subjectPhrase, buildPrompt, describeSpec, slugify, guessSpec,
  cleanDescription, buildEnhanceRequest, backdropFor,
} from "./character.js";
export type {
  CharacterSpec, CharacterKind, KindInfo, SceneAspect, CharacterView, CharacterStyle, CharacterProportions, Preset,
} from "./character.js";
export { buildCharacter, buildSimple, buildScene, buildAsset, opaqueBounds, rigPixelized, pixelizeForSpec, bakeAnimation, scaleMask, SEGMENT_SIZE } from "./build.js";
export { SEQUENCE_TEMPLATES, templatesFor, templateFrames, sequenceFramePrompt, buildSequence, unifyPalettes, gridFromBase, renderOnGrid } from "./sequence.js";
export type { SequenceTemplate, SequenceFrames, RenderInput, AnimationEnd, Grid, Rect, GridFrames } from "./sequence.js";
export { EFFECTS, isEffectId, normalizeEffects, parseHexColor, makeManifest, phaserSnippet, phaserTypes, pascal } from "./effects.js";
export type { EffectId, EffectDef, PhaserManifest, PhaserAnimation } from "./effects.js";
export type { BuiltCharacter, BuiltLayer } from "./build.js";
export type {
  GenerateRequest,
  GeneratedImage,
  ImageProvider,
  PixelizeMode,
  PixelizeOptions,
  Pixelized,
} from "./pixelize.js";
