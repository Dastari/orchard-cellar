/**
 * Imports the outside and interior pieces of the Farmers' Union (wiki: Roadmap/Guilds/Farmers' Union) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-farmers-union-art.ts /path/to/art/hd [name...]
 *
 * Outside pieces come from `families/guilds/growers.mjs` (and `families/bible/camp.mjs` for the barrel).
 * Interior pieces come directly from the approved functions in `families/guilds/unioninside.mjs` (loaded read-only
 * via a temporary ESM shim so the art workshop directory is never modified).
 *
 * The hall becomes `buildings/building_farmers_union_hall.sprite.json`, everything else
 * `props/prop_farmers_union_<name>.sprite.json`, at half size in its own colours, with the 2x drawing beside it under
 * `packages/assets/detail/farmers-union/`.
 */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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
  /** Outdoor clock-lit piece: produces `base` (day) and `on` (night). */
  readonly lit?: boolean;
  /** Indoor lamp piece: produces `base` (day, lit) and `night` (unlit at night). */
  readonly nightOff?: boolean;
  /** Always-lit indoor piece (hearth, desk lamp): keeps flame colours emissive in `base`. */
  readonly alwaysLit?: boolean;
  /** Wall-mounted piece whose anchor sits on its bottom edge (placed with `up` in roomPlan). */
  readonly hangs?: boolean;
  readonly draw: (lit: number) => Piece;
}

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-farmers-union-art.ts <art/hd folder> [name...]');
const artRoot = resolve(folder);
const guildsDir = join(artRoot, 'families/guilds');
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

/** Load `unioninside.mjs` read-only with its local furniture helpers exported for piece cutting. */
const shimDir = await mkdtemp(join(tmpdir(), 'orchard-union-inside-'));
const insideSource = (await readFile(join(guildsDir, 'unioninside.mjs'), 'utf8'))
  .replace(/from\s+['"](\.[^'"]+)['"]/gu, (_, rel: string) => `from '${pathToFileURL(resolve(guildsDir, rel)).href}'`)
  .replace(/import\s+['"](\.[^'"]+)['"]/gu, (_, rel: string) => `import '${pathToFileURL(resolve(guildsDir, rel)).href}'`)
  .replace(/if\s*\(import\.meta\.main\)[\s\S]*$/u, '');
const shimFile = join(shimDir, 'unioninside-export.mjs');
await writeFile(shimFile, `${insideSource}\nexport const _INTERIOR = { scale, prices, contracts, drawers, shelfBooks, table, lampOil, book, chair, stool, caseBook, strong, pantry, hearth, sack, sacks, longTable, benchLong, bed, P0, block, post, form, rod, board, M, mod, HONEYSTONE, TIMBER, OLDWOOD, CANVAS, IRON, OXBLOOD, HEDGE, GOLDLEAF, SLATE, WHEAT, FIRE };\n`);

interface UnionInteriorModule {
  readonly _INTERIOR: {
    scale: () => Piece;
    prices: () => Piece;
    contracts: () => Piece;
    drawers: () => Piece;
    shelfBooks: (seed?: number) => Piece;
    table: (w: number, d: number, h: number, on: unknown[]) => Piece;
    lampOil: (x: number, h: number, z: number, lit: number) => unknown;
    book: (x: number, h: number, z: number, c?: unknown) => unknown;
    chair: (c?: unknown) => Piece;
    stool: () => Piece;
    caseBook: () => Piece;
    strong: () => Piece;
    pantry: (seed?: number) => Piece;
    hearth: (lit: number) => Piece;
    sack: (x: number, h: number, z: number, s?: number, k?: number) => unknown;
    sacks: (n?: number) => Piece;
    longTable: (n?: number) => Piece;
    benchLong: (n?: number) => Piece;
    bed: (k?: number, w?: number) => Piece;
    P0: (parts: unknown[], w: number, h: number, o?: object) => Piece;
    block: (...args: unknown[]) => unknown;
    post: (...args: unknown[]) => unknown;
    form: (...args: unknown[]) => unknown;
    rod: (...args: unknown[]) => unknown;
    board: (n?: number, base?: number, seed?: number) => unknown;
    mod: (a: number, b: number) => number;
    M: Record<string, unknown>;
    OLDWOOD: unknown;
    CANVAS: unknown;
    OXBLOOD: unknown;
    HEDGE: unknown;
    GOLDLEAF: unknown;
    SLATE: unknown;
  };
}

let U!: UnionInteriorModule['_INTERIOR'];
try {
  ({ _INTERIOR: U } = await import(pathToFileURL(shimFile).href) as UnionInteriorModule);
} finally {
  await rm(shimDir, { recursive: true, force: true });
}

const SHADOW = 0x64;
const GLOW = new Set(['#ed7614', '#ffa214', '#ffc825', '#fff1a0', '#ffd27a', '#d89a3c', '#c98a3c', '#a8692c']);
const FIRE_ONLY = new Set(['#ed7614', '#ffa214', '#ffc825', '#fff1a0']);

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
  // Outside pieces (growers.mjs & camp.mjs)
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

  // Interior pieces (unioninside.mjs)
  prop_farmers_union_prices: { category: 'props', hangs: true, draw: () => U.prices() },
  prop_farmers_union_contracts: { category: 'props', hangs: true, draw: () => U.contracts() },
  prop_farmers_union_scale: { category: 'props', draw: () => U.scale() },
  prop_farmers_union_weigh_step: {
    category: 'props',
    draw: () => U.P0([U.block(-9, 9, 0, 3, 0, 9, U.OLDWOOD, { top: U.board(4.5, 0.64), front: 0.5, all: 0.4 }), U.sack(0, 3, 4, 1, 1)], 28, 34),
  },
  prop_farmers_union_pay_table: {
    category: 'props',
    nightOff: true,
    draw: lit => U.table(34, 13, 12, [
      U.book(-7, 14.4, 6),
      U.post(9, 6, 2, 14.4, 18.6, U.M['gold'], { side: (p: { v: number }) => (U.mod(p.v, 1.2) < 0.4 ? 0.4 : 0.7), top: 0.9 }),
      U.post(4, 9, 2, 14.4, 16.6, U.M['silver'] ?? U.CANVAS, 0.7),
      U.lampOil(14, 14.4, 9, lit),
    ]),
  },
  prop_farmers_union_stool: { category: 'props', draw: () => U.stool() },
  prop_farmers_union_hearth: { category: 'props', alwaysLit: true, draw: () => U.hearth(1) },
  prop_farmers_union_hall_table: { category: 'props', draw: () => U.longTable(104) },
  prop_farmers_union_hall_bench: { category: 'props', draw: () => U.benchLong(92) },
  prop_farmers_union_pantry: { category: 'props', draw: () => U.pantry(2) },
  prop_farmers_union_pantry_seed: { category: 'props', draw: () => U.pantry(4) },
  prop_farmers_union_apple_crate: {
    category: 'props',
    draw: () => U.P0([
      U.block(-12, 12, 0, 9, 0, 10, U.OLDWOOD, { front: (p: { u: number; v: number }) => (U.mod(p.v, 3) < 0.6 || p.u < 1 || p.u > 23 ? 0.3 : 0.6), all: 0.4 }),
      Array.from({ length: 9 }, (_, i) => U.form(
        (x: number, h: number, z: number) => Math.hypot(x + 9 - (i % 5) * 4.4, h - 10, z - 3 - Math.floor(i / 5) * 4.4) - 2.5,
        [-12, 12, 7, 13, 0, 11],
        i % 3 ? U.M['red'] : U.GOLDLEAF,
        (p: { h: number }) => (p.h > 11 ? 0.8 : 0.56),
      )),
    ], 32, 32),
  },
  prop_farmers_union_bookshelf_1: { category: 'props', draw: () => U.shelfBooks(1) },
  prop_farmers_union_bookshelf_2: { category: 'props', draw: () => U.shelfBooks(5) },
  prop_farmers_union_member_case: { category: 'props', draw: () => U.caseBook() },
  prop_farmers_union_desk: {
    category: 'props',
    alwaysLit: true,
    draw: () => U.table(30, 14, 12, [
      U.book(0, 14.4, 7),
      U.post(-10, 8, 1.4, 14.4, 17, U.SLATE, 0.4),
      U.rod([-10, 17, 8], [-7, 22, 8], 0.4, U.CANVAS, 0.9),
      U.lampOil(11, 14.4, 9, 1),
    ]),
  },
  prop_farmers_union_chair_red: { category: 'props', draw: () => U.chair(U.OXBLOOD) },
  prop_farmers_union_chair_green: { category: 'props', draw: () => U.chair(U.HEDGE) },
  prop_farmers_union_strongbox: { category: 'props', draw: () => U.strong() },
  prop_farmers_union_sacks_2: { category: 'props', draw: () => U.sacks(2) },
  prop_farmers_union_drawers: { category: 'props', draw: () => U.drawers() },
  prop_farmers_union_seedling_table: {
    category: 'props',
    nightOff: true,
    draw: lit => U.table(40, 14, 12, [
      [[-14, 0], [-7, 1], [0, 0], [7, 1], [14, 2]].map(([x, k]) => [
        U.post(x, 6, 2.8, 14.4, 18.6, U.OXBLOOD, { side: 0.54, top: { m: U.OLDWOOD, t: 0.3 } }),
        U.rod([x, 18, 6], [x, 23, 6], 0.5, U.HEDGE, 0.6),
        (k ?? 0) < 2 && [-1, 1].map(q => U.form(
          (X2: number, h: number, Z: number) => Math.hypot((X2 - (x ?? 0) - q * 2) / 2.2, (h - 22 - (k ?? 0)) / 1.4, Z - 6) - 1,
          [(x ?? 0) - 5, (x ?? 0) + 5, 20, 26, 4.6, 7.4],
          U.HEDGE,
          0.66,
        )),
      ]),
      U.lampOil(18, 14.4, 11, lit),
    ]),
  },
  prop_farmers_union_seedling_bed: { category: 'props', draw: () => U.bed(2, 26) },
};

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
  const states: readonly (readonly [string, Piece])[] = spec.lit === true
    ? [['base', spec.draw(0)], ['on', spec.draw(1)]]
    : spec.nightOff === true
      ? [['base', spec.draw(1)], ['night', spec.draw(0)]]
      : [['base', spec.draw(1)]];
  const basePiece = states[0]![1];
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
  const foot = spec.hangs === true ? Math.ceil(bottom / 2) - 1 : Math.round(basePiece.foot);
  const rawW = Math.ceil(right / 2) - l;
  const rawH = Math.max(Math.ceil(bottom / 2), foot + 1) - t;
  // Asset validation requires building sprites to use 16px multiples; pad transparently while preserving anchor alignment.
  const size = spec.category === 'buildings'
    ? [Math.ceil(rawW / 16) * 16, Math.ceil(rawH / 16) * 16] as const
    : [rawW, rawH] as const;
  const padX = Math.floor((size[0] - rawW) / 2);
  const padY = size[1] - rawH;
  const anchor = [Math.round(-basePiece.cx) - l + padX, foot - t + padY] as const;
  const upPx = spec.hangs === true ? Math.round(basePiece.foot) - foot : 0;
  const cut = ({ width, height, data }: Picture): Picture => {
    const out = new Uint8ClampedArray(size[0] * size[1] * 16);
    for (let y = 0; y < rawH * 2 && y + t * 2 < height; y += 1) {
      const dstY = y + padY * 2;
      const srcStart = ((y + t * 2) * width + l * 2) * 4;
      const srcEnd = ((y + t * 2) * width + Math.min(width, (l + rawW) * 2)) * 4;
      out.set(data.subarray(srcStart, srcEnd), (dstY * size[0] * 2 + padX * 2) * 4);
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
  const shining = spec.lit === true && row[1] !== undefined
    ? [...hexOf(row[1])].filter(colour => GLOW.has(colour) && !hexOf(row[0]!).has(colour))
    : spec.nightOff === true && row[1] !== undefined
      ? [...hexOf(row[0]!)].filter(colour => FIRE_ONLY.has(colour) && !hexOf(row[1]!).has(colour))
      : spec.alwaysLit === true
        ? [...hexOf(row[0]!)].filter(colour => FIRE_ONLY.has(colour))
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
  console.log(JSON.stringify({ asset, size, anchor, upPx, states: cells.map(([n]) => n), colours: Object.keys(sourcePalette).length, shining, feet: basePiece.feet ?? [], height: basePiece.height ?? 0 }));
}
