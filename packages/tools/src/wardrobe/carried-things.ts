import { heldItemLook } from '@orchard/ui/wardrobe/items';
import type { ThingSize } from '@orchard/ui/wardrobe/catalogue';
import { assetsRoot, readJson } from '../assets/load.js';
import type { DetailArt } from '../assets/detail-art.js';
import { framesForAsset, resolveColor } from '../assets/pixels.js';
import type { AssetSource, PaletteSource } from '../assets/types.js';
import { reduceCell, type Cell } from './reduce.js';
import { encodeSheet } from './sheet-format.js';

/**
 * Things without a drawing of their own in the hand (wiki: Roadmap/How People Hold Things): seeds, food, potions, books in
 * the closed hand, furniture and machines in both arms. They are carried as their item picture, made smaller here, so a new
 * item needs nothing. Runs with every atlas build.
 */
export interface CarriedItem { readonly kind: string; readonly asset: string; readonly animation?: string; readonly size: ThingSize }
interface ItemRow { readonly id: string; readonly icon: { readonly asset: string; readonly animation?: string }; readonly tags: readonly string[] }
/** The side of the picture in native pixels, and of its cell. */
const SIZES = { small: { picture: 5.5, cell: 8 }, big: { picture: 12, cell: 16 } } as const;
/** The dark line round everything that is held. */
const INK = [38, 22, 34] as const;

/** Every item that no design of the wardrobe shows. What one can put down is big. */
export function carriedItems(items: readonly ItemRow[]): readonly CarriedItem[] {
  return items.map(({ id, icon, tags }) => ({ kind: id.slice('item:'.length), ...icon, size: tags.includes('item.placeable') ? 'big' as const : 'small' as const }))
    .filter(({ kind }) => kind !== 'empty' && heldItemLook(kind) === undefined);
}
/** The straw target can be lifted, but nobody has it as an item. */
const TARGET: CarriedItem = { kind: 'archery_target', asset: 'prop_cf_archery_target', size: 'big' };
export async function repositoryItems(): Promise<readonly CarriedItem[]> { return [...carriedItems(await readJson(new URL('content/items.json', assetsRoot)) as readonly ItemRow[]), TARGET]; }

const channel = (colour: number, index: number): number => colour >>> index * 8 & 255;
/** Cuts off the empty border and makes the picture at most `side` 2x pixels large, with a dark line round it. Nothing stays half transparent. */
export function shrink({ width, height, rgba }: Cell, side: number): Cell {
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) if (rgba[y * width + x]! >>> 24 > 200) { left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
  if (right <= left) return { width: 0, height: 0, rgba: new Uint32Array(0) };
  const factor = Math.max(1, Math.max(right - left, bottom - top) / side), w = Math.max(1, Math.round((right - left) / factor)), h = Math.max(1, Math.round((bottom - top) / factor)), out = new Uint32Array(w * h);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    const sum = [0, 0, 0]; let count = 0;
    for (let v = 0; v < 4; v += 1) for (let u = 0; u < 4; u += 1) {
      const colour = rgba[Math.min(height - 1, top + Math.floor((y + (v + .5) / 4) * factor)) * width + Math.min(width - 1, left + Math.floor((x + (u + .5) / 4) * factor))]!;
      if (colour >>> 24 > 200) { count += 1; for (let index = 0; index < 3; index += 1) sum[index]! += channel(colour, index); }
    }
    if (count >= 8) out[y * w + x] = (0xff000000 | Math.round(sum[2]! / count) << 16 | Math.round(sum[1]! / count) << 8 | Math.round(sum[0]! / count)) >>> 0;
  }
  const clear = (x: number, y: number): boolean => x < 0 || y < 0 || x >= w || y >= h || out[y * w + x] === 0;
  const edge = [...out].flatMap((colour, at) => { const x = at % w, y = Math.floor(at / w); return colour !== 0 && (clear(x - 1, y) || clear(x + 1, y) || clear(x, y - 1) || clear(x, y + 1)) ? [at] : []; });
  for (const at of edge) out[at] = [0, 1, 2].reduce((colour, index) => colour | Math.round(channel(out[at]!, index) * .22 + INK[index]! * .78) << index * 8, 0xff000000) >>> 0;
  return { width: w, height: h, rgba: out };
}
/** At most 255 colours for a whole sheet, because its PNG has one palette: the colours are halved again and again along their widest channel. */
export function fewColours(cells: readonly Cell[], limit = 255): readonly Cell[] {
  const count = new Map<number, number>(); for (const { rgba } of cells) for (const colour of rgba) if (colour !== 0) count.set(colour, (count.get(colour) ?? 0) + 1);
  if (count.size <= limit) return cells;
  const width = (box: readonly number[]): readonly [number, number] => [0, 1, 2].map(index => { const values = box.map(colour => channel(colour, index)); return [Math.max(...values) - Math.min(...values), index] as const; }).reduce((best, next) => next[0] > best[0] ? next : best);
  const boxes = [{ colours: [...count.keys()], width: width([...count.keys()]) }];
  while (boxes.length < limit) {
    boxes.sort((one, two) => two.width[0] - one.width[0]); const { colours, width: [spread, index] } = boxes[0]!; if (spread === 0) break;
    colours.sort((one, two) => channel(one, index) - channel(two, index)); const middle = colours.length >> 1, halves = [colours.slice(0, middle), colours.slice(middle)];
    boxes.splice(0, 1, ...halves.map(half => ({ colours: half, width: width(half) })));
  }
  const nearest = new Map(boxes.flatMap(({ colours }) => {
    const weight = colours.reduce((sum, colour) => sum + count.get(colour)!, 0), mean = [0, 1, 2].reduce((colour, index) => colour | Math.round(colours.reduce((sum, own) => sum + channel(own, index) * count.get(own)!, 0) / weight) << index * 8, 0xff000000) >>> 0;
    return colours.map(colour => [colour, mean] as const);
  }));
  return cells.map(cell => ({ ...cell, rgba: cell.rgba.map(colour => nearest.get(colour) ?? 0) }));
}
/** Stands the picture on the lower edge of a square cell, in its middle or at its left side. */
function stand(picture: Cell, side: number, left: number): Cell {
  const rgba = new Uint32Array(side * side); for (let y = 0; y < picture.height; y += 1) rgba.set(picture.rgba.subarray(y * picture.width, (y + 1) * picture.width), (side - picture.height + y) * side + left);
  return { width: side, height: side, rgba };
}

export interface ThingSheets { readonly things: Readonly<Record<string, ThingSize>>; readonly sheets: Readonly<Record<string, { readonly layout: readonly string[]; readonly map: readonly number[]; readonly cells: number; readonly size: number; readonly native: Buffer; readonly detail: Buffer }>> }
/** The two sheets. A small thing has one cell; a big one has two: before the chest, and seen from the side with its left edge at the body. */
export function thingSheets(items: readonly CarriedItem[], assets: ReadonlyMap<string, AssetSource>, detail: DetailArt[2], palette: PaletteSource): ThingSheets {
  const sheets: Record<string, ThingSheets['sheets'][string]> = {};
  for (const size of ['small', 'big'] as const) {
    const { picture, cell: native } = SIZES[size], known = new Map<string, readonly number[]>(), cells: Cell[] = [], layout: string[] = [], map: number[] = [];
    for (const { kind, asset, animation } of items.filter(item => item.size === size)) {
      const key = `${asset} ${animation ?? ''}`; let mine = known.get(key);
      if (mine === undefined) {
        const small = shrink(itemPicture(assets, detail, palette, asset, animation), picture * 2), side = native * 2, middle = Math.floor((side - small.width) / 2);
        mine = (size === 'big' ? [Math.max(0, middle - 1), 0] : [middle]).map(left => cells.push(stand(small, side, left)) - 1); known.set(key, mine);
      }
      layout.push(`${kind}:${mine.length}`); map.push(...mine);
    }
    const drawn = fewColours(cells);
    if (drawn.length > 0) sheets[`thing_${size}`] = { layout, map, cells: drawn.length, size: native, detail: encodeSheet(drawn), native: encodeSheet(drawn.map(cell => reduceCell(cell))) };
  }
  return { things: Object.fromEntries(items.map(({ kind, size }) => [kind, size])), sheets };
}
/** The first frame of the item's picture at 2x: the redrawn one, or else the native one with every pixel twice. */
function itemPicture(assets: ReadonlyMap<string, AssetSource>, detail: DetailArt[2], palette: PaletteSource, name: string, animation?: string): Cell {
  const asset = assets.get(name); if (asset === undefined) throw new Error(`Item picture without an asset: ${name}`);
  const groups = framesForAsset(asset), wanted = animation ?? Object.keys(groups)[0]!; let first = 0;
  for (const [group, grids] of Object.entries(groups)) { if (group === wanted) break; first += grids.length; }
  const [w, h] = asset.size, width = w * 2, height = h * 2, rgba = new Uint32Array(width * height), art = detail.get(name);
  if (groups[wanted] === undefined) throw new Error(`Item picture without its frame: ${name} ${wanted}`);
  const grid = groups[wanted]![0]!, plain = (x: number, y: number): number => { const [r, g, b, a] = resolveColor(grid[y]?.[x] ?? '.', palette, {}, asset.markers ?? {}, asset.sourcePalette ?? {}); return (a << 24 | b << 16 | g << 8 | r) >>> 0; };
  const pixels = art === undefined ? Uint32Array.from({ length: w * h }, (_, at) => plain(at % w, Math.floor(at / w))) : new Uint32Array(art.rgba.slice().buffer);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rgba[y * width + x] = art === undefined ? pixels[(y >> 1) * w + (x >> 1)]! : pixels[y * art.width + first * width + x]!;
  return { width, height, rgba };
}
