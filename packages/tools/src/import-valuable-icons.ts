/**
 * Imports the bag pictures of the fine things for house and table from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-valuable-icons.ts /path/to/pictures
 *   npx tsx packages/tools/src/import-valuable-icons.ts /path/to/pictures watch_eye,utility_hook_pick   (others drawn the same way)
 *
 * Each thing is drawn twice there, `icon_valuable_<kind>.hd2.png` (32 px) and `.hd4.png` (64 px). Both go in as they are;
 * the 16 px picture is the 32 px drawing at half size in its own colours.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder, kinds = 'valuable'] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-valuable-icons.ts <folder of pictures>');
const characters = Object.keys((await loadPalette()).colors);
const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
async function drawing(file: string, side: number) {
  const { width, height, rgba } = decodePng(await readFile(join(resolve(folder!), file))), pixels = new Uint32Array(rgba.slice().buffer);
  if (width !== side || height !== side) throw new Error(`${file} is ${width}x${height}, expected ${side}x${side}`);
  if (pixels.some(colour => colour >>> 24 !== 0 && colour >>> 24 !== 255)) throw new Error(`${file} has a half transparent pixel`);
  return { width, height, rgba: pixels };
}
const names = (await readdir(resolve(folder))).filter(file => new RegExp(`^icon_(?:${kinds.split(',').join('|')})[a-z0-9_]*\\.hd2\\.png$`, 'u').test(file)).map(file => file.slice(0, -'.hd2.png'.length)).sort();
for (const name of names) {
  const double = await drawing(`${name}.hd2.png`, 32), quad = await drawing(`${name}.hd4.png`, 64);
  for (const [scale, cell] of [[2, double], [4, quad]] as const) {
    await writeFile(at(`detail/icons/${name}.hd${scale}.png`), encodePng(cell.width, cell.height, new Uint8Array(cell.rgba.buffer)));
  }
  const small = reduceCell(double), { named, sourcePalette } = namedColours([small], characters);
  await writeFile(at(`ui/${name}.sprite.json`), `${JSON.stringify({
    name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(small, named)] }, frameKinds: { base: 'state' },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
console.log(`Imported ${names.length} pictures`);
