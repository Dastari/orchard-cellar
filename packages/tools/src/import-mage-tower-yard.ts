/**
 * Imports the mage tower from outside and the things of its yard (wiki: Roadmap/Mage Tower) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-mage-tower-yard.ts /path/to/art/hd [name...]
 *
 * The pieces are cut out of the approved picture by functions there, so nothing has to be exported first. The tower becomes
 * `buildings/building_star_tower.sprite.json`, everything else `props/prop_star_tower_<name>.sprite.json`, at half size in its
 * own colours, with the drawing itself beside it as detail art. What is lit at night has a second drawing, `on`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Picture { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray }
interface Piece { readonly size: readonly [number, number]; readonly anchor: readonly [number, number]; readonly flat: boolean; readonly frames: Readonly<Record<string, readonly Picture[]>> }

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-mage-tower-yard.ts <art/hd folder> [name...]');
const load = (file: string) => import(pathToFileURL(join(resolve(folder), 'families/magetower', file)).href);
const { PIECES, piece } = await load('yard-pieces.mjs') as { PIECES: Readonly<Record<string, unknown>>; piece: (name: string) => Piece };
const { GLOW } = await load('kit.mjs') as { GLOW: Readonly<Record<string, readonly string[]>> }, glowing = new Set(Object.values(GLOW).flat().map(colour => colour.toLowerCase()));
/** One shadow and no other half colours (wiki: Art/Art Bible): whatever darkens the ground becomes that shadow, a soft edge becomes a dithered one. */
const SHADOW = 0x64;
const crisp = ({ width, height, data }: Picture): Picture => {
  const out = data.slice();
  for (let at = 3; at < out.length; at += 4) {
    const alpha = out[at]!; if (alpha === 0 || alpha === 255) continue;
    if (out[at - 1]! + out[at - 2]! + out[at - 3]! < 60) out.set([0, 0, 0, SHADOW], at - 3); else if (alpha >= 128) out[at] = 255; else out.fill(0, at - 3, at + 1);
  }
  return { width, height, data: out };
};
const characters = Object.keys((await loadPalette()).colors), detail = fileURLToPath(new URL('detail/star_tower/', assetsRoot));
await mkdir(detail, { recursive: true });

for (const asset of only.length > 0 ? only : Object.keys(PIECES)) {
  const { size, anchor, flat, frames: drawn } = piece(asset), frames = Object.fromEntries(Object.entries(drawn).map(([name, list]) => [name, list.map(crisp)])), all = Object.values(frames).flat(), [width, height] = [size[0] * 2, size[1] * 2], file = `${asset}.hd2.png`, building = asset.startsWith('building_');
  // Translucent pixels are the shadow on the ground, which only the detail art has.
  const cells = Object.fromEntries(Object.entries(frames).map(([name, list]) => [name, list.map(({ data }): Cell => reduceCell({ width, height, rgba: new Uint32Array(data.slice().buffer).map(colour => colour >>> 24 === 255 ? colour : 0) }))]));
  const { named, sourcePalette } = namedColours(Object.values(cells).flat(), characters), strip = new Uint8Array(width * all.length * height * 4);
  all.forEach(({ data }, index) => { for (let y = 0; y < height; y += 1) strip.set(data.subarray(y * width * 4, (y + 1) * width * 4), (y * width * all.length + index * width) * 4); });
  const moves = Object.values(frames).some(({ length }) => length > 1), shining = Object.values(sourcePalette).filter(colour => glowing.has(colour.toLowerCase()));
  await writeFile(join(detail, file), encodePng(width * all.length, height, strip));
  await writeFile(fileURLToPath(new URL(`${building ? 'buildings' : 'props'}/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
    name: asset, category: building ? 'buildings' : 'props', size, anchor, frameKinds: Object.fromEntries(Object.entries(frames).map(([name, { length }]) => [name, length > 1 ? 'animation' : 'state'])),
    ...(moves ? { fps: 8, animationFps: { base: 5 } } : {}), ...(shining.length === 0 ? {} : { emissiveColors: shining }),
    approved: true, lintAllow: ['sparkle'], tags: ['tower', 'review.approved'], placement: { layer: flat ? 'ground' : 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    importedFrom: file, sourcePath: `packages/assets/detail/star_tower/${file}`, sourcePaletteMode: 'exact', sourcePalette,
    frames: Object.fromEntries(Object.entries(cells).map(([name, list]) => [name, list.map(cell => pixelGrid(cell, named))])),
  })}\n`);
  console.log(`${asset} ${size.join('x')} anchor ${anchor.join()}; ${Object.entries(frames).map(([name, { length }]) => `${name} ${length}`).join(', ')}; ${Object.keys(sourcePalette).length} colours`);
}
