/**
 * Adds the pry bar of `families/weapons` in the art folder of ART-D1 to the wardrobe, with its icon and the move that goes with it:
 *
 *   npm run import:pry-moves -w @orchard/tools -- /path/to/art/hd pry_arms_1 pry_arms_2 pry_arms_3 pry_bar
 *
 * As with the blows (`import-weapons.ts`) only what moves with the arms is drawn: the bare body, hands, shirts, coats and gloves.
 * Such a sheet is called `<sheet>_pry`. The parts can run side by side.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import type { WardrobePart } from '@orchard/ui/wardrobe/more';
import { readWardrobeCatalogue } from '@orchard/ui/wardrobe/repository';
import { workspaceRoot } from './assets/load.js';
import { writeWardrobeIcon } from './wardrobe/icon.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';
import { padWorn, storeSheet, type Groups, type SheetTables } from './wardrobe/sheet-store.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
const FACES = ['down', 'right', 'up'] as const, FRAMES = 6, ARMS = 3, BAR = 'pry_bar';
/** Shields wait on the back. Hair, hats, cloaks, trousers and boots stay as they are on somebody who stands. */
const WITH_ARMS = /^(base|hands|start_shirt_.*|worn_(body|hands)_(?!villager_).*)$/;

const [folder = '', ...wanted] = process.argv.slice(2), art = resolve(folder), root = new URL('packages/assets/wardrobe/', workspaceRoot), target = fileURLToPath(new URL('more/', root));
if (wanted.length === 0) throw new Error('Usage: import:pry-moves -- <art/hd folder> <part> ...');
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;
for (const register of ['clothes/register.mjs', 'people/register.mjs']) await module(register);
const { SHEETS } = await module<{ SHEETS: Readonly<Record<string, (group: string, index: number) => Picture | null | undefined>> }>('player/bake-poses.mjs');
const { armedFrame, carryFrame, carryOf, groupsOf, itemIcon, wayText } = await module<{
  armedFrame(name: string, group: string, index: number, options: { R: number }): Picture; carryFrame(name: string, group: string, index: number): Picture;
  groupsOf(name: string): Record<string, number>; carryOf(name: string): string; wayText(name: string): string; itemIcon(name: string, scale: 2 | 4): Picture;
}>('weapons/all.mjs');
await Promise.all(['native', 'detail'].map(name => mkdir(join(target, name), { recursive: true })));

/** The body stands on its shadow, which the game draws itself. */
const cell = ({ width, height, data }: Picture, name: string): Cell => {
  const rgba = new Uint32Array(data.slice().buffer);
  for (const [index, colour] of rgba.entries()) { if (colour >>> 24 === 0 || (name === 'base' && colour >>> 24 !== 255)) rgba[index] = 0; else if (colour >>> 24 !== 255) throw new Error(`${name} has a half transparent pixel`); }
  return { width, height, rgba };
};
const blank = (size: number): Cell => ({ width: size, height: size, rgba: new Uint32Array(size * size) });
const frames = (draw: (group: string, index: number) => Cell): Groups => Object.fromEntries(FACES.map(face => [`blow_pry_${face}`, Array.from({ length: FRAMES }, (_, index) => draw(`swing_pry_${face}`, index))]));
const worn = (sheet: string): Groups => frames((group, index) => { const picture = SHEETS[sheet]!(group, index); return picture == null ? blank(80) : cell(picture, sheet); });

for (const part of wanted) {
  const tables: SheetTables = { frameLists: [], maps: [], sheets: {} }, number = /^pry_arms_([1-3])$/.exec(part)?.[1], held: Record<string, object> = {}; let written = 0;
  if (number !== undefined) {
    const { catalogue } = await readWardrobeCatalogue<WardrobePart>(root), sheets = Object.keys(catalogue.sheets).filter(name => WITH_ARMS.test(name) && !/_(blow|quiet|pry)$/.test(name));
    // The small pictures of clothes are cut to the bare body.
    const bare = Object.fromEntries(Object.entries(padWorn(worn('base'))).map(([group, cells]) => [group, cells.map(each => reduceCell(each))]));
    for (const sheet of sheets.filter((_, index) => index % ARMS === Number(number) - 1)) {
      if (SHEETS[sheet] === undefined) throw new Error(`Nobody draws ${sheet}`);
      written += await storeSheet(target, tables, `${sheet}_pry`, padWorn(worn(sheet)), sheet === 'base' ? 'nothing' : 'clothes', bare);
    }
  } else if (part === BAR) {
    const sheet = `held_${BAR}`;
    written += await storeSheet(target, tables, sheet, Object.fromEntries(Object.entries(groupsOf(BAR)).map(([group, count]) => [group, Array.from({ length: count }, (_, index) => cell(carryFrame(BAR, group, index), BAR))])), 'nothing', {});
    written += await storeSheet(target, tables, `${sheet}_pry`, frames((group, index) => cell(armedFrame(BAR, group, index, { R: 2 }), BAR)), 'nothing', {});
    held[BAR] = { way: wayText(BAR), carry: carryOf(BAR), sheet };
    await writeWardrobeIcon(BAR, cell(itemIcon(BAR, 2), BAR), cell(itemIcon(BAR, 4), BAR), '-/-/-/-', JSON.parse(await readFile(new URL('colours.json', root), 'utf8')) as WardrobeColours);
  } else throw new Error(`No such part: ${part}`);
  await writeFile(join(target, `${part}.json`), `${JSON.stringify({ ...(Object.keys(held).length > 0 ? { held } : {}), layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
  console.log(`${part}: ${Object.keys(tables.sheets).length} sheets, ${(written / 1024).toFixed(0)} KB.`);
}
