/**
 * The arches of the bridge sets for land below instead of water: the same walls with nothing in the openings, so that one sees whoever walks through, and
 * the feet of the piers as they stand on the ground under the bridge. Made from the drawings that the game has:
 *
 *   npx tsx packages/tools/src/open-bridge-arches.ts <folder> && npm run import:bible -w @orchard/tools -- <folder> props bridges
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRIDGE_KINDS, BRIDGE_PLACES } from '@orchard/sim/bridge-set';
import { assetsRoot } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';

/** What the arches hold today: three darks of the water under them, and two light rings round the piers. */
const WATER: ReadonlySet<string> = new Set(['22,46,64', '28,59,77', '35,72,91', '112,166,172', '176,214,208']);
/** Where the drawings of a place lie, when it is not with the other bridges. */
const FOLDERS: Readonly<Record<string, string>> = { fell: 'north', fortress: 'structures', palace: 'structures' };
/** Two drawn pixels to one of the game. A pier is 22 of them wide and stands on the border of two tiles. */
const TILE = 32, PIER = 11, FRAMES = 12;
const out = resolve(process.argv[2] ?? ''); if (process.argv[2] === undefined) throw new Error('Usage: open-bridge-arches <folder>');
await mkdir(out, { recursive: true });
const save = async (name: string, width: number, height: number, rgba: Uint8Array, drawing: object): Promise<void> => {
  await writeFile(join(out, `${name}.hd2.png`), encodePng(width, height, rgba));
  await writeFile(join(out, `${name}.json`), JSON.stringify({ ...drawing, variants: true, tags: ['bridge'] }));
};
for (const kind of BRIDGE_KINDS) for (const place of BRIDGE_PLACES) {
  const file = fileURLToPath(new URL(`detail/${FOLDERS[place] ?? 'bridges'}/prop_bridge_${kind}_${place}_front.hd2.png`, assetsRoot)), { width, height, rgba } = decodePng(await readFile(file));
  if (width !== FRAMES * TILE) throw new Error(`${file} is ${width} wide`);
  const open = new Uint8Array(rgba), at = (x: number, y: number): number => (y * width + x) * 4, solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < width && y < height && open[at(x, y) + 3] === 255;
  for (let index = 0; index < open.length; index += 4) if (open[index + 3] === 100 || WATER.has(`${open[index]},${open[index + 1]},${open[index + 2]}`)) open.fill(0, index, index + 4);
  // Every pier throws a short shade on the ground beside its foot. No picture reaches over the border of its tile.
  const foot = new Uint8Array(open);
  for (let x = 0; x < width; x += 1) { let low = height - 1; while (low > 96 && !solid(x, low)) low -= 1; if (low <= 98) continue;
    for (const [dx, dy] of [[0, 1], [0, 2], [2, 0], [2, 1], [4, 0], [4, -1]] as const) if (Math.floor((x + dx) / TILE) === Math.floor(x / TILE) && low + dy < height && !solid(x + dx, low + dy)) foot.set([0, 0, 0, 100], at(x + dx, low + dy)); }
  await save(`prop_bridge_${kind}_${place}_front_open`, width, height, foot, { size: [16, 64], anchor: [8, 36], frames: { base: FRAMES } });
  // Below the bridge a pier is a low dark wall: on the left border of a tile, on the right one, or on both. In the row of the front wall its foot is part
  // of the arch above, so the second three end behind it.
  const stones = [90, 94, 98].flatMap(y => [2, 5, 8].map(x => [...rgba.subarray(at(x, y), at(x, y) + 3)])).sort((a, b) => a[0]! + a[1]! + a[2]! - b[0]! - b[1]! - b[2]!), dark = stones[1]!, light = stones[5]!, wide = TILE * 6, high = 34, pier = new Uint8Array(wide * high * 4);
  for (let frame = 0; frame < 6; frame += 1) for (let y = 2; y < (frame < 3 ? high : 8); y += 1) for (let x = 0; x < TILE; x += 1) {
    const left = frame % 3 !== 1 && x < PIER, right = frame % 3 !== 0 && x >= TILE - PIER; if (!left && !right) continue;
    const edge = left ? PIER - 1 - x : x - (TILE - PIER), joint = (y + 2) % 12 === 0, colour = edge === 0 ? dark.map(value => Math.round(value * 0.6)) : joint ? dark.map(value => Math.round(value * 0.8)) : edge < 3 ? light : dark;
    pier.set([...colour, 255], (y * wide + frame * TILE + x) * 4);
  }
  await save(`prop_bridge_${kind}_${place}_pier`, wide, high, pier, { size: [16, 17], anchor: [8, 16], frames: { base: 6 } });
}
