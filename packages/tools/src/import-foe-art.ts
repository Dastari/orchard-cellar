/**
 * Brings the monsters of the art folder into the game, each as one sprite with all its groups:
 *
 *   npx tsx packages/tools/src/import-foe-art.ts /path/to/art/hd [name...]
 *
 * The drawings come from `families/monsters` (`node families/monsters/bake.mjs` makes them). Groups are named as
 * `packages/engine/src/foe-art.ts` reads them: `idle_ walk_ run_ hurt_ sleep_`, and `<clip>_tell_ _act_ _end_` for each attack.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface FoeSheet {
  readonly name: string;
  readonly size: readonly [number, number];
  readonly anchor: readonly [number, number];
  readonly frames: Readonly<Record<string, number>>;
  readonly fps: Readonly<Record<string, number>>;
  readonly loop: Readonly<Record<string, boolean>>;
  readonly family?: string;
  /** Colours that shine in the dark. */
  readonly shines?: readonly string[];
  readonly effect?: boolean;
}
const SHADOW = 0x64000000, SHADOW_KEY = 'S';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-foe-art.ts <art/hd folder> [name...]');
const source = join(resolve(folder), 'out/monsters/new');
const list = await import('node:fs').then(({ readdirSync }) => readdirSync(source)).then(files => files.filter(file => file.endsWith('.json')).map(file => file.slice(0, -5)));
const characters = Object.keys((await loadPalette()).colors).filter(key => key !== SHADOW_KEY);
const detail = fileURLToPath(new URL('detail/foes/', assetsRoot));
await mkdir(detail, { recursive: true });

for (const asset of only.length > 0 ? only : list) {
  const sheet = JSON.parse(await readFile(join(source, `${asset}.json`), 'utf8')) as FoeSheet;
  const png = decodePng(await readFile(join(source, `${asset}.hd2.png`))), [w, h] = sheet.size, count = Object.values(sheet.frames).reduce((sum, n) => sum + n, 0);
  if (png.width !== w * 2 * count || png.height !== h * 2) throw new Error(`${asset}: the strip does not hold ${count} pictures of ${w * 2}x${h * 2}`);
  const pixels = new Uint32Array(png.rgba.slice().buffer);
  const cells = Array.from({ length: count }, (_, index): { cell: Cell; shade: Uint8Array } => {
    const rgba = new Uint32Array(w * h * 4), shade = new Uint8Array(w * h);
    for (let y = 0; y < h * 2; y += 1) for (let x = 0; x < w * 2; x += 1) {
      const colour = pixels[y * png.width + index * w * 2 + x]!;
      if (colour >>> 24 === 255) rgba[y * w * 2 + x] = colour;
      else if (colour === SHADOW && x % 2 === 0 && y % 2 === 0) shade[(y >> 1) * w + (x >> 1)] = 1;
    }
    return { cell: reduceCell({ width: w * 2, height: h * 2, rgba }), shade };
  });
  const { named, sourcePalette } = namedColours(cells.map(({ cell }) => cell), characters);
  const grids = cells.map(({ cell, shade }) => pixelGrid(cell, named).map((row, y) => Array.from(row, (key, x) => key === '.' && shade[y * w + x] === 1 ? SHADOW_KEY : key).join('')));
  const shaded = cells.some(({ shade }) => shade.includes(1)), file = `${asset}.hd2.png`; let at = 0;
  const groups = Object.entries(sheet.frames);
  await writeFile(join(detail, file), encodePng(png.width, png.height, png.rgba));
  await writeFile(fileURLToPath(new URL(`${sheet.effect === true ? 'effects' : 'characters'}/${asset}.sprite.json`, assetsRoot)), `${JSON.stringify({
    name: asset, category: sheet.effect === true ? 'effects' : 'characters', size: sheet.size, anchor: sheet.anchor,
    ...(shaded ? { bakedShadowColor: '#00000064' } : {}),
    frameKinds: Object.fromEntries(groups.map(([group, n]) => [group, n > 1 ? 'animation' : 'state'])),
    animationFps: Object.fromEntries(groups.map(([group]) => [group, sheet.fps[group]!])),
    animationLoop: Object.fromEntries(groups.map(([group]) => [group, sheet.loop[group]!])),
    ...(sheet.shines === undefined ? {} : { emissiveColors: sheet.shines }),
    approved: true, lintAllow: ['sparkle'],
    tags: [sheet.effect === true ? 'effect.foe' : 'actor.enemy', ...(sheet.family === undefined ? [] : [`family.${sheet.family}`]), 'review.approved'],
    placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    importedFrom: file, sourcePath: `packages/assets/detail/foes/${file}`, sourcePaletteMode: 'exact',
    sourcePalette: { ...sourcePalette, ...(shaded ? { [SHADOW_KEY]: '#00000064' } : {}) },
    frames: Object.fromEntries(groups.map(([group, n]) => [group, grids.slice(at, at += n)])),
  })}\n`);
  console.log(asset, `${w}x${h}`, count, 'pictures', Object.keys(sourcePalette).length, 'colours');
}
