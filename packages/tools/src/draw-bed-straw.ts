/**
 * Draws the straw that lies over a bed in winter (wiki: Roadmap/A Much Longer Day): four loose mats, so that a row does not repeat.
 *
 *   npx tsx packages/tools/src/draw-bed-straw.ts
 *
 * The colours are the ramp REED of the Art Bible. The same words draw the same picture.
 */
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const REED = [0x2a1a1c, 0x50361f, 0x7a5628, 0xa37b38, 0xc8a154, 0xe4c67c, 0xf8e6ae], SHADOW = 0x64000000, SEEDS = [11, 29, 47, 83], STALKS = [34, 30, 17];
const abgr = (colour: number): number => (0xff000000 | (colour & 255) << 16 | colour & 0xff00 | colour >> 16) >>> 0;
/** The same numbers on every machine. */
const dice = (seed: number) => (): number => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; const h = Math.imul(seed ^ (seed >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32; };
/** One covered bed, 32 by 32: a loose mat of stalks that lie mostly along the row, thin at the edge, open where the plant stands. */
export function strawMat(seed: number): readonly (readonly number[])[] {
  const roll = dice(seed), px = Array.from({ length: 32 }, () => Array<number>(32).fill(-1));
  const wob = Array.from({ length: 16 }, () => roll() * 3.4);
  const inside = (x: number, y: number): boolean => { const a = Math.atan2(y - 16.5, x - 15.5), k = wob[Math.floor((a + Math.PI) / (2 * Math.PI) * 15.99)]!;
    return (Math.abs(x - 15.5) / (15 - k * .7)) ** 2.7 + (Math.abs(y - 17) / (12.6 - k * .6)) ** 2.7 <= 1; };
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (inside(x, y)) px[y]![x] = 2;
  // Single stalks stick out over the edge.
  const near = (x: number, y: number): boolean => ([[0, 0], [3, 0], [-3, 0], [0, 2], [0, -2]] as const).some(([dx, dy]) => inside(x + dx, y + dy));
  const stalk = (x: number, y: number, long: number, slope: number, tone: number): void => { for (let i = 0; i < long; i++) { const X = Math.round(x + i), Y = Math.round(y + i * slope);
    if (X < 0 || Y < 2 || X > 31 || Y > 31) continue;
    if (!near(X, Y)) continue;
    px[Y]![X] = i === 0 ? tone - 1 : tone;
    if (Y + 1 < 32 && px[Y + 1]![X]! >= 3 && roll() < .55) px[Y + 1]![X] = 2; } };
  // From the back to the front, so that each lies upon the one before.
  for (let layer = 0; layer < 3; layer++) for (let n = 0; n < STALKS[layer]!; n++) {
    const y = 4 + (n / STALKS[layer]!) * 25 + roll() * 3 - 1, x = roll() * 27 - 1, long = 5 + Math.floor(roll() * 7);
    stalk(x, y, long, (roll() - .5) * 1.1, layer + 3);
  }
  for (let n = 0; n < 5; n++) stalk(3 + roll() * 20, 5 + roll() * 19, 4 + Math.floor(roll() * 3), (roll() - .5) * .8, 6);
  // Room for the stem, and the dark side of the mat: below and to the right.
  for (let y = 17; y < 22; y++) for (let x = 12; x < 20; x++) if (((x - 15.5) / 4) ** 2 + ((y - 19.2) / 2.2) ** 2 < 1) px[y]![x] = y < 19 ? 1 : 2;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { if (px[y]![x]! < 0) continue;
    const below = y === 31 || px[y + 1]![x]! < 0, right = x === 31 || px[y]![x + 1]! < 0; if (below && inside(x, y)) px[y]![x] = px[y]![x]! > 3 ? 2 : 1; else if (right && px[y]![x]! > 2) px[y]![x] = px[y]![x]! - 1; }
  return px;
}

/** All four beside each other, 32 pixels each. */
export function strawSheet(): Uint32Array {
  const sheet = new Uint32Array(SEEDS.length * 32 * 32);
  SEEDS.forEach((seed, index) => { const mat = strawMat(seed); mat.forEach((row, y) => row.forEach((step, x) => {
    if (step >= 0) sheet[y * SEEDS.length * 32 + index * 32 + x] = abgr(REED[step]!);
    else if (y > 0 && mat[y - 1]![x]! >= 0) sheet[y * SEEDS.length * 32 + index * 32 + x] = SHADOW;
  })); });
  return sheet;
}

async function main(): Promise<void> {
  const name = 'prop_bed_straw', sheet = strawSheet(), width = SEEDS.length * 32, file = `detail/farm/${name}.hd2.png`;
  const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
  const cells = SEEDS.map((_, index) => reduceCell({ width: 32, height: 32,
    rgba: Uint32Array.from({ length: 32 * 32 }, (_none, i) => { const colour = sheet[(i >> 5) * width + index * 32 + (i & 31)]!; return colour === SHADOW ? 0 : colour; }) }));
  const colours = namedColours(cells, Object.keys((await loadPalette()).colors).filter(character => character !== 'S'));
  await writeFile(at(file), encodePng(width, 32, new Uint8Array(sheet.buffer)));
  await writeFile(at(`props/${name}.sprite.json`), `${JSON.stringify({
    name, category: 'props', size: [16, 16], anchor: [8, 15], frames: { base: cells.map(cell => pixelGrid(cell, colours.named)) }, frameKinds: { base: 'variant' },
    sourcePalette: colours.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/${file}`,
    tags: ['prop.farm', 'source.orchard_original'], placement: { layer: 'object', blocksMovement: false, builderAvailable: false },
  }, null, 2)}\n`);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
