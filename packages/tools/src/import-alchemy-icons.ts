/**
 * Imports pictures of what comes from the Alchemy Bench (wiki: Roadmap/Chemistry). Give the folder with pairs of
 * `<name>.hd2.png` (32x32) and `<name>.hd4.png` (64x64), and the names:
 *
 *   npx tsx packages/tools/src/import-alchemy-icons.ts <folder> item_alchemy_dregs
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder, ...names] = process.argv.slice(2);
if (folder === undefined || names.length === 0) throw new Error('usage: import-alchemy-icons.ts <folder> <name>...');
const characters = Object.keys((await loadPalette()).colors);
const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
for (const name of names) {
  if (!/^item_[a-z0-9_]+$/u.test(name)) throw new Error(`not the name of an item picture: ${name}`);
  for (const density of [2, 4] as const) {
    const picture = decodePng(await readFile(join(resolve(folder), `${name}.hd${density}.png`)));
    if (picture.width !== 16 * density || picture.height !== 16 * density) throw new Error(`${name}: must be ${16 * density} pixels wide and high`);
    await writeFile(at(`detail/icons/${name}.hd${density}.png`), encodePng(picture.width, picture.height, new Uint8Array(picture.rgba)));
    if (density === 4) continue;
    const cell = reduceCell({ width: 32, height: 32, rgba: new Uint32Array(new Uint8Array(picture.rgba).slice().buffer) }), { named, sourcePalette } = namedColours([cell], characters);
    await writeFile(at(`props/${name}.sprite.json`), `${JSON.stringify({
      name, category: 'props', size: [16, 16], anchor: [8, 14], frames: { base: [pixelGrid(cell, named)] }, frameKinds: { base: 'state' }, lintAllow: ['sparkle'], tags: ['alchemy'],
      placement: { layer: 'object', builderAvailable: false, blocksMovement: false }, sourcePalette, sourcePaletteMode: 'exact', approved: true,
      importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    }, null, 2)}\n`);
  }
}
