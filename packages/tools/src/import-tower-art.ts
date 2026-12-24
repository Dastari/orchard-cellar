/**
 * Imports the things of the mage tower (wiki: Roadmap/Mage Tower) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-tower-art.ts /path/to/art/hd [name...]
 *
 * The drawings are functions there, so nothing has to be exported first. Every thing becomes `props/prop_tower_<name>.sprite.json`,
 * at half size in its own colours, with the drawing itself beside it as detail art. All of them are in the colours of the
 * wizards; `packages/engine/src/dressed-art.ts` turns them into the other styles. Things that nobody could make out on the
 * dark slots of the belt also have a slot picture of their own, `ui/icon_tower_<name>.sprite.json`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
type Draw = (options?: Readonly<Record<string, unknown>>) => Picture;
interface Thing {
  readonly draw: Draw;
  /** Pictures of one turn of the loop, and how many of them pass in a second. */
  readonly loop?: readonly [frames: number, fps: number];
  /** What stays of a light when it is put out: `clear` takes the flame away, `dark` leaves dark glass. */
  readonly off?: 'clear' | 'dark';
  /** Another picture for the night. */
  readonly night?: Draw;
  /** Where the thing is held, in native pixels from the left; the middle unless a wall piece hangs in a corner. */
  readonly hold?: number;
  /** Which row touches the ground, in native pixels from the top; the foot of the drawing unless a cloth lies over the edge of a table. */
  readonly rest?: number;
}

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-tower-art.ts <art/hd folder> [name...]');
const family = join(resolve(folder), 'families/magetower'), load = (file: string) => import(pathToFileURL(join(family, file)).href);
const { propImg } = await load('props.mjs') as { propImg: (name: string, options?: object) => Picture };
// What only the dark rooms have, and the empty tables; both add themselves to the props.
await load('pale-props.mjs');
await load('plain-tables.mjs');
const { ICONS, icon } = await load('slot-icons.mjs') as { ICONS: Readonly<Record<string, unknown>>; icon: (name: string, density?: 2 | 4) => Picture };
const wall = await load('decals.mjs') as Record<'window_' | 'chart' | 'portrait' | 'ivy' | 'tapestry' | 'bracketShelf', (...options: unknown[]) => Picture>;
const kit = await load('kit.mjs') as { GLOW: Record<string, string[]>; M: Record<string, unknown>; WAL: unknown; scene: (w: number, h: number, fill: null) => Picture;
  paintIn: (picture: Picture, x0: number, y0: number, x1: number, y1: number, paint: (x: number, y: number) => unknown) => void;
  books: (options: object) => (u: number, v: number) => unknown; caseTop: () => (u: number, d: number) => unknown; step: (ramp: unknown, tone: number) => string };
const { GLOW, M } = kit, GLOWING = new Set(Object.values(GLOW).flat().map(hex => Number.parseInt(hex.slice(1), 16)));

const prop = (name: string): Draw => options => propImg(name, options), still = (picture: () => Picture): Draw => picture;
/** A straight book case: its front, and the board on top. */
const bookcase = (width: number, options: object = {}): Draw => () => {
  const h = 38, picture = kit.scene(width, h + 8, null), front = kit.books({ h, row: 8.6, seed: 7, bay: (width - 2) / Math.round((width - 2) / 21), ...options }), top = kit.caseTop();
  kit.paintIn(picture, 0, 0, width, h + 8, (x, y) => {
    const v = h + 8 - y, side = Math.min(x, width - x);
    if (side < .5 || y < .5) return kit.step(kit.WAL, .08);
    return v < h ? front(x - width / 2, v) : top(x, y);
  });
  return picture;
};
const THINGS: Readonly<Record<string, Thing>> = {
  // The hall
  guild_desk: { draw: prop('guild_desk') }, notice_board: { draw: prop('notice_board') }, orrery: { draw: prop('orrery'), loop: [32, 4] }, armillary: { draw: prop('armillary') },
  star_clock: { draw: prop('star_clock'), loop: [24, 2] }, banner: { draw: prop('banner'), loop: [8, 5] }, sconce: { draw: prop('sconce'), off: 'dark' },
  rune_lamp: { draw: prop('rune_lamp'), loop: [8, 6], off: 'dark' }, desk_lamp: { draw: prop('lamp'), off: 'dark' }, candelabrum: { draw: prop('candelabrum'), loop: [4, 6], off: 'clear' }, potted_fern: { draw: prop('potted_fern') },
  // Library and scriptorium
  bookcase: { draw: bookcase(48) }, bookcase_narrow: { draw: bookcase(32, { seed: 12 }) }, bottle_case: { draw: bookcase(32, { seed: 4, bottles: 1 }) },
  ladder: { draw: prop('ladder') }, reading_table: { draw: prop('reading_table') }, chair_up: { draw: prop('chair_up') }, chair_down: { draw: prop('chair_down') },
  floating_books: { draw: prop('floating_books'), loop: [24, 6] }, lectern: { draw: prop('lectern') }, globe: { draw: prop('globe') }, scribe_desk: { draw: prop('scribe_desk') },
  scroll_rack: { draw: prop('scroll_rack') }, parchment_line: { draw: prop('parchment_line'), loop: [8, 5] },
  // Potions
  cauldron: { draw: prop('cauldron'), loop: [8, 6] }, still: { draw: prop('still') }, potion_table: { draw: prop('potion_table') }, herb_rack: { draw: prop('herb_rack') },
  planter_lavender: { draw: prop('planter_lavender') }, planter_white: { draw: prop('planter_white') }, planter_glow: { draw: prop('planter_glow') }, planter_red: { draw: prop('planter_red') },
  // Enchanting and the vault
  enchant_table: { draw: prop('enchant_table'), loop: [12, 6] }, crystal_stand: { draw: prop('crystal_stand'), loop: [8, 5] }, crystal_cluster: { draw: prop('crystal_cluster') },
  sealed_door: { draw: prop('sealed_door') }, chained_book: { draw: prop('chained_book'), loop: [12, 6] }, skull_candles: { draw: prop('skull_candles'), loop: [4, 6], off: 'clear' }, specimen_jars: { draw: prop('specimen_jars') },
  // The top
  telescope: { draw: prop('telescope') }, arch_desk: { draw: prop('arch_desk') }, throne: { draw: prop('throne') }, owl: { draw: prop('owl') },
  stair_up: { draw: prop('stair_up') }, stair_down_arch: { draw: prop('stair_down_arch') }, stair_down: { draw: prop('stair_down') },
  // The dark rooms
  bone_orrery: { draw: prop('bone_orrery'), loop: [32, 4] }, stopped_clock: { draw: prop('stopped_clock') }, grave_altar: { draw: prop('grave_altar'), loop: [4, 6] }, coffin_standing: { draw: prop('coffin_standing') },
  coffin_open: { draw: prop('coffin_open') }, shroud_statue: { draw: prop('shroud_statue'), loop: [4, 6] }, cage: { draw: prop('cage') }, reading_ribs: { draw: prop('reading_ribs') }, raven: { draw: prop('raven') },
  hourglass: { draw: prop('hourglass') }, soul_jar: { draw: prop('soul_jar'), loop: [12, 5] }, brazier: { draw: prop('brazier'), loop: [8, 6], off: 'dark' }, black_candles: { draw: prop('black_candles'), loop: [4, 6], off: 'clear' },
  bone_heap: { draw: prop('bone_heap') }, dead_plant: { draw: prop('dead_plant') }, torn_banner: { draw: prop('torn_banner'), loop: [8, 5] }, desk_cloth: { draw: prop('desk_cloth'), rest: 10 }, skull_niche: { draw: prop('skull_niche') },
  chains: { draw: prop('chains') }, wall_roots: { draw: prop('wall_roots') }, pale_portrait: { draw: prop('pale_portrait') }, rune_stone: { draw: prop('rune_stone') }, web_left: { draw: prop('web_left'), hold: 8 }, web_right: { draw: prop('web_right'), hold: 14 },
  // Empty tables, for small things of the player's own
  plain_long: { draw: prop('plain_long') }, plain_desk: { draw: prop('plain_desk') }, plain_side: { draw: prop('plain_side') },
  // On the walls
  window: { draw: still(() => wall.window_(16, 28, 'day')), night: still(() => wall.window_(16, 28, 'night')) }, window_small: { draw: still(() => wall.window_(14, 24, 'day')), night: still(() => wall.window_(14, 24, 'night')) },
  star_chart: { draw: still(() => wall.chart(26, 20, 4)) }, star_chart_small: { draw: still(() => wall.chart(20, 16, 3)) },
  portrait_red: { draw: still(() => wall.portrait(M['crimson'], M['wool'])) }, portrait_blue: { draw: still(() => wall.portrait(M['blue'], M['straw'])) },
  tapestry: { draw: still(() => wall.tapestry()) }, flask_shelf: { draw: still(() => wall.bracketShelf(3)) }, ivy: { draw: still(() => wall.ivy(26, 34, 2)) }, ivy_small: { draw: still(() => wall.ivy(22, 30, 5)) },
};

const characters = Object.keys((await loadPalette()).colors), detail = fileURLToPath(new URL('detail/tower/', assetsRoot));
await mkdir(detail, { recursive: true });
const rgb = (data: Uint8ClampedArray, at: number): number => data[at]! << 16 | data[at + 1]! << 8 | data[at + 2]!;
/** One empty native row below the foot: the anchor of a picture has to lie inside it. */
const footed = ({ width, height, data }: Picture): Picture => {
  const more = new Uint8ClampedArray(width * (height + 2) * 4);
  more.set(data);
  return { width, height: height + 2, data: more };
};
/** The drawing without its flame. Glass that held one gets the darkest colour beside it. */
function putOut({ width, height, data: from }: Picture, how: 'clear' | 'dark'): Picture {
  const data = from.slice();
  for (let at = 0; at < data.length; at += 4) if (data[at + 3] === 255 && GLOWING.has(rgb(data, at))) data.set(how === 'clear' ? [0, 0, 0, 0] : [0x3a, 0x2a, 0x30, 255], at);
  return { width, height, data };
}
const cellOf = ({ width, height, data }: Picture): Cell => {
  const rgba = new Uint32Array(data.slice().buffer);
  // Translucent pixels are the shadow on the floor, which only the detail art has.
  return reduceCell({ width, height, rgba: rgba.map(colour => colour >>> 24 === 255 ? colour : 0) });
};
for (const name of only.length > 0 ? only.filter(name => !name.startsWith('icon_')) : Object.keys(THINGS)) {
  const thing = THINGS[name];
  if (thing === undefined) throw new Error(`nothing called ${name}`);
  const [count, fps] = thing.loop ?? [1, 0], frames: Record<string, Picture[]> = { base: Array.from({ length: count }, (_, index) => thing.draw(count > 1 ? { a: index / count } : {})) };
  if (thing.off !== undefined) frames['off'] = [putOut(frames['base']![0]!, thing.off)];
  if (thing.night !== undefined) frames['night'] = [thing.night()];
  for (const list of Object.values(frames)) list.forEach((picture, index) => { list[index] = footed(picture); });
  const all = Object.values(frames).flat(), { width, height } = all[0]!, size = [width / 2, height / 2] as const;
  const cells = Object.fromEntries(Object.entries(frames).map(([animation, list]) => [animation, list.map(cellOf)])), { named, sourcePalette } = namedColours(Object.values(cells).flat(), characters);
  const strip = new Uint8Array(width * all.length * height * 4);
  all.forEach(({ data }, index) => { for (let y = 0; y < height; y += 1) strip.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * all.length + index * width) * 4); });
  const asset = `prop_tower_${name}`, file = `${asset}.hd2.png`, glowing = Object.values(sourcePalette).filter(colour => GLOWING.has(Number.parseInt(colour.slice(1), 16)));
  await writeFile(join(detail, file), encodePng(width * all.length, height, strip));
  await writeFile(fileURLToPath(new URL(`props/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
    name: asset, category: 'props', size, anchor: [thing.hold ?? size[0] / 2, thing.rest ?? size[1] - 1],
    frames: Object.fromEntries(Object.entries(cells).map(([animation, list]) => [animation, list.map(cell => pixelGrid(cell, named))])),
    frameKinds: Object.fromEntries(Object.entries(cells).map(([animation, { length }]) => [animation, length > 1 ? 'animation' : 'state'])),
    ...(count > 1 ? { fps: 8, animationFps: { base: fps } } : {}), lintAllow: ['sparkle'], tags: ['furniture', 'tower'],
    ...(glowing.length === 0 ? {} : { emissiveColors: glowing }), placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/tower/${file}`,
  }, null, 2)}\n`);
  // How wide the thing is where it touches the floor, for its collision box.
  const last = all[0]!, rows = Array.from({ length: 12 }, (_, row) => height - 3 - row);
  let left = width, right = 0;
  for (const y of rows) for (let x = 0; x < width; x += 1) if (last.data[(y * width + x) * 4 + 3] === 255) { left = Math.min(left, x); right = Math.max(right, x + 1); }
  console.log(`${asset} ${size.join('x')} foot ${left / 2 - size[0] / 2}..${right / 2 - size[0] / 2}; ${Object.entries(frames).map(([animation, { length }]) => `${animation} ${length}`).join(', ')}; ${Object.keys(sourcePalette).length} colours`);
}
for (const name of Object.keys(ICONS)) {
  if (only.length > 0 && !only.includes(`icon_${name}`)) continue;
  const { width, height, data } = icon(name), asset = `icon_tower_${name}`, file = `${asset}.hd2.png`, cell = cellOf({ width, height, data }), { named, sourcePalette } = namedColours([cell], characters);
  await writeFile(fileURLToPath(new URL(`detail/icons/${file}`, assetsRoot)), encodePng(width, height, new Uint8Array(data)));
  const fine = icon(name, 4);
  await writeFile(fileURLToPath(new URL(`detail/icons/${asset}.hd4.png`, assetsRoot)), encodePng(fine.width, fine.height, new Uint8Array(fine.data)));
  await writeFile(fileURLToPath(new URL(`ui/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
    name: asset, category: 'ui', size: [width / 2, height / 2], anchor: [8, 15], frames: { base: [pixelGrid(cell, named)] }, frameKinds: { base: 'state' },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/icons/${file}`,
    tags: ['ui.icon', 'item.furniture', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
  console.log(`${asset}: ${Object.keys(sourcePalette).length} colours`);
}
