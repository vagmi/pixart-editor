export type RGBA = [r: number, g: number, b: number, a?: number];
export interface Palette {
    readonly size: number;
    colors(): RGBA[];
    add(color: RGBA): number;
    get(index: number): RGBA;
    nearestIndex(color: RGBA): number;
}
export interface PixelBuffer {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8Array;
    get(x: number, y: number): number;
    set(x: number, y: number, index: number): void;
    fillRect(x: number, y: number, w: number, h: number, index: number): void;
    blit(src: PixelBuffer, dx: number, dy: number): void;
    flipHorizontal(): void;
    clone(): PixelBuffer;
    toRGBA(palette: Palette): Uint8ClampedArray;
}
export type BlendMode = "normal";
export interface Layer {
    name: string;
    visible: boolean;
    opacity: number;
    blend: BlendMode;
    buffer: PixelBuffer;
}
export interface LayerStack {
    readonly layers: Layer[];
    addLayer(name: string, fillIndex?: number): Layer;
    removeLayer(name: string): void;
    moveLayer(name: string, toIndex: number): void;
    composite(): PixelBuffer;
    toRGBA(): Uint8ClampedArray;
}
export declare function mulberry32(seed?: number): () => number;
export declare function makePalette(colors?: RGBA[]): Palette;
export declare function makePixelBuffer(width: number, height: number, fillIndex?: number): PixelBuffer;
export declare function makeLayerStack(width: number, height: number, palette: Palette): LayerStack;
