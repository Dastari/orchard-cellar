/** Grounds of a volcanic land. `lava` runs, `lavalake` lies still. */
export const KINDS: readonly string[];
/** 512 x 512 px, RGBA, of one map square. Open water stays clear. Reads five tiles round the square. `way`: a made way of `ways.mjs`; over lava it is a bridge. */
export function emberSquare(kind: (x: number, y: number) => string, x0: number, y0: number, quiet?: (x: number, y: number) => boolean, way?: (x: number, y: number) => string | null): Uint8ClampedArray;
/** The pixels that shine by themselves, all others clear. null when nothing shines. `veiled`: fire behind steam and crust counts too. */
export function glowing(data: Uint8ClampedArray, veiled?: boolean): Uint8ClampedArray | null;
