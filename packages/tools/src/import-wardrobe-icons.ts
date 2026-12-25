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
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Wardrobe, WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { wardrobeIcons } from '@orchard/ui/wardrobe/items';
import { workspaceRoot } from './assets/load.js';
import { decodePng } from './assets/png.js';
import { writeWardrobeIcon } from './wardrobe/icon.js';
import type { Cell } from './wardrobe/reduce.js';

const source = join(resolve(process.argv[2] ?? ''), 'out/icons/new');
if (!existsSync(source)) throw new Error('Usage: import:wardrobe-icons -- <art/hd folder>');
const json = async <T>(path: string): Promise<T> => JSON.parse(await readFile(new URL(path, workspaceRoot), 'utf8')) as T;
const colours = await json<WardrobeColours>('packages/assets/wardrobe/colours.json');
const catalogue = await json<Pick<Wardrobe, 'pieces' | 'held' | 'quivers'>>('packages/assets/wardrobe/catalogue.json');
const design = (drawing: string): { readonly way?: string } | undefined => {
  const name = drawing.replace(/^(worn|held)_/, '');
  return drawing.startsWith('worn_') ? catalogue.pieces[name] : catalogue.held[name] ?? catalogue.quivers[name];
};
let skipped = 0;
async function drawn(file: string, side: number): Promise<Cell> {
  const png = decodePng(await readFile(join(source, file)));
  if (png.width !== side || png.height !== side) throw new Error(`${file} is ${png.width}x${png.height}, expected ${side}x${side}`);
  const pixels = new Uint32Array(png.rgba.slice().buffer);
  for (const colour of pixels) if (colour >>> 24 !== 0 && colour >>> 24 !== 255) throw new Error(`${file} has a half transparent pixel`);
  return { width: side, height: side, rgba: pixels.map(colour => colour >>> 24 === 0 ? 0 : colour) };
}
for (const { kind, drawing, way = design(drawing)?.way } of wardrobeIcons()) {
  // A design of `wardrobe/more/` gets its icon from the importer that brought it.
  if (design(drawing) === undefined) { skipped += 1; continue; }
  if (way === undefined) throw new Error(`${kind} has no colours`);
  await writeWardrobeIcon(kind, await drawn(`icon_${drawing}.hd2.png`, 32), await drawn(`icon_${drawing}.hd4.png`, 64), way, colours);
}
console.log(`Imported ${wardrobeIcons().length - skipped} wardrobe icons, ${skipped} belong to other importers`);
