/**
 * Imports the emblems of the trades in the Journeyman tree from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-trade-skills.ts /path/to/pictures
 *
 * Each emblem is drawn twice there, `icon_skill_<id>.hd2.png` (32 px) and `.hd4.png` (64 px). Both go in as they are. The 16 px picture is
 * the 32 px drawing at half size; all of them stand together on `art/custom/trades-skills.png`, one row for each trade.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SKILL_NODE_DEFINITIONS } from '@orchard/sim';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette, workspaceRoot } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-trade-skills.ts <folder of pictures>');
const characters = Object.keys((await loadPalette()).colors), SHEET = 'art/custom/trades-skills.png';
const at = (path: string, root: URL): string => fileURLToPath(new URL(path, root));
async function drawing(file: string, side: number) {
  const { width, height, rgba } = decodePng(await readFile(join(resolve(folder!), file)));
  if (width !== side || height !== side) throw new Error(`${file} is ${width}x${height}, expected ${side}x${side}`);
  return { width, height, rgba: new Uint32Array(rgba.slice().buffer) };
}
const rows = ['leather', 'tailoring', 'jewels', 'woodwork', 'smithing'].map(trade => SKILL_NODE_DEFINITIONS.filter(node => node.specialization === trade).map(node => node.id));
const columns = Math.max(...rows.map(row => row.length)), sheet = new Uint32Array(columns * 16 * rows.length * 16);
for (const [row, ids] of rows.entries()) for (const [column, id] of ids.entries()) {
  const name = `icon_skill_${id}`, double = await drawing(`${name}.hd2.png`, 32), quad = await drawing(`${name}.hd4.png`, 64);
  for (const [scale, cell] of [[2, double], [4, quad]] as const) await writeFile(at(`detail/icons/${name}.hd${scale}.png`, assetsRoot), encodePng(cell.width, cell.height, new Uint8Array(cell.rgba.buffer)));
  const small = reduceCell(double), { named, sourcePalette } = namedColours([small], characters);
  for (let y = 0; y < 16; y++) sheet.set(small.rgba.subarray(y * 16, y * 16 + 16), (row * 16 + y) * columns * 16 + column * 16);
  await writeFile(at(`ui/${name}.sprite.json`, assetsRoot), `${JSON.stringify({
    name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(small, named)] }, frameKinds: { base: 'state' },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: 'trades-skills.png', sourcePath: SHEET, sourceRegion: [column * 16, row * 16, 16, 16],
    tags: ['ui.icon', 'ui.skill', `skill.${id}`, 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
await writeFile(at(SHEET, workspaceRoot), encodePng(columns * 16, rows.length * 16, new Uint8Array(sheet.buffer)));
console.log(`Imported ${rows.flat().length} emblems`);
