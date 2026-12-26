/**
 * Adds the blows of `families/weapons` in the art folder of ART-D1 to the wardrobe (wiki: Systems/Weapon Kinds):
 *
 *   npm run import:weapons -w @orchard/tools -- /path/to/art/hd blows_arms_1 blows_held_1
 *
 * A blow has six frames and three sides. Only what moves with the arms is drawn: the bare body, the hands, shirts, coats,
 * gloves and shields, and every weapon in the poses of its own kind. Each of these sheets is called `<sheet>_blow` and
 * stands in a file of its own below `packages/assets/wardrobe/more/`. The work is cut into parts (`blows_arms_1` to `_3`,
 * `blows_held_1` to `_4`), which can run side by side. `weapons_held_1` to `_4`, `weapons_shields` and `weapons_icons` bring the weapons that
 * are new: at rest, in the hand, in their blows, and as an icon. The four sets of the far north are `northern_held_1`, `northern_held_2` and `northern_shields`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { heldItemLook } from '@orchard/ui/wardrobe/items';
import type { WardrobePart } from '@orchard/ui/wardrobe/more';
import { NORTHERN_SHIELDS, NORTHERN_WEAPONS, SHIELD_DESIGNS, WEAPON_DESIGNS } from '@orchard/ui/wardrobe/weapon-looks';
import { readWardrobeCatalogue } from '@orchard/ui/wardrobe/repository';
import { workspaceRoot } from './assets/load.js';
import type { WardrobeColours } from '@orchard/ui/wardrobe/catalogue';
import { writeWardrobeIcon } from './wardrobe/icon.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';
import { padWorn, storeSheet, type Groups, type SheetTables } from './wardrobe/sheet-store.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
interface Row { readonly id: string; readonly combat?: { readonly kind?: string }; readonly blows?: Readonly<Record<string, number | { readonly pose: string; readonly back?: boolean }>> }
const FACES = ['down', 'right', 'up'] as const, FRAMES = 6;
/** The way back: it begins where the first blow ended. */
const BACK = [4, 4, 3, 2, 0, 5] as const;
/** What moves with the arms. Hair, hats, cloaks, trousers and boots stay as they are on somebody who stands. */
const WITH_ARMS = /^(base|hands|start_shirt_.*|worn_(body|hands|shield)_(?!villager_).*)$/;
const PARTS = { blows_arms: 3, blows_held: 4, weapons_held: 4, weapons_shields: 1, northern_held: 2, northern_shields: 1, weapons_icons: 1 } as const;

const [folder = '', ...wanted] = process.argv.slice(2), art = resolve(folder), root = new URL('packages/assets/wardrobe/', workspaceRoot), target = fileURLToPath(new URL('more/', root));
if (wanted.length === 0) throw new Error('Usage: import:weapons -- <art/hd folder> <part> ...');
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;
const rows = async (name: string): Promise<Row[]> => JSON.parse(await readFile(new URL(`packages/assets/content/${name}.json`, workspaceRoot), 'utf8')) as Row[];
const { armedFrame, DESIGNS } = await module<{ armedFrame(name: string, group: string, index: number, options: { R: number; back: boolean }): Picture; DESIGNS: Record<string, unknown> }>('weapons/armed.mjs');
// The later sets of clothes (`import-clothes.ts`) join the list of worn pieces when their registers are read, and the sheets are made from that list.
for (const register of ['clothes/register.mjs', 'people/register.mjs']) await module(register);
const { SHEETS } = await module<{ SHEETS: Record<string, (group: string, index: number) => Picture | null | undefined> }>('player/bake-poses.mjs');
// An orb floats beside the free hand, in a blow too.
const { ORBS } = await module<{ ORBS: Record<string, object> }>('spells-tools/tools.mjs'), { frameOf } = await module<{ frameOf(design: object, group: string, index: number): Picture }>('wardrobe/pieces.mjs');
for (const [name, orb] of Object.entries(ORBS)) SHEETS[`worn_shield_${name}`] = (group, index) => frameOf(orb, group, index);
const ALL = await module<{
  shieldFrame(name: string, group: string, index: number): Picture; carryFrame(name: string, group: string, index: number): Picture;
  groupsOf(name: string): Record<string, number>; carryOf(name: string): string; wayText(name: string): string; itemIcon(name: string, scale: 2 | 4): Picture; PART_NAMES: readonly string[];
}>('weapons/all.mjs'), { shieldFrame } = ALL;
await Promise.all(['native', 'detail'].map(name => mkdir(join(target, name), { recursive: true })));

/** The body stands on its shadow, which the game draws itself. */
const cell = ({ width, height, data }: Picture, name: string): Cell => {
  const rgba = new Uint32Array(data.slice().buffer);
  for (const [index, colour] of rgba.entries()) { if (colour >>> 24 === 0 || (name === 'base' && colour >>> 24 !== 255)) rgba[index] = 0; else if (colour >>> 24 !== 255) throw new Error(`${name} has a half transparent pixel`); }
  return { width, height, rgba };
};
interface Seen { readonly pose: string; readonly back: boolean }
const frames = (poses: readonly Seen[], draw: (pose: string, face: string, index: number, back: boolean) => Cell): Groups => Object.fromEntries(poses.flatMap(({ pose, back }) => FACES.map(face =>
  [`blow_${pose}${back ? 'back' : ''}_${face}`, Array.from({ length: FRAMES }, (_, index) => draw(pose, face, back ? BACK[index]! : index, back))])));

const kinds = new Map((await rows('weapon-kinds')).map(row => [row.id, Object.values(row.blows ?? {}).flatMap(blow => typeof blow === 'number' ? [] : [blow]).map(blow => ({ pose: blow.pose, back: blow.back === true }))]));
const once = (poses: readonly Seen[]): Seen[] => [...new Map(poses.map(seen => [`${seen.pose}/${seen.back}`, seen])).values()].sort((a, b) => `${a.pose}${a.back}` < `${b.pose}${b.back}` ? -1 : 1);
/** The push of the shield belongs to every weapon for one hand. */
const PUSH: Seen = { pose: 'bash', back: false }, TWO_HANDS = new Set((await rows('weapon-kinds')).filter(row => (row as { hands?: number }).hands === 2).map(row => row.id));
const every = once([...kinds.values()].flat().concat(PUSH)), byDesign = new Map<string, Seen[]>();
for (const item of await rows('items')) {
  const kind = item.combat?.kind, look = heldItemLook(item.id.slice('item:'.length)); if (kind === undefined || look === undefined || (kinds.get(kind)?.length ?? 0) === 0) continue;
  byDesign.set(look.design, once([...byDesign.get(look.design) ?? [], ...kinds.get(kind)!, ...(TWO_HANDS.has(kind) ? [] : [PUSH])]));
}
const { catalogue } = await readWardrobeCatalogue<WardrobePart>(root), newShields = new Set(Object.values(SHIELD_DESIGNS).map(name => `worn_shield_${name}`)), newHeld = new Set(Object.values(WEAPON_DESIGNS));
const worn = Object.keys(catalogue.sheets).filter(name => WITH_ARMS.test(name) && !/_(blow|quiet|pry)$/.test(name) && !newShields.has(name));
const northern = new Set([...Object.values(NORTHERN_WEAPONS), ...Object.values(NORTHERN_SHIELDS)]), ofPart = (part: string, designs: Iterable<string>): string[] => [...designs].filter(design => northern.has(design) === part.startsWith('northern_'));
const blank = (size: number): Cell => ({ width: size, height: size, rgba: new Uint32Array(size * size) });

/** The bare body in native pixels: the small pictures of clothes are cut to it. */
async function body(): Promise<Groups> {
  const groups = padWorn(frames(every, (pose, face, index) => cell(SHEETS['base']!(`swing_${pose}_${face}`, index)!, 'base')));
  return Object.fromEntries(Object.entries(groups).map(([group, cells]) => [group, cells.map(each => reduceCell(each))]));
}
const blowsOf = (design: string, poses: readonly Seen[]): Groups => frames(poses, (pose, face, index, back) => cell(armedFrame(design, `swing_${pose}_${face}`, index, { R: 2, back }), design));
for (const part of wanted) {
  const [, name = '', number = '1'] = /^(blows_arms|blows_held|weapons_held|weapons_shields|northern_held|northern_shields|weapons_icons)(?:_(\d+))?$/.exec(part) ?? [], tables: SheetTables = { frameLists: [], maps: [], sheets: {} }; let written = 0;
  const pieces: Record<string, object> = {}, held: Record<string, object> = {};
  if (name === '') throw new Error(`No such part: ${part}`);
  const share = <T>(list: readonly T[]): T[] => list.filter((_, index) => index % PARTS[name as keyof typeof PARTS] === Number(number) - 1);
  if (name === 'blows_arms') {
    const bare = await body();
    for (const sheet of share(worn)) {
      const shield = /^worn_shield_hearth_(.+)$/.exec(sheet)?.[1], draw = shield === undefined ? SHEETS[sheet] : (group: string, index: number) => shieldFrame(shield, group, index); if (draw === undefined) throw new Error(`Nobody draws ${sheet}`);
      const groups = frames(every, (pose, face, index) => { const picture = draw(`swing_${pose}_${face}`, index); return picture == null ? blank(80) : cell(picture, sheet); });
      written += await storeSheet(target, tables, `${sheet}_blow`, padWorn(groups), sheet === 'base' ? 'nothing' : 'clothes', bare);
    }
  } else if (name === 'weapons_icons') {
    const colours = JSON.parse(await readFile(new URL('colours.json', root), 'utf8')) as WardrobeColours;
    for (const [kind, design] of [...Object.entries(WEAPON_DESIGNS), ...Object.entries(SHIELD_DESIGNS), ...ALL.PART_NAMES.map(part => [part, part] as const)]) {
      await writeWardrobeIcon(kind, cell(ALL.itemIcon(design, 2), design), cell(ALL.itemIcon(design, 4), design), '-/-/-/-', colours); written += 1;
    }
    console.log(`${part}: ${written} icons.`); continue;
  } else if (name === 'weapons_shields' || name === 'northern_shields') {
    const bare = await body(), like = catalogue.layouts[catalogue.sheets['worn_shield_hearth_common']!.layout]!.map(entry => entry.split(':') as [string, string]);
    for (const design of ofPart(name, Object.values(SHIELD_DESIGNS))) {
      const sheet = `worn_shield_${design}`, draw = (group: string, index: number): Cell => cell(shieldFrame(design, group, index), sheet);
      written += await storeSheet(target, tables, sheet, padWorn(Object.fromEntries(like.map(([group, count]) => [group, Array.from({ length: Number(count) }, (_, index) => draw(group, index))]))), 'nothing', {});
      written += await storeSheet(target, tables, `${sheet}_blow`, padWorn(frames(every, (pose, face, index) => draw(`swing_${pose}_${face}`, index))), 'clothes', bare);
      pieces[`shield_${design}`] = { slot: 'shield', sheet };
    }
  } else if (name === 'weapons_held' || name === 'northern_held') for (const design of share(ofPart(name, newHeld))) {
    const sheet = `held_${design}`;
    written += await storeSheet(target, tables, sheet, Object.fromEntries(Object.entries(ALL.groupsOf(design)).map(([group, count]) => [group, Array.from({ length: count }, (_, index) => cell(ALL.carryFrame(design, group, index), design))])), 'nothing', {});
    const poses = byDesign.get(design); if (poses !== undefined) written += await storeSheet(target, tables, `${sheet}_blow`, blowsOf(design, poses), 'nothing', {});
    held[design] = { way: ALL.wayText(design), carry: ALL.carryOf(design), sheet };
  } else for (const [design, poses] of share([...byDesign].filter(([design]) => !newHeld.has(design)))) {
    if (DESIGNS[design] === undefined) throw new Error(`Nobody draws ${design}`);
    written += await storeSheet(target, tables, `held_${design}_blow`, blowsOf(design, poses), 'nothing', {});
  }
  await writeFile(join(target, `${part}.json`), `${JSON.stringify({ ...(Object.keys(pieces).length > 0 ? { pieces } : {}), ...(Object.keys(held).length > 0 ? { held } : {}), layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
  console.log(`${part}: ${Object.keys(tables.sheets).length} sheets, ${(written / 1024).toFixed(0)} KB.`);
}
