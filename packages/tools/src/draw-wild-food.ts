/**
 * Draws what a newcomer can eat raw near the first camp: the wild berry bush, with and without its berries, and the icons of the berries and of the wild mushrooms.
 *
 *   npx tsx packages/tools/src/draw-wild-food.ts
 *
 * They are pictures of the game in other colours: the cranberry bush and its fruit in blue, and the alchemist's mushroom in the colours of those that grow wild.
 */
import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

type Colours = Readonly<Record<string, string>>;
const RIPE: Colours = { e04a4c: '4c54b4', bc2438: '2e3180', '4a1c22': '1c1c4a', ffd4c0: 'c8d0fc' };
const PICKED: Colours = { e04a4c: '789c50', bc2438: '4c7a44', '4a1c22': '2e5238', ffd4c0: 'a8bc64' };
const BERRIES: Colours = { e04a4c: '4c54b4', f48a78: '8088dc', bc2438: '30338a', '4c0c24': '1a1a48', ffd4c0: 'dfe4ff', '2c0a1e': '14123a' };
const MUSHROOM: Colours = {
  ece88a: 'ca9e6a', fbf8c8: 'ecca98', d2ca4c: 'ac784c', a8982a: '865438', '7a6410': '5a3428', '2c200c': '341c1c', ffffff: 'f8e6c8',
  ef5fb4: 'd8c8a8', cc3096: 'b8a48c', ffd8ea: 'f4ead4', '5a0f5c': '5a4640', '3d0c48': '341c1c', '93197a': '8a7468', ff9dd0: 'e6d8bc',
};
const cap = (...tones: readonly string[]): Colours => ({ ...MUSHROOM, ...Object.fromEntries(['ece88a', 'fbf8c8', 'd2ca4c', 'a8982a', '7a6410', '2c200c'].map((from, i) => [from, tones[i]!])) });
/** The colours of the caps are those of the mushrooms on the ground (`nature_cf_mushroom_01` to `_06`). */
export const MUSHROOMS: Readonly<Record<string, Colours>> = {
  wild: MUSHROOM,
  red: cap('d84650', 'eba2a9', 'c62a37', 'a02c3a', '7a2934', '3a1018'),
  purple: cap('bd46d8', 'dea7ec', 'a028bd', '7e2c96', '692a7e', '2e1038'),
  blue: cap('2f9fe0', '8ad6ff', '0f7cc4', '0769a9', '0e3c67', '0c2038'),
};
const abgr = (hex: string): number => { const colour = Number.parseInt(hex, 16); return (0xff000000 | (colour & 255) << 16 | colour & 0xff00 | colour >> 16) >>> 0; };
const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));

/** A part of a picture of the game in other colours. Its shadow stays. */
function recoloured(file: string, colours: Colours, left = 0, width?: number): Cell {
  const { width: full, height, rgba } = decodePng(readFileSync(at(file))), pixels = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.byteLength / 4), wide = width ?? full;
  const other = new Map(Object.entries(colours).map(([from, to]) => [abgr(from), abgr(to)]));
  return { width: wide, height, rgba: Uint32Array.from({ length: wide * height }, (_, i) => { const colour = pixels[Math.floor(i / wide) * full + left + i % wide]!; return other.get(colour) ?? colour; }) };
}
const BUSH = 'detail/nature/crop_cf_cranberry.hd2.png', FRUIT = 'detail/icons/item_crop_cranberry', CAP = 'detail/icons/icon_alchemy_brown_mushroom';
/** The grown bush is the last of the four cells of the crop. */
export function berryBush(): Cell {
  const cells = [RIPE, PICKED].map(colours => recoloured(BUSH, colours, 96, 32)), sheet = new Uint32Array(64 * 64);
  cells.forEach((cell, index) => cell.rgba.forEach((colour, i) => { sheet[Math.floor(i / 32) * 64 + index * 32 + i % 32] = colour; }));
  return { width: 64, height: 64, rgba: sheet };
}
export const WILD_FOOD_ICONS: readonly string[] = ['wild_berries', ...Object.keys(MUSHROOMS).map(colour => `${colour}_mushroom`)];
export const wildFoodIcon = (name: string, detail: 2 | 4): Cell =>
  name === 'wild_berries' ? recoloured(`${FRUIT}.hd${detail}.png`, BERRIES) : recoloured(`${CAP}.hd${detail}.png`, MUSHROOMS[name.split('_')[0]!]!);

const bytes = ({ rgba }: Cell): Uint8Array => new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
const solid = (cell: Cell): Cell => ({ ...cell, rgba: cell.rgba.map(colour => colour >>> 24 === 255 ? colour : 0) });
async function main(): Promise<void> {
  const characters = Object.keys((await loadPalette()).colors).filter(character => character !== 'S');
  const bush = berryBush(), states = ['ripe', 'picked'].map((_, index) => reduceCell(solid({ width: 32, height: 64, rgba: Uint32Array.from({ length: 32 * 64 }, (_none, i) => bush.rgba[(i >> 5) * 64 + index * 32 + (i & 31)]!) })));
  const plant = 'plant_wild_berries', named = namedColours(states, characters);
  await writeFile(at(`detail/nature/${plant}.hd2.png`), encodePng(64, 64, bytes(bush)));
  await writeFile(at(`props/${plant}.sprite.json`), `${JSON.stringify({
    name: plant, category: 'props', size: [16, 32], anchor: [8, 31], frames: { ripe: [pixelGrid(states[0]!, named.named)], picked: [pixelGrid(states[1]!, named.named)] },
    frameKinds: { ripe: 'state', picked: 'state' }, sourcePalette: named.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${plant}.hd2.png`, sourcePath: `packages/assets/detail/nature/${plant}.hd2.png`,
    tags: ['world.nature', 'resource.gatherable'], placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
  }, null, 2)}\n`);
  for (const kind of WILD_FOOD_ICONS) {
    const name = `icon_${kind}`, small = reduceCell(wildFoodIcon(kind, 2)), palette = namedColours([small], characters);
    for (const detail of [2, 4] as const) await writeFile(at(`detail/icons/${name}.hd${detail}.png`), encodePng(16 * detail, 16 * detail, bytes(wildFoodIcon(kind, detail))));
    await writeFile(at(`ui/${name}.sprite.json`), `${JSON.stringify({
      name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(small, palette.named)] }, frameKinds: { base: 'state' },
      sourcePalette: palette.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
      tags: ['ui.icon', 'item.icon'], placement: { layer: 'ui', builderAvailable: false },
    }, null, 2)}\n`);
  }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
