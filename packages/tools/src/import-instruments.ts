/**
 * Imports the instruments of UI-D6 (wiki: Roadmap/Instruments) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-instruments.ts /path/to/art/hd
 *
 * The drawings are functions there, so nothing has to be exported first. The Weather Glass on the wall gets `base` and the
 * group `forecast`: three heights of the water (dry, clouds, rain) times the eight winds, as `clock-faces.ts` reads them.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }

const [folder] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-instruments.ts <art/hd folder>');
const { icon, wall } = await import(pathToFileURL(join(resolve(folder), 'families/instruments/items.mjs')).href) as {
  icon: (name: string, density: 2 | 4) => Picture; wall: (level: number, arrow: number) => Picture };
const characters = Object.keys((await loadPalette()).colors);
const at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
const cellOf = ({ width, height, data }: Picture): Cell => reduceCell({ width, height, rgba: new Uint32Array(data.slice().buffer) });
const json = (path: string, value: unknown) => writeFile(at(path), `${JSON.stringify(value, null, 2)}\n`);

const WATER = [0.12, 0.45, 0.95], WINDS = 8;
const faces = WATER.flatMap(level => Array.from({ length: WINDS }, (_, wind) => wall(level, wind * Math.PI / 4 - Math.PI / 2)));
if (new Set(faces.map(({ data }) => data.join())).size !== faces.length) throw new Error('two faces of the weather glass look the same');
const frames = { base: [faces[2 * WINDS + 3]!], forecast: faces }, all = Object.values(frames).flat(), { width, height } = all[0]!;
const cells = Object.fromEntries(Object.entries(frames).map(([group, list]) => [group, list.map(cellOf)]));
const { named, sourcePalette } = namedColours(Object.values(cells).flat(), characters);
const strip = new Uint8Array(width * all.length * height * 4);
all.forEach(({ data }, index) => { for (let y = 0; y < height; y += 1) strip.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * all.length + index * width) * 4); });
await mkdir(at('detail/instruments/'), { recursive: true });
await writeFile(at('detail/instruments/prop_weather_glass.hd2.png'), encodePng(width * all.length, height, strip));
await json('props/prop_weather_glass.sprite.json', {
  name: 'prop_weather_glass', category: 'props', size: [width / 2, height / 2], anchor: [width / 4, height / 2 - 1],
  frames: Object.fromEntries(Object.entries(cells).map(([group, list]) => [group, list.map(cell => pixelGrid(cell, named))])),
  frameKinds: { base: 'state', forecast: 'variant' }, lintAllow: ['sparkle'], tags: ['furniture'],
  placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
  sourcePalette, sourcePaletteMode: 'exact', approved: true,
  importedFrom: 'prop_weather_glass.hd2.png', sourcePath: 'packages/assets/detail/instruments/prop_weather_glass.hd2.png',
});
for (const name of ['weather_glass', 'spyglass', 'sea_chart']) {
  const asset = `icon_craft_${name}`, small = icon(name, 2), fine = icon(name, 4), cell = cellOf(small), colours = namedColours([cell], characters);
  await writeFile(at(`detail/icons/${asset}.hd2.png`), encodePng(small.width, small.height, new Uint8Array(small.data)));
  await writeFile(at(`detail/icons/${asset}.hd4.png`), encodePng(fine.width, fine.height, new Uint8Array(fine.data)));
  await json(`ui/${asset}.sprite.json`, {
    name: asset, category: 'ui', size: [small.width / 2, small.height / 2], anchor: [8, 15], frames: { base: [pixelGrid(cell, colours.named)] }, frameKinds: { base: 'state' },
    sourcePalette: colours.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${asset}.hd2.png`, sourcePath: `packages/assets/detail/icons/${asset}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  });
}
