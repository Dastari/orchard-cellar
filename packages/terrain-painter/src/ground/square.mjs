/** The one door for the game and Studio: a map square of 16 x 16 tiles as 512 x 512 px, RGBA bytes. No canvas, no files, no other family. */
import { ground } from './ground.mjs'; import { T } from './fields.mjs';
/** Raise this with every change that alters a px. It belongs into the key of a stored picture. */
export const VERSION = 3, SIDE = 16, NEAR = 5;
/** What the painter calls each biome of the map. Forest, highland, ridge and valley get ground of their own (proposal, see Owner Questions#Ground); put 'grass' there to keep today's look. */
export const BIOME_KIND = { water: 'sea', oasis_water: 'fresh', freshwater: 'fresh', waterfall: 'fresh', beach: 'sand', coastal_cliff: 'sand', desert_shore: 'dsand', plains: 'grass', meadow: 'grass', forest: 'forest', highland: 'heath', ridge: 'heath', valley: 'lush', oasis: 'dry', savanna: 'dry', desert: 'desert', desert_ridge: 'desert', dirt_terrace: 'dirt', dirt_ridge: 'dirt', volcanic_ash: 'ash', black_beach: 'blackbeach', cave_floor: 'cave' };
/**
 * kindAt(x, y): kind of a map tile. quietAt(x, y): true where a field, path or paving tile is laid on top; the picture is one flat colour there.
 * Reads NEAR tiles round the square, so the key of a picture is what these 26 x 26 tiles answer, plus VERSION. Open water stays clear.
 */
export function groundSquare(kindAt, x0, y0, quietAt) {
  const N = SIDE + NEAR * 2, X = x0 - NEAR, Y = y0 - NEAR, O = { width: N * T, height: N * T, data: new Uint8ClampedArray(N * N * T * T * 4) }; ground(O, { x0: X, y0: Y, w: N, h: N, kind: (x, y) => kindAt(x + X, y + Y), level: () => 0, keep: [NEAR * T, NEAR * T, (NEAR + SIDE) * T, (NEAR + SIDE) * T], ...(quietAt ? { quiet: (x, y) => quietAt(x + X, y + Y) } : {}) }, { game: true });
  const R = new Uint8ClampedArray(SIDE * SIDE * T * T * 4); for (let y = 0; y < SIDE * T; y++) { const o = ((y + NEAR * T) * O.width + NEAR * T) * 4; R.set(O.data.subarray(o, o + SIDE * T * 4), y * SIDE * T * 4); } return R;
}
