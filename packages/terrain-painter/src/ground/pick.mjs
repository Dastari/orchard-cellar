/**
 * Which land a whole tile shows where several share it. Ground, the lip of a wall and everything else that must agree with the ground ask here.
 * Shares are kept: of many tiles where a land has .25, a quarter show it, in patches and drifts a few tiles wide.
 */
import { noise2 } from './fields.mjs';
const seeds = new Map();
/** From the name alone, so a new land in the table changes nothing on old maps. */
export const seedOf = name => { let s = seeds.get(name); if (s === undefined) { s = 7; for (let i = 0; i < name.length; i++) s = (Math.imul(s, 31) + name.charCodeAt(i)) & 0x3fff; seeds.set(name, s = 900 + s); } return s; };
/** Noise in tiles, stretched a little so patches lie as drifts and fingers and not as dots. */
export const drift = (x, y, size, s) => noise2(x * 32 + y * 11, y * 40 - x * 7, size * 32, s) * .74 + noise2(x * 32, y * 32, size * 13, s + 40) * .26;
/** k: [{ land, share }], shares add up to 1, any order; or one name. much, size: how strongly and how coarsely the place decides. -> the entry that wins. */
export function choose(k, x, y, much = 2.7, size = 1.7) { let best = k[0], top = -9; if (k.length > 1) for (const e of k) { const v = e.share + (drift(x, y, size, seedOf(e.land)) - .5) * much; if (v > top || v === top && e.land < best.land) { top = v; best = e; } } return best; }
export const tileLand = (k, x, y) => typeof k === 'string' ? k : choose(k, x, y).land;
