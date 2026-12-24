/** Ways made of the rock and ash of a volcanic land: a trodden track, a broken old road, and whole slabs. */
export const WAYS: readonly string[];
/** Lays the ways of one square over its finished ground, 512 x 512 px RGBA, and gives the same bytes back. `way` is asked five tiles round the square. */
export function overWays(data: Uint8ClampedArray, x0: number, y0: number, way: (x: number, y: number) => string | null): Uint8ClampedArray;
/** A small piece of such a way on ash, w x h tiles of 32 px, for the picture of a brush. */
export function waySample(name: string, w: number, h: number): { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray };
