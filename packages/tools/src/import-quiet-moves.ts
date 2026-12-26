/**
 * Adds the quiet moves of `families/quiet-tools` in the art folder of ART-D1 to the wardrobe:
 *
 *   npm run import:quiet-moves -w @orchard/tools -- /path/to/art/hd quiet_arms_1 quiet_arms_2 quiet_arms_3 quiet_things
 *
 * As with the blows (`import-weapons.ts`) only what moves with the arms is drawn: the bare body, hands, shirts, coats and gloves.
 * Such a sheet is called `<sheet>_quiet`. What is in the hands belongs to the move, not to the person, so all of it is in the sheet
 * `quiet_things`, and what flies up at the end in `quiet_sparks`. The parts can run side by side.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { WardrobePart } from '@orchard/ui/wardrobe/more';
import { QUIET_FRAMES, type QuietMove } from '@orchard/ui/wardrobe/quiet-moves';
import { readWardrobeCatalogue } from '@orchard/ui/wardrobe/repository';
import { workspaceRoot } from './assets/load.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';
import { padWorn, storeSheet, type Groups, type SheetTables } from './wardrobe/sheet-store.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
type Draw = (group: string, index: number) => Picture | null | undefined;
const FACES = ['down', 'right', 'up'] as const, ARMS = 3;
/** Shields wait on the back. Hair, hats, cloaks, trousers and boots stay as they are on somebody who stands. */
const WITH_ARMS = /^(base|hands|start_shirt_.*|worn_(body|hands)_(?!villager_).*)$/;

const [folder = '', ...wanted] = process.argv.slice(2), art = resolve(folder), root = new URL('packages/assets/wardrobe/', workspaceRoot), target = fileURLToPath(new URL('more/', root));
if (wanted.length === 0) throw new Error('Usage: import:quiet-moves -- <art/hd folder> <part> ...');
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;
for (const register of ['clothes/register.mjs', 'people/register.mjs']) await module(register);
const { SHEETS } = await module<{ SHEETS: Readonly<Record<string, Draw>> }>('player/bake-poses.mjs');
const { framesOf, thingFrame } = await module<{ framesOf(move: string): number; thingFrame(move: string, face: string, index: number, later?: boolean): Picture }>('quiet-tools/worn.mjs');
await Promise.all(['native', 'detail'].map(name => mkdir(join(target, name), { recursive: true })));

/** The body stands on its shadow, which the game draws itself. */
const cell = ({ width, height, data }: Picture, name: string): Cell => {
  const rgba = new Uint32Array(data.slice().buffer);
  for (const [index, colour] of rgba.entries()) { if (colour >>> 24 === 0 || (name === 'base' && colour >>> 24 !== 255)) rgba[index] = 0; else if (colour >>> 24 !== 255) throw new Error(`${name} has a half transparent pixel`); }
  return { width, height, rgba };
};
const blank = (size: number): Cell => ({ width: size, height: size, rgba: new Uint32Array(size * size) });
const frames = (draw: (move: QuietMove, face: string, index: number) => Cell): Groups => Object.fromEntries((Object.entries(QUIET_FRAMES) as [QuietMove, number][]).flatMap(([move, count]) => {
  if (framesOf(move) !== count) throw new Error(`${move} is drawn in ${framesOf(move)} steps, not ${count}`);
  return FACES.map(face => [`quiet_${move}_${face}`, Array.from({ length: count }, (_, index) => draw(move, face, index))]);
}));
const worn = (sheet: string): Groups => frames((move, face, index) => { const picture = SHEETS[sheet]!(`idle_q${move}_${face}`, index); return picture == null ? blank(80) : cell(picture, sheet); });

for (const part of wanted) {
  const tables: SheetTables = { frameLists: [], maps: [], sheets: {} }, number = /^quiet_arms_([1-3])$/.exec(part)?.[1]; let written = 0;
  if (number !== undefined) {
    const { catalogue } = await readWardrobeCatalogue<WardrobePart>(root), sheets = Object.keys(catalogue.sheets).filter(name => WITH_ARMS.test(name) && !/_(blow|quiet|pry)$/.test(name));
    // The small pictures of clothes are cut to the bare body.
    const bare = Object.fromEntries(Object.entries(padWorn(worn('base'))).map(([group, cells]) => [group, cells.map(each => reduceCell(each))]));
    for (const sheet of sheets.filter((_, index) => index % ARMS === Number(number) - 1)) {
      if (SHEETS[sheet] === undefined) throw new Error(`Nobody draws ${sheet}`);
      written += await storeSheet(target, tables, `${sheet}_quiet`, padWorn(worn(sheet)), sheet === 'base' ? 'nothing' : 'clothes', bare);
    }
  } else if (part === 'quiet_things') for (const [sheet, later] of [['quiet_things', false], ['quiet_sparks', true]] as const) {
    written += await storeSheet(target, tables, sheet, frames((move, face, index) => cell(thingFrame(move, face, index, later), sheet)), 'nothing', {});
  } else throw new Error(`No such part: ${part}`);
  await writeFile(join(target, `${part}.json`), `${JSON.stringify({ layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
  console.log(`${part}: ${Object.keys(tables.sheets).length} sheets, ${(written / 1024).toFixed(0)} KB.`);
}
