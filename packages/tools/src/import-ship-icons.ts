/**
 * Imports the bag pictures of the ships and of the parts one fits to them from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-ship-icons.ts /path/to/art/hd
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-ship-icons.ts <art/hd folder>');
const ICONS: Readonly<Record<string, string>> = {
  fishing_smack: 'icons/new', orchard_sloop: 'sea/icons', trading_ketch: 'sea/icons', mail_cutter: 'sea/icons',
  storm_sail: 'sea/icons', broad_rudder: 'sea/icons', copper_sheathing: 'sea/icons', stern_lantern: 'sea/icons',
};
const characters = Object.keys((await loadPalette()).colors);
const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
for (const [name, place] of Object.entries(ICONS)) {
  const asset = `icon_ship_${name}`, file = (density: 2 | 4): string => join(resolve(folder), 'out', place, `item_${name}.hd${density}.png`);
  const small = await readFile(file(2)), picture = decodePng(small);
  const cell = reduceCell({ width: picture.width, height: picture.height, rgba: new Uint32Array(new Uint8Array(picture.rgba).buffer) });
  const colours = namedColours([cell], characters);
  await writeFile(at(`detail/icons/${asset}.hd2.png`), small);
  await writeFile(at(`detail/icons/${asset}.hd4.png`), await readFile(file(4)));
  await writeFile(at(`ui/${asset}.sprite.json`), `${JSON.stringify({
    name: asset, category: 'ui', size: [picture.width / 2, picture.height / 2], anchor: [8, 15],
    frames: { base: [pixelGrid(cell, colours.named)] }, frameKinds: { base: 'state' },
    sourcePalette: colours.sourcePalette, sourcePaletteMode: 'exact', approved: true,
    importedFrom: `${asset}.hd2.png`, sourcePath: `packages/assets/detail/icons/${asset}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
