// @pixart/io — pure entry: shared types only. Bytes in/out live in
// platform entries: ./node (pngjs) and ./browser (platform decode, studio).
export interface DecodedPNG {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}
