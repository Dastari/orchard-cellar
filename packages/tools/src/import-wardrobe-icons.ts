/**
 * Item icons of the wardrobe (wiki: Roadmap/Mix and Match Wardrobe, W4) from the art folder of ART-D1:
 *
 *   npm run import:wardrobe-icons -w @orchard/tools -- /path/to/art/hd
 *
 * An icon is drawn once per design in key colours. `wardrobe/items.ts` says which items have which design in which
 * colours; each of them gets its own icon, tinted by the one colour table, so the icon and the figure always agree.
 * Writes `assets/ui/icon_wardrobe_<item>.sprite.json` (1x) and `assets/detail/icons/…hd2.png` and `…hd4.png`.
 */
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Wardrobe, WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { tintPalette } from '@orchard/ui/wardrobe/colours';
import { wardrobeIcons } from '@orchard/ui/wardrobe/items';
import { workspaceRoot } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

const source = join(resolve(process.argv[2] ?? ''), 'out/icons/new');
if (!existsSync(source)) throw new Error('Usage: import:wardrobe-icons -- <art/hd folder>');
const json = async <T>(path: string): Promise<T> => JSON.parse(await readFile(new URL(path, workspaceRoot), 'utf8')) as T;
const colours = await json<WardrobeColours>('packages/assets/wardrobe/colours.json');
const catalogue = await json<Pick<Wardrobe, 'pieces' | 'held' | 'quivers'>>('packages/assets/wardrobe/catalogue.json');
const ownWay = (drawing: string): string | undefined => {
  const name = drawing.replace(/^(worn|held)_/, '');
  return (drawing.startsWith('worn_') ? catalogue.pieces[name] : catalogue.held[name] ?? catalogue.quivers[name])?.way;
};
const hex = (colour: number): string => `#${[colour & 255, colour >>> 8 & 255, colour >>> 16 & 255].map(value => value.toString(16).padStart(2, '0')).join('')}`;

async function tinted(file: string, side: number, way: string): Promise<Cell> {
  const png = decodePng(await readFile(join(source, file)));
  if (png.width !== side || png.height !== side) throw new Error(`${file} is ${png.width}x${png.height}, expected ${side}x${side}`);
  const pixels = new Uint32Array(png.rgba.slice().buffer);
  for (const colour of pixels) if (colour >>> 24 !== 0 && colour >>> 24 !== 255) throw new Error(`${file} has a half transparent pixel`);
  return { width: side, height: side, rgba: tintPalette(pixels.map(colour => colour >>> 24 === 0 ? 0 : colour), `way:${way}`, colours) };
}
const SYMBOLS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
for (const { kind, drawing, way = ownWay(drawing) } of wardrobeIcons()) {
  if (way === undefined) throw new Error(`${kind} has no colours`);
  const name = `icon_wardrobe_${kind}`, double = await tinted(`icon_${drawing}.hd2.png`, 32, way), quad = await tinted(`icon_${drawing}.hd4.png`, 64, way);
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
    approved: true, frameKinds: { base: 'state' }, tags: ['ui.icon', 'item.equipment', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
console.log(`Imported ${wardrobeIcons().length} wardrobe icons`);
