/**
 * Imports the large pictures that stand in the well of a machine window from the art folder of ART-D1:
 *
 *   npm run import:kit-hero -w @orchard/tools -- /path/to/art/hd crucible
 *
 * Writes `packages/assets/detail/ui/ui_orchard_kit_hero_<name>.hd2.png` (the approved drawing), the same strip at half
 * size in `art/custom/ui-kit` and its sprite in `packages/assets/ui`. `kit-manifest.ts` and `UI_MACHINE_HEROES` name it.
 */
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { workspaceRoot } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder, ...names] = process.argv.slice(2);
if (folder === undefined || names.length === 0) throw new Error('Usage: import:kit-hero -- <art/hd folder> <name>...');
const SYMBOLS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&*+,-/:;<=>?@^_|~';
const hex = (colour: number): string => `#${[colour & 255, colour >>> 8 & 255, colour >>> 16 & 255].map(part => part.toString(16).padStart(2, '0')).join('')}`;

for (const name of names) {
  const source = join(resolve(folder), 'out/uikit/fires', `hero_${name}`), asset = `ui_orchard_kit_hero_${name}`;
  const { size: [wide, high], frames } = JSON.parse(await readFile(`${source}.json`, 'utf8')) as { size: [number, number]; frames: Record<string, number> };
  const png = decodePng(await readFile(`${source}.hd2.png`)), pixels = new Uint32Array(png.rgba.slice().buffer), total = Object.values(frames).reduce((sum, count) => sum + count, 0);
  if (png.width !== total * wide || png.height !== high) throw new Error(`${name} is ${png.width}x${png.height}; ${total} frames need ${total * wide}x${high}`);
  const width = wide / 2, height = high / 2;
  const cells = Array.from({ length: total }, (_, index) => {
    const rgba = new Uint32Array(wide * high);
    for (let y = 0; y < high; y += 1) rgba.set(pixels.subarray(y * png.width + index * wide, y * png.width + (index + 1) * wide), y * wide);
    return reduceCell({ width: wide, height: high, rgba });
  });
  const colours = [...new Set(cells.flatMap(cell => [...cell.rgba]))].filter(colour => colour !== 0).sort((a, b) => hex(a).localeCompare(hex(b)));
  if (colours.length > SYMBOLS.length) throw new Error(`${name} has ${colours.length} colours`);
  const symbol = new Map(colours.map((colour, index) => [colour, SYMBOLS[index]!])), strip = new Uint32Array(width * total * height);
  cells.forEach((cell, index) => { for (let y = 0; y < height; y += 1) strip.set(cell.rgba.subarray(y * width, (y + 1) * width), y * width * total + index * width); });
  await writeFile(new URL(`art/custom/ui-kit/${asset}.png`, workspaceRoot), encodePng(width * total, height, new Uint8Array(strip.buffer)));
  await copyFile(`${source}.hd2.png`, new URL(`packages/assets/detail/ui/${asset}.hd2.png`, workspaceRoot));
  let next = 0;
  const groups = Object.entries(frames).map(([group, count]) => [group, cells.slice(next, next += count).map(cell =>
    Array.from({ length: height }, (_, y) => Array.from(cell.rgba.subarray(y * width, (y + 1) * width), colour => symbol.get(colour) ?? '.').join('')))] as const);
  await writeFile(new URL(`packages/assets/ui/${asset}.sprite.json`, workspaceRoot), `${JSON.stringify({
    name: asset, category: 'ui', size: [width, height], anchor: [width / 2, height / 2], frames: Object.fromEntries(groups),
    fps: 8,
    frameKinds: Object.fromEntries(groups.map(([group, list]) => [group, list.length > 1 ? 'animation' : 'state'])),
    sourcePalette: Object.fromEntries(colours.map((colour, index) => [SYMBOLS[index]!, hex(colour)])), sourcePaletteMode: 'exact',
    importedFrom: `${asset}.png`, sourcePath: `art/custom/ui-kit/${asset}.png`, uiSizing: 'fixed', approved: true,
    tags: ['ui.machine', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
  console.log(`Imported ${asset}: ${total} pictures of ${width}x${height}, ${colours.length} colours`);
}
