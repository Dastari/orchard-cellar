/**
 * Imports the drawings of the Art Bible pass (wiki: Art/Art Bible/The Pass) from the art folder of ART-D1:
 *
 *   npm run import:bible -w @orchard/tools -- /path/to/art/hd/out/bible/trees trees nature
 *
 * Every `<asset>.hd2.png` in the folder has an `<asset>.json` beside it with its native size, its anchor and the number
 * of pictures of every frame. It can name a speed (`animationFps`) and a loop (`animationLoop`) for single groups. The native sprite is the drawing at half size in its own colours, and the drawing itself
 * goes beside it as detail art. A sprite that the game has already keeps everything that is not the picture: tags,
 * placement, collision, category. Translucent pixels are always the shadow on the ground.
 */
import { existsSync } from 'node:fs';
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng } from './assets/png.js';
import { drawingTiming, type DrawingTiming } from './bible-art-timing.js';
import { spritePalette } from './sprite-palette.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Drawing extends DrawingTiming {
  readonly size: readonly [number, number];
  readonly anchor: readonly [number, number];
  /** Pictures a second for every group without a speed of its own. */
  readonly fps?: number;
  /** Colours that shine by themselves: the night does not dim them. */
  readonly emissive?: readonly string[];
  /** The pictures of a frame are joins or kinds to choose from, not a movement. */
  readonly variants?: boolean;
  /** What a new sprite needs and an old one keeps. */
  readonly tags?: readonly string[];
  readonly placement?: Readonly<Record<string, unknown>>;
}

const SHADOW = '#00000064';
const [folder, category, detail] = process.argv.slice(2);
if (folder === undefined || category === undefined || detail === undefined) {
  throw new Error('Usage: import:bible -- <folder of drawings> <category of new sprites> <detail folder>');
}
const art = resolve(folder), asset = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
const characters = Object.keys((await loadPalette()).colors), shadowCharacter = characters.at(-1)!;

/** One picture at half size: its own pixels, and which of the others lie in the shadow. */
function halve(pixels: Uint32Array, stride: number, left: number, wide: number, high: number): { cell: Cell; shadow: Uint8Array } {
  const solid: Cell = { width: wide, height: high, rgba: new Uint32Array(wide * high) }, shade = new Uint8Array(wide * high / 4);
  for (let y = 0; y < high; y += 1) for (let x = 0; x < wide; x += 1) {
    const colour = pixels[y * stride + left + x]!;
    if (colour >>> 24 === 255) solid.rgba[y * wide + x] = colour;
    else if (colour >>> 24 !== 0) shade[(y >> 1) * (wide / 2) + (x >> 1)]! += 1;
  }
  return { cell: reduceCell(solid), shadow: shade };
}

for (const file of (await readdir(art)).filter(name => name.endsWith('.hd2.png')).sort()) {
  const name = file.slice(0, -'.hd2.png'.length), drawing = JSON.parse(await readFile(join(art, `${name}.json`), 'utf8')) as Drawing;
  const [width, height] = drawing.size, png = decodePng(await readFile(join(art, file))), pixels = new Uint32Array(png.rgba.slice().buffer);
  const total = Object.values(drawing.frames).reduce((sum, count) => sum + count, 0);
  if (png.width !== total * width * 2 || png.height !== height * 2) throw new Error(`${file} is ${png.width}x${png.height}; ${total} frames need ${total * width * 2}x${height * 2}`);
  let index = 0;
  const cells = Object.entries(drawing.frames).map(([frame, count]) => [frame, Array.from({ length: count },
    () => halve(pixels, png.width, index++ * width * 2, width * 2, height * 2))] as const);
  const { named, sourcePalette } = spritePalette(cells.flatMap(([, list]) => list.map(({ cell }) => cell)), characters.slice(0, -1));
  const shaded = cells.some(([, list]) => list.some(({ cell, shadow }) => shadow.some((count, at) => count >= 2 && cell.rgba[at] === 0)));
  const old = ['trees', 'props', 'buildings', category].map(place => asset(`${place}/${name}.sprite.json`)).find(existsSync);
  const kept = old === undefined ? { name, category } : JSON.parse(await readFile(old, 'utf8')) as Record<string, unknown>;
  // Where an older picture came from says nothing about this one.
  for (const key of ['sourceRegion', 'sourceRegions', 'bakedShadowColor', 'fps', 'animationFps']) delete kept[key];
  const sprite = {
    ...kept, size: drawing.size, anchor: drawing.anchor,
    frames: Object.fromEntries(cells.map(([frame, list]) => [frame, list.map(({ cell, shadow }) => Array.from({ length: height }, (_, y) =>
      Array.from(cell.rgba.subarray(y * width, (y + 1) * width), (colour, x) => named.get(colour) ?? (shadow[y * width + x]! >= 2 ? shadowCharacter : '.')).join('')))])),
    // The joins of a fence are pictures to choose from, not a movement: what was a variant stays one.
    frameKinds: Object.fromEntries(Object.entries(drawing.frames).map(([frame, count]) => [frame, (kept.frameKinds as Record<string, string> | undefined)?.[frame] === 'variant' || drawing.variants === true ? 'variant' : count > 1 ? 'animation' : 'state'])),
    ...(drawing.fps === undefined ? {} : { fps: drawing.fps }),
    ...(drawing.emissive === undefined ? {} : { emissiveColors: drawing.emissive }),
    ...(old === undefined ? { tags: drawing.tags ?? [], placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false, ...drawing.placement } } : {}),
    ...drawingTiming(name, drawing, old === undefined ? drawing.tags : kept.tags as readonly string[] | undefined),
    ...(shaded ? { bakedShadowColor: SHADOW } : {}),
    sourcePalette: { ...sourcePalette, ...(shaded ? { [shadowCharacter]: SHADOW } : {}) },
    sourcePaletteMode: 'exact', approved: true, importedFrom: file, sourcePath: `packages/assets/detail/${detail}/${file}`,
  };
  await writeFile(old ?? asset(`${category}/${name}.sprite.json`), `${JSON.stringify(sprite, null, 2)}\n`);
  await copyFile(join(art, file), asset(`detail/${detail}/${file}`));
  console.log(`${old === undefined ? 'Added' : 'Redrawn'} ${name}: ${width}x${height}, ${Object.keys(drawing.frames).join(' ')}; ${Object.keys(sourcePalette).length} colours`);
}
