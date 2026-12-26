/**
 * Draws the old stones on the floor of the lake (wiki: Roadmap/The First Three Places), in the form `import-island-art.ts` reads:
 *
 *   npx tsx packages/tools/src/draw-lake-stones.ts <folder>
 *   npx tsx packages/tools/src/import-island-art.ts <folder> lake_stones
 *
 * They lie flat on the water, and the lake has to look as if it covered them. So they are drawn in the lake's own colours, only darker, and wherever a
 * stone is not in shade the picture is clear: there the lake of the game shows through, with its light and its shallows. The same words draw the same picture.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { encodePng } from './assets/png.js';

const WIDTH = 272, HEIGHT = 120;
/** The water of the game over deep ground, darkened step by step, and its light over a shallow edge. */
const FACE = 0x24566a, JOINT = 0x1f4d61, HOLE = 0x1b4559, SHADE = 0x215064, RIDGE = 0x3b7680;
const hash = (x: number, y: number, seed: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const noise = (x: number, y: number, seed: number): number => {
  const a = Math.floor(x), b = Math.floor(y), ease = (t: number) => t * t * (3 - 2 * t), mix = (p: number, q: number, t: number) => p + (q - p) * t, u = ease(x - a), v = ease(y - b);
  return mix(mix(hash(a, b, seed), hash(a + 1, b, seed), u), mix(hash(a, b + 1, seed), hash(a + 1, b + 1, seed), u), v);
};
const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** The colour of one picture pixel, or null where the lake shows. Pixels go in pairs, as in all drawings of the game. */
export function lakeStoneAt(px: number, py: number): number | null {
  const x = px & ~1, y = py & ~1, left = 12, right = 272, top = 8, height = 98, ridge = 42;
  // Water bends what lies in it.
  const v = y - top + Math.round(Math.sin(y * .22 + x * .03) * .8) * 2, edge = left + (noise(y / 11, 3, 4) * 44) + Math.max(0, v - 60) * .35;
  const fallen = Math.max(0, noise(x / 15, 5, 6) - .5) * 64;
  if (x < edge || x >= right || v < 0) return null;
  // What is broken out along the foot, and the dark line where it goes into the mud.
  if (v > height - fallen) return v > height && v <= height + 6 && x > edge + 14 ? SHADE : null;
  if (Math.abs(v - ridge) < 3) return noise(x / 13, 8, 2) > .72 ? HOLE : RIDGE;
  const row = Math.floor(v / 10), bed = mod(v, 10) < 2, course = mod(x + (row % 2) * 10 + Math.floor(hash(row, 1, 7) * 3) * 2, 20) < 2, upper = v < ridge;
  if (noise(x / 17, y / 11, 9) > .7) return HOLE;
  if (v < 2 || x < edge + 2) return JOINT;
  if (bed || course) return upper ? SHADE : JOINT;
  // Single stones of the lit side lie darker; the rest of it is lake.
  if (upper) return hash(Math.floor((x + (row % 2) * 10) / 20), row, 12) > .74 ? FACE : null;
  return hash(Math.floor((x + (row % 2) * 10) / 20), row, 13) > .84 ? null : FACE;
}

const folder = process.argv[2]; if (folder === undefined) throw new Error('usage: draw-lake-stones.ts <folder>');
const rgba = new Uint8Array(WIDTH * HEIGHT * 4);
for (let y = 0; y < HEIGHT; y += 1) for (let x = 0; x < WIDTH; x += 1) { const colour = lakeStoneAt(x, y); if (colour !== null) rgba.set([colour >> 16, colour >> 8 & 255, colour & 255, 255], (y * WIDTH + x) * 4); }
await mkdir(resolve(folder), { recursive: true });
await writeFile(join(resolve(folder), 'lake-stones.hd2.png'), encodePng(WIDTH, HEIGHT, rgba));
await writeFile(join(resolve(folder), 'pieces.json'), `${JSON.stringify({ 'lake-stones': { name: 'lake stones', size: [WIDTH / 2, HEIGHT / 2], anchor: [6, 15], lit: false } })}\n`);
