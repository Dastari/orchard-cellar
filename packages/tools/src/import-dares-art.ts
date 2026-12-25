/**
 * Imports the few things of the children's dares from the art folder of ART-D1: the long table with its cloth, and the button for the bag.
 *
 *   npx tsx packages/tools/src/import-dares-art.ts /path/to/art/hd
 *
 * The drawings are those of `families/people/dares.mjs`.
 */
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cutDrawnPieces, type Picture, type Piece } from './assets/drawn-pieces.js';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

const [folder] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-dares-art.ts <art/hd folder>');
const load = async <T>(path: string): Promise<T> => await import(pathToFileURL(join(resolve(folder), path)).href) as T;
const { PIECES, ICONS } = await load<{ PIECES: Readonly<Record<string, { draw(): readonly Piece[] }>>; ICONS: Readonly<Record<string, unknown>> }>('families/people/dares.mjs');
const { drawFrame } = await load<{ drawFrame(draw: unknown, frame: object): Picture }>('engine/index.mjs');

await cutDrawnPieces({ folder: 'village-rooms', tag: 'village_rooms', only: [], pieces: Object.fromEntries(Object.entries(PIECES).map(([name, { draw }]) => {
  const [day, night] = draw(); return [`prop_${name}`, { category: 'props', nightOn: true, draw: (lit: number) => (lit > 0 ? night! : day!) }];
})) });

const characters = Object.keys((await loadPalette()).colors), at = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
for (const [asset, draw] of Object.entries(ICONS)) {
  const picture = (R: 2 | 4): Picture => drawFrame(draw, { group: 'base', i: 0, n: 1, a: 0, R, icon: true, w: 16, h: 16 }), small = picture(2);
  const cell = reduceCell({ width: small.width, height: small.height, rgba: new Uint32Array(small.data.slice().buffer) }), colours = namedColours([cell], characters);
  for (const R of [2, 4] as const) { const { width, height, data } = picture(R); await writeFile(at(`detail/icons/${asset}.hd${R}.png`), encodePng(width, height, new Uint8Array(data))); }
  await writeFile(at(`ui/${asset}.sprite.json`), `${JSON.stringify({
    name: asset, category: 'ui', size: [16, 16], anchor: [8, 15], frames: { base: [pixelGrid(cell, colours.named)] }, frameKinds: { base: 'state' },
    sourcePalette: colours.sourcePalette, sourcePaletteMode: 'exact', approved: true, importedFrom: `${asset}.hd2.png`, sourcePath: `packages/assets/detail/icons/${asset}.hd2.png`,
    tags: ['ui.icon', 'source.orchard_original'], placement: { layer: 'ui', builderAvailable: false },
  }, null, 2)}\n`);
}
