import { writeFile } from 'node:fs/promises';
import type { WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { tintPalette } from '@orchard/ui/wardrobe/colours';
import { workspaceRoot } from '../assets/load.js';
import { encodePng } from '../assets/png.js';
import { reduceCell, type Cell } from './reduce.js';

const SYMBOLS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
const hex = (colour: number): string => `#${[colour & 255, colour >>> 8 & 255, colour >>> 16 & 255].map(value => value.toString(16).padStart(2, '0')).join('')}`;
/** Writes the three sizes of an item icon from its 32 px and 64 px drawings in key colours. */
export async function writeWardrobeIcon(kind: string, double: Cell, quad: Cell, way: string, colours: WardrobeColours): Promise<void> {
  const name = `icon_wardrobe_${kind}`, tint = (cell: Cell): Cell => ({ ...cell, rgba: tintPalette(cell.rgba, `way:${way}`, colours) }), tinted = tint(double);
  for (const [scale, cell] of [[2, tinted], [4, tint(quad)]] as const) {
    await writeFile(new URL(`packages/assets/detail/icons/${name}.hd${scale}.png`, workspaceRoot), encodePng(cell.width, cell.height, new Uint8Array(cell.rgba.buffer)));
  }
  const small = reduceCell(tinted), palette = [...new Set(small.rgba)].filter(colour => colour !== 0);
  if (palette.length > SYMBOLS.length) throw new Error(`${name} has ${palette.length} colours`);
  const symbol = new Map(palette.map((colour, index) => [colour, SYMBOLS[index]!]));
  const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => symbol.get(small.rgba[y * 16 + x]!) ?? '.').join(''));
  await writeFile(new URL(`packages/assets/ui/${name}.sprite.json`, workspaceRoot), `${JSON.stringify({
    name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [rows] },
    sourcePalette: Object.fromEntries(palette.map((colour, index) => [SYMBOLS[index]!, hex(colour)])), sourcePaletteMode: 'exact', importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    approved: true, frameKinds: { base: 'state' }, tags: ['ui.icon', 'item.equipment', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
