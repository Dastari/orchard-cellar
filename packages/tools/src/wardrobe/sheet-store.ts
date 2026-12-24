import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { reduceCell, type Cell } from './reduce.js';
import { encodeSheet } from './sheet-format.js';

/** The 2x cells of every pose of one layer. */
export type Groups = Record<string, Cell[]>;
export interface SheetRecord { readonly layout: number; readonly map: number; readonly cells: number; readonly size: number }
export interface SheetTables { readonly frameLists: string[][]; readonly maps: number[][]; readonly sheets: Record<string, SheetRecord> }
const SHADOWLESS = 255;

/** Every pixel of these sheets is either clear, opaque or a shadow that is dropped, so a canvas gives the exact colours back. */
export async function decodePng(bytes: Buffer): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  const image = await loadImage(bytes), context = createCanvas(image.width, image.height).getContext('2d'); context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, rgba: new Uint8Array(context.getImageData(0, 0, image.width, image.height).data.buffer) };
}
/** Cuts a strip into the frames of its poses. `width` and `height` are those of one cell in the strip. */
export function cutStrip(png: { width: number; height: number; rgba: Uint8Array }, width: number, height: number, frames: Readonly<Record<string, number>>): Groups {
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
/** Worn cells share one 40x40 canvas: a standing actor keeps its 32 px cell in the middle, a lying one uses all of it. */
export function padWorn(groups: Groups): Groups {
  return Object.fromEntries(Object.entries(groups).map(([group, cells]) => [group, cells.map(cell => {
    if (cell.width === 80) return cell;
    const rgba = new Uint32Array(80 * 80);
    for (let y = 0; y < 80; y += 1) rgba.set(cell.rgba.subarray(y * 64, (y + 1) * 64), y * 80 + 8);
    return { width: 80, height: 80, rgba };
  })]));
}
const intern = <T>(list: T[], value: T): number => { const key = JSON.stringify(value), found = list.findIndex(item => JSON.stringify(item) === key); return found >= 0 ? found : list.push(value) - 1; };

/** Writes one sheet at both sizes and enters it in the tables. Equal cells are kept once. `body` is the bare body in native pixels. Answers the bytes written. */
export async function storeSheet(target: string, tables: SheetTables, name: string, groups: Groups, over: 'clothes' | 'head' | 'nothing', body: Groups): Promise<number> {
  const seen = new Map<string, number>(), cells: Cell[] = [], small: Cell[] = [], map: number[] = [];
  for (const [group, list] of Object.entries(groups)) for (const [index, cell] of list.entries()) {
    const native = reduceCell(cell, over === 'nothing' ? undefined : body[group]?.[index], over === 'head');
    const key = createHash('sha1').update(new Uint8Array(cell.rgba.buffer)).update(new Uint8Array(native.rgba.buffer)).digest('latin1');
    if (!seen.has(key)) { seen.set(key, cells.length); cells.push(cell); small.push(native); }
    map.push(seen.get(key)!);
  }
  const detail = encodeSheet(cells), native = encodeSheet(small);
  await Promise.all([writeFile(join(target, 'detail', `${name}.png`), detail), writeFile(join(target, 'native', `${name}.png`), native)]);
  tables.sheets[name] = { layout: intern(tables.frameLists, Object.entries(groups).map(([group, list]) => `${group}:${list.length}`)), map: intern(tables.maps, map), cells: cells.length, size: cells[0]!.width / 2 };
  return detail.length + native.length;
}
