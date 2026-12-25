/**
 * Adds the clothes and weapons of `families/people` in the art folder of ART-D1 to the wardrobe:
 *
 *   npm run import:people -w @orchard/tools -- /path/to/art/hd
 *
 * Writes `packages/assets/wardrobe/more/people.json` and its pictures in `more/native` and `more/detail`. The poses are
 * those of the body in the catalogue, so a new pose there is drawn here on the next run.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { workspaceRoot } from './assets/load.js';
import type { Cell } from './wardrobe/reduce.js';
import { padWorn, storeSheet, type Groups, type SheetRecord, type SheetTables } from './wardrobe/sheet-store.js';
import { nativeBody } from './wardrobe/villagers.js';

const ROLES = ['main', 'trim', 'accent', 'lining'] as const, SAME_WOOD: Readonly<Record<string, string>> = { walnut: 'dark', cherry: 'red' };
interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
interface Coloured { readonly way: string; readonly kinds: Readonly<Record<string, string>> }
interface Piece extends Coloured { readonly slot: string; readonly design: string; readonly hair?: string }
interface Blade extends Coloured { worn(group: string, index: number, scale: number): Picture }
interface Tool { readonly way: Readonly<Record<string, string>> }
const art = resolve(process.argv[2] ?? ''), family = join(art, 'families/people');
if (!existsSync(join(family, 'register.mjs'))) throw new Error('Usage: import:people -- <art/hd folder>');
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;
const { OWN, OWN_HELD, OWN_TOOLS } = await module<{ OWN: Piece[]; OWN_HELD: string[]; OWN_TOOLS: string[] }>('people/register.mjs');
const { frameOf, hasFront } = await module<{ frameOf(piece: Piece, group: string, index: number, part?: string): Picture; hasFront(piece: Piece): boolean }>('wardrobe/pieces.mjs');
const { BLADES } = await module<{ BLADES: Record<string, Blade> }>('held/blades.mjs');
const rig = await module<{ groupsOf(blade: Blade): Record<string, number> }>('held/blades-rig.mjs');
const { groupsOf } = await module<{ groupsOf(design: string): Record<string, number> }>('held/bake-holding.mjs');
const { TOOLS } = await module<{ TOOLS: Record<string, Tool> }>('held/tools.mjs');
const toolKit = await module<{ framesOf(tool: Tool): Record<string, number>; heldFrame(tool: Tool, group: string, index: number, scale: number): Picture }>('held/tools-kit.mjs');
const { thingFrame, classOf } = await module<{ thingFrame(design: string, mode: string, group: string, index: number): { img: Picture }; classOf(design: string): string }>('held/holding.mjs');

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
const frames = (groups: Readonly<Record<string, number>>, draw: (group: string, index: number) => Picture, name: string): Groups =>
  Object.fromEntries(Object.entries(groups).map(([group, count]) => [group, Array.from({ length: count }, (_, index) => cell(draw(group, index), name))]));
function wayOf({ way, kinds }: Coloured, id: string): string {
  const names = way.split('/'), text = ROLES.map((role, index) => kinds[role] !== undefined && names[index] ? `${kinds[role]}.${kinds[role] === 'wood' ? SAME_WOOD[names[index]] ?? names[index] : names[index]}` : '-').join('/');
  for (const colour of text.split('/')) { const [kind, name] = colour.split('.') as [string, string?]; if (name !== undefined && colours.ramps[kind]?.[name] === undefined) throw new Error(`${id}: no colour ${colour}`); }
  return text;
}
const tables: SheetTables = { frameLists: [], maps: [], sheets: {} }, pieces: Record<string, object> = {}, held: Record<string, object> = {}; let written = 0;
const all = Object.fromEntries(poses.map(([group, count]) => [group, Number(count)]));
for (const piece of OWN) {
  const id = `${piece.slot}_${piece.design}`;
  const store = async (name: string, part?: string): Promise<string> => {
    written += await storeSheet(target, tables, name, padWorn(frames(all, (group, index) => frameOf(piece, group, index, part), name)), piece.slot === 'head' ? 'head' : 'clothes', body); return name;
  };
  pieces[id] = { slot: piece.slot, way: wayOf(piece, id), sheet: await store(`worn_${id}`), ...(hasFront(piece) ? { front: await store(`worn_${id}_front`, 'front') } : {}), ...(piece.slot === 'head' ? { hair: piece.hair ?? 'show' } : {}) };
}
const mode = (group: string): string => /^(idle|low)_cast_/.test(group) ? 'cast' : /^(idle|low)_(one|two|light|bow|bow_high|bow_low)_/.test(group) ? 'ready' : 'rest';
for (const design of OWN_HELD) {
  const blade = BLADES[design]!, name = `held_${design}`;
  const swings = Object.fromEntries(Object.entries(frames(rig.groupsOf(blade), (group, index) => blade.worn(group, index, 2), name)).map(([group, cells]) => [group.replace(/^axe_/, 'swing_axe_'), cells]).filter(([group]) => /^(swing|water|fish)_/.test(group as string))) as Groups;
  written += await storeSheet(target, tables, name, { ...swings, ...frames(groupsOf(design), (group, index) => thingFrame(design, mode(group), group, index).img, name) }, 'nothing', body);
  held[design] = { way: wayOf(blade, design), carry: classOf(design), sheet: name };
}
for (const design of OWN_TOOLS) {
  const tool = TOOLS[design]!, name = `held_${design}`;
  const work = Object.fromEntries(Object.entries(toolKit.framesOf(tool)).filter(([group]) => /^(swing|water|fish)_/.test(group)));
  written += await storeSheet(target, tables, name, { ...frames(work, (group, index) => toolKit.heldFrame(tool, group, index, 2), name), ...frames(groupsOf(design), (group, index) => thingFrame(design, mode(group), group, index).img, name) }, 'nothing', body);
  held[design] = { way: ROLES.map(role => tool.way[role] ?? '-').join('/'), carry: classOf(design), sheet: name };
}
await writeFile(join(target, 'people.json'), `${JSON.stringify({ pieces, held, layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
console.log(`Imported ${Object.keys(pieces).length} pieces and ${Object.keys(held).length} weapons of the people, ${(written / 1024).toFixed(0)} KB.`);
