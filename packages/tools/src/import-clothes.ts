/**
 * Adds the clothes of `families/clothes` in the art folder of ART-D1 to the wardrobe, one set per run, so sets can be
 * drawn side by side:
 *
 *   npm run import:clothes -w @orchard/tools -- /path/to/art/hd snow
 *
 * Writes `packages/assets/wardrobe/more/clothes_<set>.json` and its pictures in `more/native` and `more/detail`, and the
 * item icons of the designs in that set (see `import-wardrobe-icons.ts` for what an icon is). The poses are those of the
 * body in the catalogue, so a new pose there is drawn here on the next run.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { wardrobeIcons } from '@orchard/ui/wardrobe/items';
import { workspaceRoot } from './assets/load.js';
import { writeWardrobeIcon } from './wardrobe/icon.js';
import type { Cell } from './wardrobe/reduce.js';
import { padWorn, storeSheet, type Groups, type SheetRecord, type SheetTables } from './wardrobe/sheet-store.js';
import { nativeBody } from './wardrobe/villagers.js';

const ROLES = ['main', 'trim', 'accent', 'lining'] as const;
interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
interface Piece { readonly slot: string; readonly design: string; readonly name: string; readonly way: string; readonly kinds: Readonly<Record<string, string>>; readonly hair?: string; readonly over?: string; readonly low?: boolean }
const [folder = '', set = ''] = process.argv.slice(2), art = resolve(folder), family = join(art, 'families/clothes');
if (!existsSync(join(family, `${set}.mjs`))) throw new Error('Usage: import:clothes -- <art/hd folder> <set>');
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;
const { FROM } = await module<{ FROM: Record<string, string> }>('clothes/register.mjs');
await module('player/poses.mjs');
const { all, frameOf, hasFront, iconOf } = await module<{ all(): Piece[]; frameOf(piece: Piece, group: string, index: number, part?: string): Picture; hasFront(piece: Piece): boolean; iconOf(piece: Piece, scale: number): Picture }>('wardrobe/pieces.mjs');

const root = new URL('packages/assets/wardrobe/', workspaceRoot), target = fileURLToPath(new URL('more/', root));
await Promise.all(['native', 'detail'].map(name => mkdir(join(target, name), { recursive: true })));
const json = async <T>(name: string): Promise<T> => JSON.parse(await readFile(new URL(name, root), 'utf8')) as T;
const catalogue = await json<{ layouts: string[][]; maps: string[]; sheets: Record<string, SheetRecord> }>('catalogue.json'), colours = await json<WardrobeColours>('colours.json');
const poses = catalogue.layouts[catalogue.sheets['base']!.layout]!.map(entry => entry.split(':') as [string, string]), body = await nativeBody(catalogue, fileURLToPath(root));
const cell = ({ width, height, data }: Picture, name: string): Cell => {
  const rgba = new Uint32Array(data.slice().buffer);
  for (const [index, colour] of rgba.entries()) { if (colour >>> 24 === 0) rgba[index] = 0; else if (colour >>> 24 !== 255) throw new Error(`${name} has a half transparent pixel`); }
  return { width, height, rgba };
};
const tables: SheetTables = { frameLists: [], maps: [], sheets: {} }, pieces: Record<string, object> = {}; let written = 0;
for (const piece of all()) {
  const id = `${piece.slot}_${piece.design}`; if (FROM[id] !== set) continue;
  const store = async (name: string, part?: string): Promise<string> => {
    const groups: Groups = Object.fromEntries(poses.map(([group, count]) => [group, Array.from({ length: Number(count) }, (_, index) => cell(frameOf(piece, group, index, part), name))]));
    written += await storeSheet(target, tables, name, padWorn(groups), piece.slot === 'head' ? 'head' : 'clothes', body); return name;
  };
  const names = piece.way.split('/'), way = ROLES.map((role, index) => piece.kinds[role] !== undefined && names[index] ? `${piece.kinds[role]}.${names[index]}` : '-').join('/');
  for (const colour of way.split('/')) { const [kind, name] = colour.split('.') as [string, string?]; if (name !== undefined && colours.ramps[kind]?.[name] === undefined) throw new Error(`${id}: no colour ${colour}`); }
  pieces[id] = { slot: piece.slot, way, sheet: await store(`worn_${id}`), ...(hasFront(piece) ? { front: await store(`worn_${id}_front`, 'front') } : {}),
    ...(piece.slot === 'head' ? { hair: piece.hair ?? 'show' } : {}), ...(piece.over === 'feet' ? { overFeet: true } : {}), ...(piece.low === true ? { bareToes: true } : {}) };
  for (const icon of wardrobeIcons()) if (icon.drawing === `worn_${id}`) await writeWardrobeIcon(icon.kind, cell(iconOf(piece, 2), id), cell(iconOf(piece, 4), id), icon.way ?? way, colours);
}
await writeFile(join(target, `clothes_${set}.json`), `${JSON.stringify({ pieces, layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
console.log(`Imported ${Object.keys(pieces).length} pieces of ${set}, ${(written / 1024).toFixed(0)} KB.`);
