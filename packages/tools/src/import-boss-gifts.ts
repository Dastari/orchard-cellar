/**
 * Brings what belongs to the great foes into the game: a material each, for the bag, a trophy each, for a home, and what stands
 * in their arenas.
 *
 *   npx tsx packages/tools/src/import-boss-gifts.ts /path/to/art/hd
 *
 * `node families/bosses/gifts.mjs` draws them. A picture for the bag is there twice, with 32 and with 64 pixels; the 16 px one is
 * the 32 px drawing at half size in its own colours. A trophy is a strip of its pictures in cells of one size.
 */
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-boss-gifts.ts <art/hd folder>');
const source = join(resolve(folder), 'out/bosses/gifts'), characters = Object.keys((await loadPalette()).colors);
const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
/** The lights of the trophies: they stay bright at night. */
const LIGHTS: Readonly<Record<string, readonly string[]>> = { trophy_river_heart: ['#98dede', '#e8fbf6', '#ffffff'], trophy_parasol: ['#58d8a4', '#b4f5b8', '#f4ffd8'], trophy_antlers: [], trophy_gate_bell: [],
  trophy_storm_rod: ['#ffd84a', '#ffffff'], trophy_crystal_lamp: ['#e29cf4', '#f8d6fc', '#ffffff'],
  arena_iron_rod: ['#ffd84a', '#ffffff'], arena_crystal_pillar: ['#e29cf4', '#f8d6fc', '#ffffff'], arena_puffball: ['#58d8a4', '#b4f5b8', '#f4ffd8'] };
await mkdir(at('detail/bosses/'), { recursive: true });

for (const file of (await readdir(source)).filter(name => /^icon_boss_[a-z_]+\.hd2\.png$/u.test(name)).sort()) {
  const name = file.slice(0, -'.hd2.png'.length);
  for (const scale of [2, 4]) await writeFile(at(`detail/icons/${name}.hd${scale}.png`), await readFile(join(source, `${name}.hd${scale}.png`)));
  const double = decodePng(await readFile(join(source, file)));
  const small = reduceCell({ width: double.width, height: double.height, rgba: new Uint32Array(double.rgba.slice().buffer) }), { named, sourcePalette } = namedColours([small], characters);
  await writeFile(at(`ui/${name}.sprite.json`), `${JSON.stringify({
    name, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(small, named)] }, frameKinds: { base: 'state' },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${name}.hd2.png`, sourcePath: `packages/assets/detail/icons/${name}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
  console.log(name);
}

interface Strip { readonly frames: number; readonly fps: number; readonly cell: readonly [number, number]; readonly anchor: readonly [number, number]; /** Tiles across that nobody walks through; for what stands in an arena. */ readonly blocks?: number }
for (const [thing, { frames, fps, cell: [cellWidth, cellHeight], anchor, blocks }] of Object.entries(JSON.parse(await readFile(join(source, 'gifts.json'), 'utf8')) as Record<string, Strip>)) {
  const strip = decodePng(await readFile(join(source, `prop_${thing}.hd2.png`))), pixels = new Uint32Array(strip.rgba.slice().buffer), W = cellWidth * 2, H = cellHeight * 2;
  if (strip.width !== W * frames || strip.height !== H) throw new Error(`${thing} is not ${W * frames} by ${H}`);
  let left = W, right = 0, top = H, bottom = 0;
  pixels.forEach((colour, index) => { if (colour >>> 24 === 0) return; const x = index % strip.width % W, y = Math.floor(index / strip.width); left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); });
  // Whole native pixels.
  const l = left >> 1, t = top >> 1, size = [Math.ceil(right / 2) - l, Math.ceil(bottom / 2) - t] as const, width = size[0] * 2, height = size[1] * 2;
  const cut = Array.from({ length: frames }, (_, frame) => {
    const rgba = new Uint32Array(width * height);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) rgba[y * width + x] = pixels[(y + t * 2) * strip.width + frame * W + x + l * 2]!;
    return { width, height, rgba };
  });
  // Translucent pixels are the shadow on the floor, which only the detail art has.
  const cells = cut.map(each => reduceCell({ ...each, rgba: each.rgba.map(colour => colour >>> 24 === 255 ? colour : 0) })), { named, sourcePalette } = namedColours(cells, characters);
  const row = new Uint32Array(width * frames * height);
  cut.forEach(({ rgba }, frame) => { for (let y = 0; y < height; y += 1) row.set(rgba.subarray(y * width, (y + 1) * width), y * width * frames + frame * width); });
  const name = `prop_${thing}`, file = `${name}.hd2.png`, emissiveColors = Object.values(sourcePalette).filter(colour => LIGHTS[thing]?.includes(colour));
  await writeFile(at(`detail/bosses/${file}`), encodePng(width * frames, height, new Uint8Array(row.buffer)));
  await writeFile(at(`props/${name}.sprite.json`), `${JSON.stringify({
    name, category: 'props', size, anchor: [anchor[0] - l, anchor[1] - t], frames: { base: cells.map(each => pixelGrid(each, named)) }, frameKinds: { base: frames > 1 ? 'animation' : 'state' },
    ...(frames > 1 ? { fps: 8, animationFps: { base: fps } } : {}), lintAllow: ['sparkle'], tags: blocks === undefined ? ['furniture', 'trophy'] : ['scenery', 'arena'], ...(emissiveColors.length > 0 ? { emissiveColors } : {}),
    placement: { layer: 'object', footprint: [blocks ?? 1, 1], blocksMovement: blocks !== undefined, builderAvailable: false },
    sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/bosses/${file}`,
  }, null, 2)}\n`);
  console.log(`${name} ${size.join('x')}, ${frames} pictures, ${Object.keys(sourcePalette).length} colours, ${emissiveColors.length} of them light`);
}
