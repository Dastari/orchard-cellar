/**
 * Imports the windows, doors, stairs and furniture of the old house from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-old-house-art.ts /path/to/art/hd [name...]
 *
 * The drawings are functions there and `oldhousegame.mjs` lists them. Every one becomes `props/prop_old_house_<name>.sprite.json`
 * at half size in its own colours, with the drawing itself beside it as detail art. All of them are in the dark colours; the style
 * `country` turns them pale. Only the windows have a pale drawing of their own, because the front of a pale house has other frames.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
/** A solid thing drawn at two pixels per native one: `foot` is the row it stands on, `cx` where its left edge is. */
interface Piece { readonly im: Picture; readonly over?: Picture | null; readonly shadow?: Uint8Array | null; readonly cx: number; readonly foot: number }
interface Drawn {
  readonly P: Piece; readonly night?: Piece; readonly off?: Piece;
  readonly loop?: readonly [pieces: readonly Piece[], fps: number];
  /** It hangs: the point it is placed by is its lowest row. */
  readonly hangs?: boolean;
  /** Rows from the foot up to the point it is placed by, for a stair that leans on the wall behind it. */
  readonly line?: number;
}
const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-old-house-art.ts <art/hd folder> [name...]');
const { OPENINGS, FURNITURE = {} } = await import(pathToFileURL(join(resolve(folder), 'families/guilds/oldhousegame.mjs')).href) as Record<'OPENINGS' | 'FURNITURE', Readonly<Record<string, () => Drawn>>>;
const FIRE = ['#e0781e', '#f6a42c', '#ffcc4e', '#ffea9a', '#fff8d8'], SHADOW = 0x64;
/** Food in the colours of a flame. It does not burn, so it does not glow in the dark. */
const COLD = new Set(['apple_trays', 'chopping_table', 'pantry_shelf']);

/** Everything of a piece in one picture: the shadow on the floor under it, and what hangs over people on top. */
function whole({ im, over, shadow }: Piece): Picture {
  const data = new Uint8ClampedArray(im.width * im.height * 4);
  for (let at = 0; at < data.length; at += 4) {
    const top = over !== undefined && over !== null && over.data[at + 3]! > 0 ? over.data : im.data;
    if (top[at + 3]! > 0) data.set([top[at]!, top[at + 1]!, top[at + 2]!, 255], at);
    else if (shadow?.[at / 4] === 1) data[at + 3] = SHADOW;
  }
  return { width: im.width, height: im.height, data };
}
const characters = Object.keys((await loadPalette()).colors), detail = fileURLToPath(new URL('detail/old-house/', assetsRoot));
await mkdir(detail, { recursive: true });
/** Translucent pixels are the shadow on the floor, which only the detail art has. */
const cellOf = ({ width, height, data }: Picture): Cell => reduceCell({ width, height, rgba: new Uint32Array(data.slice().buffer).map(colour => colour >>> 24 === 255 ? colour : 0) });
for (const [name, draw] of Object.entries({ ...OPENINGS, ...FURNITURE })) {
  if (only.length > 0 && !only.includes(name)) continue;
  const { P, night, off, loop, hangs = false, line = 0 } = draw(), pieces: Record<string, readonly Piece[]> = { base: loop?.[0] ?? [P], ...(off === undefined ? {} : { off: [off] }), ...(night === undefined ? {} : { night: [night] }) };
  const pictures = Object.entries(pieces).map(([animation, list]) => [animation, list.map(whole)] as const), all = pictures.flatMap(([, list]) => list), { width: W } = all[0]!;
  let left = W, right = 0, top = Infinity, bottom = 0;
  for (const { width, height, data } of all) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]! > 0) {
    left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1);
  }
  // Whole native pixels, with the point it is placed by inside the picture.
  const l = left >> 1, t = top >> 1, foot = hangs ? Math.ceil(bottom / 2) : Math.round(P.foot) - line, size = [Math.ceil(right / 2) - l, Math.max(Math.ceil(bottom / 2), foot + 1) - t] as const, anchor = [Math.round(-P.cx) - l, foot - t] as const;
  const cut = ({ width, height, data }: Picture): Picture => {
    const out = new Uint8ClampedArray(size[0] * size[1] * 16);
    for (let y = 0; y < size[1] * 2 && y + t * 2 < height; y++) out.set(data.subarray(((y + t * 2) * width + l * 2) * 4, ((y + t * 2) * width + Math.min(width, (l + size[0]) * 2)) * 4), y * size[0] * 8);
    return { width: size[0] * 2, height: size[1] * 2, data: out };
  };
  const frames = pictures.map(([animation, list]) => [animation, list.map(cut)] as const), row = frames.flatMap(([, list]) => list), cells = frames.map(([animation, list]) => [animation, list.map(cellOf)] as const);
  const { named, sourcePalette } = namedColours(cells.flatMap(([, list]) => list), characters), strip = new Uint8Array(row.length * size[0] * size[1] * 16);
  row.forEach(({ width, height, data }, index) => { for (let y = 0; y < height; y++) strip.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * row.length + index * width) * 4); });
  const asset = `prop_old_house_${name}`, file = `${asset}.hd2.png`, glowing = COLD.has(name) ? [] : Object.values(sourcePalette).filter(colour => FIRE.includes(colour));
  await writeFile(join(detail, file), encodePng(size[0] * 2 * row.length, size[1] * 2, strip));
  await writeFile(fileURLToPath(new URL(`props/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
    name: asset, category: 'props', size, anchor, frames: Object.fromEntries(cells.map(([animation, list]) => [animation, list.map(cell => pixelGrid(cell, named))])),
    frameKinds: Object.fromEntries(cells.map(([animation, { length }]) => [animation, length > 1 ? 'animation' : 'state'])),
    ...(loop === undefined ? {} : { fps: 8, animationFps: { base: loop[1] } }), lintAllow: ['sparkle'], tags: ['furniture', 'old_house'],
    ...(glowing.length === 0 ? {} : { emissiveColors: glowing }), placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/old-house/${file}`,
  }, null, 2)}\n`);
  console.log(`${asset} ${size.join('x')} at ${anchor.join(',')}; ${cells.map(([animation, { length }]) => `${animation} ${length}`).join(', ')}; ${Object.keys(sourcePalette).length} colours`);
}
