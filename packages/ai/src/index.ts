// @pixart/ai — provider interface + pixelize pipeline (pure).
export { downscaleArea, extractPalette, cleanupIsolated, pixelize, addOutline } from "./pixelize.js";
export type {
  GenerateRequest,
  GeneratedImage,
  ImageProvider,
  PixelizeMode,
  PixelizeOptions,
  Pixelized,
} from "./pixelize.js";
