/**
 * Imports the wardrobe (wiki: Roadmap/Mix and Match Wardrobe) from the art folder of ART-D1:
 *
 *   npm run import:wardrobe -w @orchard/tools -- /path/to/art/hd
 *
 * Writes `packages/assets/wardrobe`: `detail/<sheet>.png` (2x, as drawn), `native/<sheet>.png` (1x, see
 * `wardrobe/reduce.ts`), `catalogue.json` (designs, sheets and frame order) and `colours.json` (the one colour table).
 *
 * A sheet holds every pose of one layer of one design: standing, working, riding and lying. Equal cells are kept once.
 * The arms of the poses in `out/player/new/pose_*` and the things of `carry_*` come from `families/held/holding.mjs`
 * (wiki: Roadmap/How People Hold Things). `carry.json` says how every design is carried.
 * The sheets are PNG files, not `*.sprite.json`: as text they would be about 180 MB.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { workspaceRoot } from './assets/load.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';
import { encodeSheet } from './wardrobe/sheet-format.js';

type Groups = Record<string, Cell[]>;
interface Source { readonly size: readonly [number, number]; readonly frames: Readonly<Record<string, number>>; readonly [key: string]: unknown }
const ROLES = ['main', 'trim', 'accent', 'lining'] as const;
/** Two names for the same wood, from before there was one table. */
const SAME_WOOD: Readonly<Record<string, string>> = { walnut: 'dark', cherry: 'red' };
const SHADOWLESS = 255;

const art = resolve(process.argv[2] ?? '');
if (!existsSync(join(art, 'out/player/new/wardrobe.json'))) throw new Error('Usage: import:wardrobe -- <art/hd folder>');
const target = fileURLToPath(new URL('packages/assets/wardrobe/', workspaceRoot));
const json = async <T>(path: string): Promise<T> => JSON.parse(await readFile(path, 'utf8')) as T;
const module = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(art, 'families', path)).href) as T;

/** Every pixel of these sheets is either clear, opaque or a shadow that is dropped, so a canvas gives the exact colours back. */
async function decodePng(bytes: Buffer): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  const image = await loadImage(bytes), context = createCanvas(image.width, image.height).getContext('2d'); context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, rgba: new Uint8Array(context.getImageData(0, 0, image.width, image.height).data.buffer) };
}
function cut(png: { width: number; height: number; rgba: Uint8Array }, width: number, height: number, frames: Readonly<Record<string, number>>): Groups {
  const pixels = new Uint32Array(png.rgba.slice().buffer), groups: Groups = {}; let index = 0;
  for (const [group, count] of Object.entries(frames)) groups[group] = Array.from({ length: count }, () => {
    const rgba = new Uint32Array(width * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const colour = pixels[y * png.width + index * width + x]!;
      // The shipped base sheets carry a baked ground shadow. The world draws its own.
      if (colour >>> 24 === SHADOWLESS) rgba[y * width + x] = colour;
    }
    index += 1; return { width, height, rgba };
  });
  if (index * width !== png.width || png.height !== height) throw new Error(`Sheet is ${png.width}x${png.height}, expected ${index * width}x${height}`);
  return groups;
}
async function sheet(name: string): Promise<Groups> {
  const file = join(art, 'out/player/new', name), shipped = join(art, 'out/player', `${name}.hd2.png`);
  const source = existsSync(`${file}.json`) ? await json<Source>(`${file}.json`) : null;
  if (source !== null) return cut(await decodePng(await readFile(`${file}.hd2.png`)), source.size[0] * 2, source.size[1] * 2, source.frames);
  const asset = await json<{ size: [number, number]; frames: Record<string, unknown[]> }>(fileURLToPath(new URL(`packages/assets/characters/${name}.sprite.json`, workspaceRoot)));
  return cut(await decodePng(await readFile(shipped)), asset.size[0] * 2, asset.size[1] * 2, Object.fromEntries(Object.entries(asset.frames).map(([group, frames]) => [group, frames.length])));
}
/** Worn cells share one 40x40 canvas: a standing actor keeps its 32 px cell in the middle, a lying one uses all of it. */
function pad(groups: Groups): Groups {
  return Object.fromEntries(Object.entries(groups).map(([group, cells]) => [group, cells.map(cell => {
    if (cell.width === 80) return cell;
    const rgba = new Uint32Array(80 * 80);
    for (let y = 0; y < 80; y += 1) rgba.set(cell.rgba.subarray(y * 64, (y + 1) * 64), y * 80 + 8);
    return { width: 80, height: 80, rgba };
  })]));
}
const worn = async (...names: string[]): Promise<Groups> => Object.assign({}, ...(await Promise.all(names.map(sheet))).map(pad)) as Groups;

interface Tables { readonly frameLists: string[][]; readonly maps: number[][] }
interface SheetRecord { readonly layout: number; readonly map: number; readonly cells: number; readonly size: number }
const tables: Tables = { frameLists: [], maps: [] }, sheets: Record<string, SheetRecord> = {};
const intern = <T>(list: T[], value: T): number => { const key = JSON.stringify(value), found = list.findIndex(item => JSON.stringify(item) === key); return found >= 0 ? found : list.push(value) - 1; };
/** Poses that nobody takes any more: the arm held out to the side, and the bow beside the face. */
const RETIRED = /^(hold_idle|hold_walk|ranged_weapon)_/;
const files = new Set((await readdir(join(art, 'out/player/new'))).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)));
/** A worn sheet without the retired poses and with the new ones. */
async function posed(name: string, groups: Groups): Promise<Groups> {
  const kept = Object.fromEntries(Object.entries(groups).filter(([group]) => !RETIRED.test(group)));
  return files.has(`pose_${name}`) ? { ...kept, ...pad(await sheet(`pose_${name}`)) } : kept;
}
let written = 0;
/** The bare body in native pixels, for every worn frame. It tells the reduction what lies under a piece. */
let body: Groups = {};
async function store(name: string, drawn: Groups, over: 'clothes' | 'head' | 'nothing' = 'nothing'): Promise<string> {
  const groups = await posed(name, drawn);
  const seen = new Map<string, number>(), cells: Cell[] = [], small: Cell[] = [], map: number[] = [];
  for (const [group, list] of Object.entries(groups)) for (const [index, cell] of list.entries()) {
    const native = reduceCell(cell, over === 'nothing' ? undefined : body[group]?.[index], over === 'head');
    const key = createHash('sha1').update(new Uint8Array(cell.rgba.buffer)).update(new Uint8Array(native.rgba.buffer)).digest('latin1');
    if (!seen.has(key)) { seen.set(key, cells.length); cells.push(cell); small.push(native); }
    map.push(seen.get(key)!);
  }
  const detail = encodeSheet(cells), native = encodeSheet(small);
  await Promise.all([writeFile(join(target, 'detail', `${name}.png`), detail), writeFile(join(target, 'native', `${name}.png`), native)]);
  written += detail.length + native.length;
  sheets[name] = { layout: intern(tables.frameLists, Object.entries(groups).map(([group, list]) => `${group}:${list.length}`)), map: intern(tables.maps, map), cells: cells.length, size: cells[0]!.width / 2 };
  return name;
}

/** Colours of a design as `metal.steel/wood.oak/cloth.red/leather.brown`, in the order of the four roles. `-` = the design does not use it. */
const wayText = (colours: Readonly<Partial<Record<string, readonly [string, string]>>>): string =>
  ROLES.map(role => colours[role]).map(entry => entry === undefined ? '-' : `${entry[0]}.${entry[0] === 'wood' ? SAME_WOOD[entry[1]] ?? entry[1] : entry[1]}`).join('/');
function heldWay(source: Source): string {
  const colours = source['colours'] as Record<string, string> | undefined;
  if (colours !== undefined) return wayText(Object.fromEntries(Object.entries(colours).map(([role, value]) => [role, value.split('.') as unknown as [string, string]])));
  const kinds = (source['kinds'] ?? source['roles']) as Record<string, string>, names = (source['way'] as string).split('/');
  return wayText(Object.fromEntries(ROLES.flatMap((role, index) => kinds[role] && names[index] ? [[role, [kinds[role], names[index]]]] : [])));
}

interface Piece { slot: string; sheet: string; front: boolean; replaces: string | null; hair: string | null; over?: string; low?: boolean; default: Record<string, [string, string]> }
const empty = (cell: Cell): boolean => cell.rgba.every(colour => colour === 0);

await rm(target, { recursive: true, force: true });
await Promise.all(['native', 'detail'].map(folder => mkdir(join(target, folder), { recursive: true })));
const wardrobe = await json<{ roles: Record<string, string[]>; ramps: Record<string, Record<string, string[]>>; pieces: Record<string, Piece> }>(join(art, 'out/player/new/wardrobe.json'));
const people = await json<{ hair: { key: string[]; colours: Record<string, string[]> }; skin: Record<string, { eyes: string; swap: [string, string][] }>; eyes: { key: string; colours: Record<string, string> } }>(join(art, 'out/player/new/tints_people.json'));
const tools = await module<{ EXTRA: Record<string, Record<string, { ramp: string[] }>> }>('held/tools-kit.mjs');
const magic = await module<{ HELD_RAMPS: Record<string, Record<string, { ramp: string[] }>> }>('held/magic-kit.mjs');
const ramps = (kind: string): Record<string, string[]> => Object.fromEntries([...Object.entries(magic.HELD_RAMPS[kind] ?? {}), ...Object.entries(tools.EXTRA[kind] ?? {})].map(([name, { ramp }]) => [name, ramp]));
const colours = {
  keys: { ...wardrobe.roles, hair: people.hair.key },
  ramps: { ...wardrobe.ramps, wood: ramps('wood'), bone: ramps('bone'), gem: ramps('gem') },
  hair: people.hair.colours,
  skin: { key: people.skin['light']!.swap.filter(([from]) => from !== people.eyes.key).map(([from]) => from),
    tones: Object.fromEntries(Object.entries(people.skin).map(([tone, { eyes, swap }]) => [tone, { eyes, ramp: swap.filter(([from]) => from !== people.eyes.key).map(([, to]) => to) }])) },
  eyes: people.eyes,
};

const bare = await posed('base', await worn('player_cf_base', 'action_cf_base', 'rider_cf_base', 'player_lying_base'));
body = Object.fromEntries(Object.entries(bare).map(([group, cells]) => [group, cells.map(cell => reduceCell(cell))]));
await store('base', bare);
const carry = await json<{ classes: Record<string, { ready: string; rest: string }>; designs: Record<string, string>; hand: Record<string, [number, number][]> }>(join(art, 'out/player/new/carry.json'));
const pieces: Record<string, object> = {}, held: Record<string, object> = {}, quivers: Record<string, object> = {};
for (const [id, piece] of Object.entries(wardrobe.pieces)) {
  const name = `worn_${id}`;
  pieces[id] = { slot: piece.slot, way: wayText(piece.default), sheet: await store(name, await worn(name, `${name}_lying`), piece.slot === 'head' ? 'head' : 'clothes'),
    ...(piece.front ? { front: await store(`${name}_front`, await worn(`${name}_front`, `${name}_front_lying`), 'clothes') } : {}),
    ...(piece.slot === 'head' ? { hair: piece.hair ?? 'show' } : {}), ...(piece.over === 'feet' ? { overFeet: true } : {}), ...(piece.low === true ? { bareToes: true } : {}) };
}
const RANKS = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
for (const rank of RANKS) for (const slot of ['head', 'body', 'legs', 'feet', 'hands', 'shield']) {
  const name = `player_worn_hearth_${rank}_${slot}`;
  pieces[`${slot}_hearth_${rank}`] = { slot, sheet: await store(`worn_${slot}_hearth_${rank}`, await worn(name, ...(slot === 'shield' ? [] : [`player_lying_hearth_${rank}_${slot}`])), slot === 'head' ? 'head' : 'clothes'),
    ...(slot === 'head' ? { hair: 'under' } : {}) };
}
await store('hands', await worn('player_cf_hands', 'action_cf_hands', 'rider_cf_hands', 'player_lying_hands'), 'clothes');
const shipped = { shirt: { farmer_green: 'farmer_shirt' }, pants: { farmer_white_brown: 'farmer_pants' }, shoes: { brown: 'shoes' } } as Record<string, Record<string, string>>;
const starters: Record<string, string[]> = { shirt: ['green', 'blue', 'orange', 'purple', 'red', 'white_brown'].map(name => `farmer_${name}`), pants: ['white_brown', 'black', 'blue', 'green', 'red'].map(name => `farmer_${name}`), shoes: ['brown', 'black', 'blue', 'green', 'red'] };
for (const [slot, names] of Object.entries(starters)) for (const name of names) {
  const plain = shipped[slot]![name] ?? `${slot}_${name}`;
  await store(`start_${slot}_${name}`, await worn(`player_cf_${plain}`, `action_cf_${slot}_${name}`, `rider_cf_${plain}`, `player_lying_${slot}_${name}`), 'clothes');
  if (slot === 'pants') await store(`start_pants_${name}_ankle`, await worn(`player_worn_pants_${name}_ankle`, `player_worn_pants_${name}_ankle_lying`), 'clothes');
}
const hair: string[] = [], beards: string[] = [];
for (const name of [...files].sort()) {
  const style = /^hair_(.+?)(?<!_under|_fringe)$/.exec(name)?.[1], beard = /^beard_(.+?)(?<!_fringe)$/.exec(name)?.[1];
  if (style !== undefined) { hair.push(style); for (const cutName of ['', '_under', '_fringe']) await store(name + cutName, await worn(name + cutName, `player_lying_${name}${cutName}`), 'head'); }
  if (beard !== undefined) { beards.push(beard); for (const cutName of ['', '_fringe']) await store(name + cutName, await worn(name + cutName, `player_lying_${name}${cutName}`), 'head'); }
  const design = /^held_(.+?)(?<!_front|_lying)$/.exec(name)?.[1]; if (design === undefined) continue;
  const source = await json<Source>(join(art, 'out/player/new', `${name}.json`)), way = heldWay(source);
  if (design.startsWith('quiver_')) quivers[design] = { way, sheet: await store(name, await worn(name, `${name}_lying`)), front: await store(`${name}_front`, await worn(`${name}_front`)) };
  else held[design] = { way, carry: carry.designs[design], sheet: await store(name, await carried(design, renameAxe(await sheet(name)))) };
}
/** The axe sheets call their group `axe_*`, the body `swing_axe_*`. One name is enough. */
function renameAxe(groups: Groups): Groups { return Object.fromEntries(Object.entries(groups).map(([group, cells]) => [group.replace(/^axe_/, 'swing_axe_'), cells])); }
for (const tier of ['wooden', 'stone', 'copper', 'iron', 'silver', 'gold', ...RANKS.map(rank => `hearth_${rank}`)]) {
  const swing = await sheet(tier === 'iron' ? 'tool_cf_iron_sword_action' : `tool_${tier}_sword`), whole = await carried(`sword_${tier}`, swing);
  // The shipped sword vanishes in the last frame of a swing. Here it stays in the hand.
  for (const [group, cells] of Object.entries(swing)) whole[group] = cells.map(cell => empty(cell) ? whole[`idle_one_${group.split('_').at(-1)!}`]![0]! : cell);
  held[`sword_${tier}`] = { carry: carry.designs[`sword_${tier}`], sheet: await store(`held_sword_${tier}`, whole) };
  if (tier !== 'stone') held[`bow_${tier}`] = { carry: carry.designs[`bow_${tier}`], sheet: await store(`held_bow_${tier}`, await carried(`bow_${tier}`, {})) };
}
/** At work a design keeps its own drawings; at rest, in the hand and in a cast it is drawn by its class. */
async function carried(design: string, drawn: Groups): Promise<Groups> {
  if (carry.designs[design] === undefined) throw new Error(`${design} has no carry class`);
  return { ...Object.fromEntries(Object.entries(drawn).filter(([group]) => /^(swing|water|fish)_/.test(group))), ...await sheet(`carry_${design}`) };
}
for (const strap of ['strap', 'strap_bow']) await store(strap, await worn(`carry_${strap}`), 'clothes');
const hands = Object.fromEntries(Object.entries(carry.hand).filter(([group]) => bare[group] !== undefined));
await writeFile(join(target, 'colours.json'), `${JSON.stringify(colours)}\n`);
await writeFile(join(target, 'catalogue.json'), `${JSON.stringify({ schemaVersion: 2, pieces, held, carries: carry.classes, hands, quivers, hair, beards, starters, layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets })}\n`);
console.log(`Imported ${Object.keys(sheets).length} wardrobe sheets, ${(written / 1024 / 1024).toFixed(1)} MB.`);
