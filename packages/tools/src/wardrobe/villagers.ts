import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { reduceCell } from './reduce.js';
import { cutStrip, decodePng, padWorn, storeSheet, type Groups, type SheetRecord, type SheetTables } from './sheet-store.js';

interface Strip { readonly size: readonly [number, number]; readonly frames: Readonly<Record<string, number>>; readonly slot?: 'head' | 'body' | 'legs'; readonly task?: string }
interface Catalogue { pieces: Record<string, { sheet: string; people?: true }>; tasks?: Record<string, { sheet: string }>; layouts: string[][]; maps: string[]; sheets: Record<string, SheetRecord>; [key: string]: unknown }

/** The workshop calls the heads by first names. Names may change, so here they are called by the id of the person. */
const HEADS: Readonly<Record<string, string>> = { orrin: 'delve_quartermaster', bob: 'farmer_bob', fin: 'fisherman_fin', iona: 'willow_archivist', pip: 'willow_harbour_guide', otto: 'willow_resident_farmer',
  wren: 'willow_resident_orchard', tavi: 'willow_storekeeper', ada: 'willow_furnisher', ellis: 'willow_resident_reader', marlow: 'marlow', nell: 'willow_cook', rowan: 'willow_carpenter', fern: 'willow_resident_gardener',
  bram: 'willow_smith', mara: 'willow_innkeeper' };
const pieceOf = (name: string): string => name.startsWith('head_villager_') ? `head_${HEADS[name.slice('head_villager_'.length)]!}` : name;
/** What the people of the village do. They neither ride nor fight, so their clothes have no drawings for it. */
const DONE = /^(idle|walk|sitting|lying|work|eat|wash)_(down|right|up)$/;
const only = (groups: Groups): Groups => Object.fromEntries(Object.entries(groups).filter(([group]) => DONE.test(group)));

/**
 * Adds the hats, heads, shirts and trousers of the people of the village, and what they have in their hands at work, to a
 * wardrobe that is already imported. Everything else stays as it is; a second run gives the same files again.
 */
export async function addVillagers(art: string, target: string): Promise<number> {
  const folder = join(art, 'out/bible/villagers'), list = join(folder, 'villagers.json'); if (!existsSync(list)) return 0;
  const { sheets: strips } = JSON.parse(await readFile(list, 'utf8')) as { sheets: Record<string, Strip> };
  const path = join(target, 'catalogue.json'), catalogue = JSON.parse(await readFile(path, 'utf8')) as Catalogue;
  const tables: SheetTables = { frameLists: [], maps: [], sheets: {} }, layouts = new Map<number, number>(), maps = new Map<number, number>();
  const moved = <T>(seen: Map<number, number>, to: T[], from: number, value: T): number => { if (!seen.has(from)) seen.set(from, to.push(value) - 1); return seen.get(from)!; };
  // Without the villagers of an earlier import, and without the frame lists that only they had.
  const own = new Set([...Object.keys(strips), ...Object.values(catalogue.pieces).flatMap(piece => piece.people === true ? [piece.sheet] : [])]);
  const kept = Object.entries(catalogue.sheets).filter(([name]) => !own.has(name));
  for (const index of catalogue.layouts.keys()) if (kept.some(([, { layout }]) => layout === index)) moved(layouts, tables.frameLists, index, catalogue.layouts[index]!);
  for (const index of catalogue.maps.keys()) if (kept.some(([, { map }]) => map === index)) moved(maps, tables.maps, index, catalogue.maps[index]!.split(' ').map(Number));
  for (const [name, record] of kept) tables.sheets[name] = { ...record, layout: layouts.get(record.layout)!, map: maps.get(record.map)! };

  const strip = async (name: string): Promise<Groups> => { const { size: [width, height], frames } = strips[name]!; return cutStrip(await decodePng(await readFile(join(folder, `${name}.png`))), width * 2, height * 2, frames); };
  const base = await strip('base_task'), body = Object.fromEntries(Object.entries(padWorn(base)).map(([group, cells]) => [group, cells.map(cell => reduceCell(cell))]));
  Object.assign(body, await nativeBody(catalogue, target));
  const pieces = Object.fromEntries(Object.entries(catalogue.pieces).filter(([, piece]) => piece.people !== true)), tasks: Record<string, { sheet: string }> = {}; let bytes = 0;
  for (const [name, { slot, task }] of Object.entries(strips)) {
    if (name.endsWith('_lying')) continue;
    if (task !== undefined) { bytes += await storeSheet(target, tables, name, await strip(name), 'nothing', body); tasks[name.replace(/^held_task_/, '')] = { sheet: name }; continue; }
    if (slot === undefined) { bytes += await storeSheet(target, tables, name, padWorn(await strip(name)), name === 'base_task' ? 'nothing' : 'clothes', body); continue; }
    const piece = pieceOf(name), sheet = `worn_${piece}`;
    bytes += await storeSheet(target, tables, sheet, only({ ...padWorn(await strip(name)), ...await strip(`${name}_lying`) }), slot === 'head' ? 'head' : 'clothes', body);
    Object.assign(pieces, { [piece]: { slot, sheet, people: true, ...(slot === 'head' ? { hair: 'hide' } : {}) } });
  }
  await writeFile(path, `${JSON.stringify({ ...catalogue, pieces, tasks, layouts: tables.frameLists, maps: tables.maps.map(map => map.join(' ')), sheets: tables.sheets })}\n`);
  return bytes;
}

/** The bare body of the players in native pixels, for the poses the villagers share with them. */
export async function nativeBody(catalogue: Pick<Catalogue, 'layouts' | 'maps' | 'sheets'>, target: string): Promise<Groups> {
  const { layout, map, size } = catalogue.sheets['base']!, cells = catalogue.maps[map]!.split(' ').map(Number), body: Groups = {}; let frame = 0;
  const png = await decodePng(await readFile(join(target, 'native', 'base.png'))), pixels = new Uint32Array(png.rgba.slice().buffer), columns = png.width / size;
  for (const entry of catalogue.layouts[layout]!) {
    const [group, count] = entry.split(':') as [string, string];
    body[group] = Array.from({ length: Number(count) }, () => {
      const cell = cells[frame++]!, rgba = new Uint32Array(size * size), left = cell % columns * size, top = Math.floor(cell / columns) * size;
      for (let y = 0; y < size; y += 1) rgba.set(pixels.subarray((top + y) * png.width + left, (top + y) * png.width + left + size), y * size);
      return { width: size, height: size, rgba };
    });
  }
  return body;
}
