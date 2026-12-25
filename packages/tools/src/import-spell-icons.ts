/**
 * Icons of magic (wiki: Systems/Spells) from the art folder of ART-D1, family `spells-tools`:
 *
 *   npm run import:spell-icons -w @orchard/tools -- /path/to/art/hd
 *
 * Every spell in `spells.json` whose emblem lies in `out/icons/skills2`, and everything called `icon_spells_…` in
 * `out/icons/new`. Writes `assets/ui/<name>.sprite.json` (1x) and `assets/detail/icons/<name>.hd2.png` and `.hd4.png`.
 * An emblem that the game already has stays as it is.
 */
import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { workspaceRoot } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

const art = resolve(process.argv[2] ?? ''), emblems = join(art, 'out/icons/skills2'), items = join(art, 'out/icons/new');
if (!existsSync(emblems) || !existsSync(items)) throw new Error('Usage: import:spell-icons -- <art/hd folder>');
const hex = (colour: number): string => `#${[colour & 255, colour >>> 8 & 255, colour >>> 16 & 255].map(value => value.toString(16).padStart(2, '0')).join('')}`;
const SYMBOLS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

async function read(file: string, side: number): Promise<Cell> {
  const png = decodePng(await readFile(file));
  if (png.width !== side || png.height !== side) throw new Error(`${file} is ${png.width}x${png.height}, expected ${side}x${side}`);
  const rgba = new Uint32Array(png.rgba.slice().buffer);
  for (const colour of rgba) if (colour >>> 24 !== 0 && colour >>> 24 !== 255) throw new Error(`${file} has a half transparent pixel`);
  return { width: side, height: side, rgba: rgba.map(colour => (colour >>> 24 === 0 ? 0 : colour)) };
}
async function install(folder: string, name: string, tag: string): Promise<void> {
  const double = await read(join(folder, `${name}.hd2.png`), 32), quad = await read(join(folder, `${name}.hd4.png`), 64);
  for (const [scale, cell] of [[2, double], [4, quad]] as const) {
    await writeFile(new URL(`packages/assets/detail/icons/${name}.hd${scale}.png`, workspaceRoot), encodePng(cell.width, cell.height, new Uint8Array(cell.rgba.buffer)));
  }
  const small = reduceCell(double), palette = [...new Set(small.rgba)].filter(colour => colour !== 0);
  if (palette.length > SYMBOLS.length) throw new Error(`${name} has ${palette.length} colours`);
  const symbol = new Map(palette.map((colour, index) => [colour, SYMBOLS[index]!]));
  const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => symbol.get(small.rgba[y * 16 + x]!) ?? '.').join(''));
  await writeFile(new URL(`packages/assets/ui/${name}.sprite.json`, workspaceRoot), `${JSON.stringify({
    name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [rows] },
    sourcePalette: Object.fromEntries(palette.map((colour, index) => [SYMBOLS[index]!, hex(colour)])), sourcePaletteMode: 'exact', importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    approved: true, frameKinds: { base: 'state' }, tags: ['ui.icon', tag, 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
const spells = JSON.parse(await readFile(new URL('packages/assets/content/spells.json', workspaceRoot), 'utf8')) as { rows: { icon: string }[] } | { icon: string }[];
const emblemNames = [...new Set((Array.isArray(spells) ? spells : spells.rows).map(spell => `icon_skill_${spell.icon}`))]
  .filter(name => existsSync(join(emblems, `${name}.hd4.png`)) && (process.argv.includes('--again') || !existsSync(new URL(`packages/assets/ui/${name}.sprite.json`, workspaceRoot))));
const itemNames = readdirSync(items).filter(file => /^icon_spells_.*\.hd4\.png$/.test(file)).map(file => file.slice(0, -8));
for (const name of emblemNames) await install(emblems, name, 'ui.skill');
for (const name of itemNames) await install(items, name, 'item.magic');
console.log(`Imported ${emblemNames.length} emblems and ${itemNames.length} item icons`);
