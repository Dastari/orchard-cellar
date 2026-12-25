/**
 * Adds the staves, wands and orbs of `families/spells-tools` in the art folder of ART-D1 to the wardrobe:
 *
 *   npm run import:spell-tools -w @orchard/tools -- /path/to/art/hd
 *
 * Writes `packages/assets/wardrobe/more/spells.json`, its pictures in `more/native` and `more/detail`, and the icons of the
 * items that use these drawings (see `import-wardrobe-icons.ts` for what an icon is). A staff or wand is a thing in the hand,
 * an orb is worn on the free side. The poses are those of the body and of the shields in the catalogue.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { wardrobeIcons } from '@orchard/ui/wardrobe/items';
import { workspaceRoot } from './assets/load.js';
import { writeWardrobeIcon } from './wardrobe/icon.js';
import type { Cell } from './wardrobe/reduce.js';
import { padWorn, storeSheet, type Groups, type SheetRecord, type SheetTables } from './wardrobe/sheet-store.js';

const ROLES = ['main', 'trim', 'accent', 'lining'] as const;
interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
interface Design { readonly way: string; readonly kinds: Readonly<Record<string, string>> }
type Table = Readonly<Record<string, Design>>;
type Mode = 'rest' | 'ready' | 'cast';
const folder = process.argv[2] ?? '', art = resolve(folder);
if (folder === '' || !existsSync(join(art, 'families/spells-tools/tools.mjs'))) throw new Error('Usage: import:spell-tools -- <art/hd folder>');
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;
// The designs enter the tables of the things in the hand, so they come before `holding.mjs`.
const { FOCUSES, ORBS } = await module<{ FOCUSES: Table; ORBS: Table }>('spells-tools/tools.mjs');
await module('player/poses.mjs');
const { classOf, thingFrame } = await module<{ classOf(name: string): string; thingFrame(name: string, mode: Mode, group: string, index: number, options: { a: number }): Picture | { img: Picture } }>('held/holding.mjs');
const { groupsOf } = await module<{ groupsOf(name: string): Record<string, number> }>('held/bake-holding.mjs');
const { frameOfHeld, iconOfHeld, POSE_GROUPS } = await module<{ frameOfHeld(design: Design, group: string, index: number): Picture; iconOfHeld(design: Design, scale: number): Picture; POSE_GROUPS: { swing: Record<string, number> } }>('held/magic-kit.mjs');
const { frameOf, iconOf } = await module<{ frameOf(design: Design, group: string, index: number): Picture; iconOf(design: Design, scale: number): Picture }>('wardrobe/pieces.mjs');

const root = new URL('packages/assets/wardrobe/', workspaceRoot), target = fileURLToPath(new URL('more/', root));
await Promise.all(['native', 'detail'].map(name => mkdir(join(target, name), { recursive: true })));
const json = async <T>(name: string): Promise<T> => JSON.parse(await readFile(new URL(name, root), 'utf8')) as T;
const catalogue = await json<{ layouts: string[][]; sheets: Record<string, SheetRecord> }>('catalogue.json'), colours = await json<WardrobeColours>('colours.json');
const cell = (picture: Picture | { img: Picture }, name: string): Cell => {
  const { width, height, data } = 'img' in picture ? picture.img : picture, rgba = new Uint32Array(data.slice().buffer);
  for (const [index, colour] of rgba.entries()) { if (colour >>> 24 === 0) rgba[index] = 0; else if (colour >>> 24 !== 255) throw new Error(`${name} has a half transparent pixel`); }
  return { width, height, rgba };
};
function wayOf(name: string, { way, kinds }: Design): string {
  const names = way.split('/'), text = ROLES.map((role, index) => kinds[role] !== undefined && names[index] ? `${kinds[role]}.${names[index]}` : '-').join('/');
  for (const colour of text.split('/')) { const [kind, tone] = colour.split('.') as [string, string?]; if (tone !== undefined && colours.ramps[kind]?.[tone] === undefined) throw new Error(`${name}: no colour ${colour}`); }
  return text;
}
const drawn = (name: string, groups: Readonly<Record<string, number>>, draw: (group: string, index: number, count: number) => Picture | { img: Picture }): Groups =>
  Object.fromEntries(Object.entries(groups).map(([group, count]) => [group, Array.from({ length: count }, (_, index) => cell(draw(group, index, count), name))]));
const icons = async (drawing: string, way: string, icon: (scale: number) => Picture): Promise<void> => {
  for (const item of wardrobeIcons()) if (item.drawing === drawing) await writeWardrobeIcon(item.kind, cell(icon(2), drawing), cell(icon(4), drawing), item.way ?? way, colours);
};
/** The bearing of `bake-holding.mjs`: at rest, in the hand, or in a cast. */
const modeOf = (group: string): Mode => /^(idle|low)_cast_/.test(group) ? 'cast' : /^(idle|low)_(one|two)_/.test(group) ? 'ready' : 'rest';

const tables: SheetTables = { frameLists: [], maps: [], sheets: {} }, held: Record<string, object> = {}, pieces: Record<string, object> = {}; let written = 0;
for (const [name, design] of Object.entries(FOCUSES)) {
  const swing = Object.fromEntries(Object.entries(POSE_GROUPS.swing).filter(([group]) => group.startsWith('swing_'))), way = wayOf(name, design);
  const groups = { ...drawn(name, swing, (group, index) => frameOfHeld(design, group, index)), ...drawn(name, groupsOf(name), (group, index, count) => thingFrame(name, modeOf(group), group, index, { a: index / count })) };
  written += await storeSheet(target, tables, `held_${name}`, groups, 'nothing', {});
  held[name] = { way, carry: classOf(name), sheet: `held_${name}` }; await icons(`held_${name}`, way, scale => iconOfHeld(design, scale));
}
const poses = Object.fromEntries(catalogue.layouts[catalogue.sheets['worn_shield_hearth_rare']!.layout]!.map(entry => { const [group, count] = entry.split(':') as [string, string]; return [group, Number(count)]; }));
for (const [name, design] of Object.entries(ORBS)) {
  const id = `shield_${name}`, way = wayOf(id, design);
  written += await storeSheet(target, tables, `worn_${id}`, padWorn(drawn(id, poses, (group, index) => frameOf(design, group, index))), 'nothing', {});
  pieces[id] = { slot: 'shield', way, sheet: `worn_${id}` }; await icons(`worn_${id}`, way, scale => iconOf(design, scale));
}
await writeFile(join(target, 'spells.json'), `${JSON.stringify({ pieces, held, layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
console.log(`Imported ${Object.keys(held).length} staves and wands and ${Object.keys(pieces).length} orbs, ${(written / 1024).toFixed(0)} KB.`);
