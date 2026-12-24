/**
 * Imports the outside pieces of the Farmers' Union (wiki: Roadmap/Guilds/Farmers' Union) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-farmers-union-art.ts /path/to/art/hd [name...]
 *
 * The pieces are cut directly by the approved functions in `families/guilds/growers.mjs` (and `families/bible/camp.mjs`
 * for the wooden barrel). The hall becomes `buildings/building_farmers_union_hall.sprite.json`, everything else
 * `props/prop_farmers_union_<name>.sprite.json`, at half size in its own colours, with the 2x drawing beside it under
 * `packages/assets/detail/farmers-union/`. Pieces lit at night have a second drawing, `on`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
interface Piece {
  readonly im: Picture;
  readonly over?: Picture | null;
  readonly shadow?: Uint8Array | null;
  readonly cx: number;
  readonly foot: number;
  readonly feet?: readonly (readonly [number, number, number, number])[];
  readonly height?: number;
  readonly flat?: boolean;
}
interface PieceSpec {
  readonly category: 'buildings' | 'props';
  readonly flat?: boolean;
  readonly lit?: boolean;
  readonly draw: (lit: number) => Piece;
}

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-farmers-union-art.ts <art/hd folder> [name...]');
const artRoot = resolve(folder);
const load = (rel: string) => import(pathToFileURL(join(artRoot, rel)).href);
const G = await load('families/guilds/growers.mjs') as {
  hall: (lit?: number) => Piece;
  bridge: (lit?: number) => Piece;
  steelyard: (lit?: number) => Piece;
  sacks: (n?: number) => Piece;
  bales: (n?: number) => Piece;
  longTable: (n?: number) => Piece;
  benchLong: (n?: number) => Piece;
  bed: (k?: number, w?: number) => Piece;
};
const C = await load('families/bible/camp.mjs') as { barrel: () => Picture };

const SHADOW = 0x64;
const GLOW = new Set(['#ed7614', '#ffa214', '#ffc825', '#fff1a0', '#ffd27a', '#d89a3c', '#c98a3c', '#a8692c']);

/** Wrap a plain `paintModel` Picture (like `camp.mjs` barrel) into the same Piece shape with an oval shadow. */
function wrapPicture(im: Picture, cx: number, foot: number, feet: readonly (readonly [number, number, number, number])[], rx: number, ry: number): Piece {
  const shadow = new Uint8Array(im.width * im.height);
  const fx = -cx * 2, fy = foot * 2;
  for (let y = 0; y < im.height; y += 1) {
    for (let x = 0; x < im.width; x += 1) {
      if (((x - fx) / rx) ** 2 + ((y - fy) / ry) ** 2 <= 1) shadow[y * im.width + x] = 1;
    }
  }
  return { im, shadow, cx, foot, feet, height: 13 };
}

const PIECES: Readonly<Record<string, PieceSpec>> = {
  building_farmers_union_hall: { category: 'buildings', lit: true, draw: lit => G.hall(lit) },
  prop_farmers_union_weighbridge: { category: 'props', flat: true, draw: () => G.bridge(0) },
  prop_farmers_union_steelyard: { category: 'props', lit: true, draw: lit => G.steelyard(lit) },
  prop_farmers_union_sacks_5: { category: 'props', draw: () => G.sacks(5) },
  prop_farmers_union_sacks_3: { category: 'props', draw: () => G.sacks(3) },
  prop_farmers_union_bales_3: { category: 'props', draw: () => G.bales(3) },
  prop_farmers_union_bales_1: { category: 'props', draw: () => G.bales(1) },
  prop_farmers_union_long_table: { category: 'props', draw: () => G.longTable(72) },
  prop_farmers_union_bench: { category: 'props', draw: () => G.benchLong(60) },
  prop_farmers_union_bed_wheat: { category: 'props', draw: () => G.bed(0) },
  prop_farmers_union_bed_cabbage: { category: 'props', draw: () => G.bed(1) },
  prop_farmers_union_bed_vine: { category: 'props', draw: () => G.bed(2) },
  prop_farmers_union_bed_grey: { category: 'props', draw: () => G.bed(3) },
  prop_farmers_union_barrel: { category: 'props', draw: () => wrapPicture(C.barrel(), -9, 17, [[-6, -10, 6, 0]], 14, 6) },
};

/** Composite opaque body, optional overhanging layer, and flat 0x64 ground shadow into one crisp 2x picture. */
function whole({ im, over, shadow }: Piece): Picture {
  const data = new Uint8ClampedArray(im.width * im.height * 4);
  for (let at = 0; at < data.length; at += 4) {
    const top = over !== undefined && over !== null && over.data[at + 3]! > 0 ? over.data : im.data;
    if (top[at + 3]! > 0) data.set([top[at]!, top[at + 1]!, top[at + 2]!, 255], at);
    else if (shadow?.[at / 4] === 1) data[at + 3] = SHADOW;
  }
  return { width: im.width, height: im.height, data };
}

const cellOf = ({ width, height, data }: Picture): Cell =>
  reduceCell({ width, height, rgba: new Uint32Array(data.slice().buffer).map(colour => (colour >>> 24 === 255 ? colour : 0)) });

const characters = Object.keys((await loadPalette()).colors);
const detail = fileURLToPath(new URL('detail/farmers-union/', assetsRoot));
await mkdir(detail, { recursive: true });

for (const asset of only.length > 0 ? only : Object.keys(PIECES)) {
  const spec = PIECES[asset];
  if (spec === undefined) throw new Error(`unknown piece: ${asset}`);
  const basePiece = spec.draw(0);
  const states: readonly (readonly [string, Piece])[] = spec.lit === true
    ? [['base', basePiece], ['on', spec.draw(1)]]
    : [['base', basePiece]];
  const pictures = states.map(([name, piece]) => [name, whole(piece)] as const);
  const all = pictures.map(([, pic]) => pic);
  const { width: W } = all[0]!;
  let left = W, right = 0, top = Infinity, bottom = 0;
  for (const { width, height, data } of all) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3]! > 0) {
          left = Math.min(left, x);
          right = Math.max(right, x + 1);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y + 1);
        }
      }
    }
  }
  const l = left >> 1, t = top >> 1;
  const foot = Math.round(basePiece.foot);
  const size = [Math.ceil(right / 2) - l, Math.max(Math.ceil(bottom / 2), foot + 1) - t] as const;
  const anchor = [Math.round(-basePiece.cx) - l, foot - t] as const;
  const cut = ({ width, height, data }: Picture): Picture => {
    const out = new Uint8ClampedArray(size[0] * size[1] * 16);
    for (let y = 0; y < size[1] * 2 && y + t * 2 < height; y += 1) {
      out.set(data.subarray(((y + t * 2) * width + l * 2) * 4, ((y + t * 2) * width + Math.min(width, (l + size[0]) * 2)) * 4), y * size[0] * 8);
    }
    return { width: size[0] * 2, height: size[1] * 2, data: out };
  };
  const frames = pictures.map(([name, pic]) => [name, cut(pic)] as const);
  const row = frames.map(([, pic]) => pic);
  const cells = frames.map(([name, pic]) => [name, cellOf(pic)] as const);
  const { named, sourcePalette } = namedColours(cells.map(([, cell]) => cell), characters);
  const strip = new Uint8Array(row.length * size[0] * size[1] * 16);
  row.forEach(({ width, height, data }, index) => {
    for (let y = 0; y < height; y += 1) strip.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * row.length + index * width) * 4);
  });
  const hexOf = (pic: Picture): ReadonlySet<string> => {
    const out = new Set<string>();
    for (let at = 0; at < pic.data.length; at += 4) {
      if (pic.data[at + 3] === 255) {
        out.add(`#${[pic.data[at]!, pic.data[at + 1]!, pic.data[at + 2]!].map(c => c.toString(16).padStart(2, '0')).join('')}`);
      }
    }
    return out;
  };
  const baseHex = hexOf(row[0]!);
  const shining = spec.lit === true && row[1] !== undefined
    ? [...hexOf(row[1])].filter(colour => GLOW.has(colour) && !baseHex.has(colour))
    : [];
  const file = `${asset}.hd2.png`;
  const flat = spec.flat === true;
  await writeFile(join(detail, file), encodePng(size[0] * 2 * row.length, size[1] * 2, strip));
  await writeFile(fileURLToPath(new URL(`${spec.category}/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
    name: asset,
    category: spec.category,
    size,
    anchor,
    frameKinds: Object.fromEntries(cells.map(([name]) => [name, 'state'])),
    ...(shining.length === 0 ? {} : { emissiveColors: shining }),
    approved: true,
    lintAllow: ['sparkle'],
    tags: ['farmers_union', 'review.approved'],
    placement: { layer: flat ? 'ground' : 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    importedFrom: file,
    sourcePath: `packages/assets/detail/farmers-union/${file}`,
    sourcePaletteMode: 'exact',
    sourcePalette,
    frames: Object.fromEntries(cells.map(([name, cell]) => [name, [pixelGrid(cell, named)]])),
  })}\n`);
  console.log(JSON.stringify({ asset, size, anchor, states: cells.map(([n]) => n), colours: Object.keys(sourcePalette).length, shining, feet: basePiece.feet ?? [], height: basePiece.height ?? 0 }));
}
