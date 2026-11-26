// @pixart/io — pure PNG codec. Node helpers live in ./node and ./project
// (separate entries so browser bundles never pull in node:zlib / node:fs).
export { encodePNG, decodePNG, crc32 } from "./png.js";
export type { Inflate, Deflate, DecodedPNG } from "./png.js";
