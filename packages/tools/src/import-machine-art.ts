/**
 * Imports the machines of the supply chain (wiki: Roadmap/Supply Chain) from the art folder of ART-D1:
 *
 *   npm run import:machines -w @orchard/tools -- /path/to/art/hd sawmill crusher hopper beam cut_stone
 *
 * For every name with a machine drawing it writes `props/automation_<name>.sprite.json`, and for every name with an
 * icon `props/item_<name>.sprite.json`: the drawing at half size in its own colours, for screens that show the native
 * art. The drawing itself goes beside it as detail art. A `machine` row names both in its `look`.
 * `rope_drive` and `shaft_trestle` stand in two places. The trestle has two more drawings, for one tile of water and for its posts.
 * `chute` and `bucket_lift` go over a cliff. The first drawing is that of the first foot: the head of the chute, the foot of the lift.
 * What lies in `out/machines-lane` says beside its drawing how the game keeps it (`game`: folder of the detail art, tags, placement).
 * `storm_jar` comes from the spellbook's folder with a small icon of its own. `lodestone`, `lodestone_sand` and so on come from the spellbook's folder and become `props/prop_<name>`.
 */
import { existsSync } from 'node:fs';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng } from './assets/png.js';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Drawing {
  readonly size: readonly [number, number];
  readonly anchor: readonly [number, number];
  readonly footprint?: readonly [number, number];
  readonly frames?: Readonly<Record<string, number>>;
  /** The older name for `frames`. */
  readonly groups?: Readonly<Record<string, number>>;
  readonly fps?: number | Readonly<Record<string, number>>;
  readonly game?: { readonly detail: string } & Readonly<Record<string, unknown>>;
}

const ICON: Drawing = { size: [16, 16], anchor: [8, 14], frames: { base: 1 } };
const [folder, ...names] = process.argv.slice(2);
if (folder === undefined || names.length === 0) throw new Error('Usage: import:machines -- <art/hd folder> <name>...');
const art = resolve(folder), characters = Object.keys((await loadPalette()).colors);

/** Every frame at half size. Translucent pixels are the ground shadow, which only the detail art has. */
async function frames(file: string, { size: [width, height], frames: counts, groups }: Drawing): Promise<Record<string, Cell[]>> {
  const png = decodePng(await readFile(file)), pixels = new Uint32Array(png.rgba.slice().buffer), wide = width * 2, high = height * 2;
  const total = Object.values(counts ?? groups ?? {}).reduce((sum, count) => sum + count, 0);
  if (png.width !== total * wide || png.height !== high) throw new Error(`${file} is ${png.width}x${png.height}; ${total} frames need ${total * wide}x${high}`);
  let index = 0;
  return Object.fromEntries(Object.entries(counts ?? groups ?? {}).map(([animation, count]) => [animation, Array.from({ length: count }, () => {
    const cell: Cell = { width: wide, height: high, rgba: new Uint32Array(wide * high) }, left = index++ * wide;
    for (let y = 0; y < high; y += 1) for (let x = 0; x < wide; x += 1) {
      const colour = pixels[y * png.width + left + x]!;
      if (colour >>> 24 === 255) cell.rgba[y * wide + x] = colour;
    }
    return reduceCell(cell);
  })]));
}

/** The spellbook's drawings are measured in their own pixels, and their pace in milliseconds. */
interface SpellbookDrawing { readonly width: number; readonly height: number; readonly anchor: readonly [number, number]; readonly frames: Readonly<Record<string, number>>; readonly ms: Readonly<Record<string, number>> }
const half = (read: SpellbookDrawing): Drawing => ({ size: [read.width / 2, read.height / 2], anchor: [read.anchor[0] / 2, read.anchor[1] / 2], frames: read.frames,
  fps: Object.fromEntries(Object.entries(read.ms).map(([animation, ms]) => [animation, Math.round(1000 / ms)])) });

async function add(asset: string, source: string, detail: string, settings: (drawing: Drawing) => Record<string, unknown>, folder = 'props'): Promise<void> {
  // An icon of the trades has no notes beside it: all icons have one size.
  const read = existsSync(`${source}.json`) ? JSON.parse(await readFile(`${source}.json`, 'utf8')) as Drawing | SpellbookDrawing : ICON, drawing = 'size' in read ? read : half(read);
  const cells = await frames(`${source}.hd2.png`, drawing), { named, sourcePalette } = namedColours(Object.values(cells).flat(), characters);
  const grid = (cell: Cell) => pixelGrid(cell, named);
  // Two blinking frames at the pace of moving parts would flicker.
  const pace = (animation: string) => (typeof drawing.fps === 'object' ? drawing.fps[animation] : undefined) ?? (animation.startsWith('blocked') ? 2 : 8);
  const slow = Object.fromEntries(Object.entries(cells).filter(([animation, { length }]) => length > 1 && pace(animation) !== 8).map(([animation]) => [animation, pace(animation)]));
  const file = `${asset}.hd2.png`;
  const sprite = {
    name: asset, category: 'props', size: drawing.size, anchor: drawing.anchor,
    frames: Object.fromEntries(Object.entries(cells).map(([animation, list]) => [animation, list.map(grid)])),
    frameKinds: Object.fromEntries(Object.entries(cells).map(([animation, { length }]) => [animation, length > 1 ? 'animation' : 'state'])),
    ...(Object.keys(cells).length > 1 ? { fps: 8 } : {}), ...(Object.keys(slow).length > 0 ? { animationFps: slow } : {}),
    lintAllow: ['sparkle'], tags: ['automation'], ...settings(drawing),
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/${detail}/${file}`,
  };
  await writeFile(fileURLToPath(new URL(`${folder}/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify(sprite, null, 2)}\n`);
  for (const density of [2, 4]) if (existsSync(`${source}.hd${density}.png`)) {
    await copyFile(`${source}.hd${density}.png`, fileURLToPath(new URL(`detail/${detail}/${asset}.hd${density}.png`, assetsRoot)));
  }
  console.log(`Wrote ${asset}: ${Object.keys(cells).join(', ')}; ${Object.keys(sourcePalette).length} colours`);
}

/** What stands in two places: by the end of the asset's name, the drawing in the folder of these machines. */
const SPANS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  rope_drive: { '': 'rope_wheel', _icon: 'new/automation_rope_drive_icon' },
  shaft_trestle: { '': 'trestle_end', _span: 'trestle_span', _pile: 'trestle_pile', _icon: 'new/automation_shaft_trestle_icon' },
  chute: { '': 'chute_head', _head_side: 'chute_head_side', _run: 'chute_run', _foot: 'chute_foot', _icon: 'new/automation_chute_icon' },
  bucket_lift: { '': 'lift_foot', _head: 'lift_head', _head_side: 'lift_head_side', _run: 'lift_run', _bucket: 'lift_bucket', _icon: 'new/automation_bucket_lift_icon' },
};
const placement = { layer: 'object', builderAvailable: false };
for (const name of names) {
  // The four stages of a herb, one drawing each like every other crop.
  if (name.startsWith('crop_')) {
    const herb = name.slice('crop_'.length);
    await add(`crop_cf_${herb}`, join(art, 'out/supply/new', name), 'nature', () => ({
      category: 'crops', frameKinds: { base: 'variant' }, fps: undefined, tags: ['crop.growing', `crop.${herb}`, 'growth.four_stage'], placement: { ...placement, blocksMovement: false },
    }), 'crops');
    continue;
  }
  const lane = join(art, 'out/machines-lane', name);
  if (existsSync(`${lane}.json`)) {
    const { game: { detail, ...settings } = { detail: 'machines' } } = JSON.parse(await readFile(`${lane}.json`, 'utf8')) as Drawing;
    await add(name, lane, detail, () => ({ placement, ...settings }));
    continue;
  }
  if (name.startsWith('lodestone')) {
    await add(`prop_${name}`, join(art, 'out/spellbook', name), 'structures', () => ({ tags: ['magic'], placement: { ...placement, footprint: [3, 1], blocksMovement: true } }));
    continue;
  }
  const spans = SPANS[name];
  if (spans !== undefined) {
    for (const [part, drawing] of Object.entries(spans)) await add(`automation_${name}${part}`, join(art, 'out/powerland', drawing), 'machines', () => ({
      placement: { ...placement, footprint: [1, 1], blocksMovement: ['', '_head', '_head_side', '_foot'].includes(part) },
    }));
    continue;
  }
  if (name === 'storm_jar') {
    for (const part of ['automation_storm_jar', 'automation_storm_jar_icon']) await add(part, join(art, 'out/spellbook/new', part), 'machines', () => ({
      placement: { ...placement, footprint: [1, 1], blocksMovement: !part.endsWith('_icon') },
    }));
    continue;
  }
  // The stations of the five trades lie in a folder of their own.
  const first = (...paths: string[]) => paths.find((path) => existsSync(`${path}.hd2.png`)) ?? paths[0]!;
  const machine = first(join(art, 'out/tradework', name), join(art, 'out/supply/new', name), join(art, 'out/trades', name));
  const icon = first(join(art, 'out/icons/new', `item_${name}`), join(art, 'out/tradework', `icon_${name}`), join(art, 'out/trades', `icon_${name}`), join(art, 'out/machines-lane', `icon_${name}`));
  const found = [machine, icon].map((path) => existsSync(`${path}.hd2.png`));
  if (!found.includes(true)) throw new Error(`Nothing drawn for ${name}`);
  // A station worked by hand is placed by its left tile, a machine of a workshop by the middle of its ground.
  const placed = /\/trade(s|work)\//u.test(machine) || ['sawbench', 'cauldron', 'ore_mortar', 'bookbinders_bench', 'tanning_vat', 'spinning_wheel', 'hand_loom', 'sieve', 'jewellers_bench', 'treadle_lathe'].includes(name);
  if (found[0]) await add(`automation_${name}`, machine, 'machines', ({ footprint: drawn, anchor: [x, y] }) => {
    // The mortar and its post stand on one tile and a half.
    const footprint: typeof drawn = name === 'ore_mortar' ? [2, 1] : drawn;
    return {
      ...(placed ? { anchor: [x - ((footprint?.[0] ?? 1) - 1) * 8, y] } : {}),
      // One steps over a belt bridge as over any belt.
      placement: { ...placement, footprint, blocksMovement: name !== 'belt_bridge' },
    };
  });
  if (found[1]) await add(`item_${name}`, icon, 'icons', () => ({
    placement: { ...placement, blocksMovement: false },
  }));
}
