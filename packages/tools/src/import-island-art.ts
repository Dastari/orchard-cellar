/**
 * Imports the things of the places of the main island (wiki: Roadmap/The First Three Places) from the art folder:
 *
 *   npx tsx packages/tools/src/import-island-art.ts /path/to/art/hd/review/island/pieces [name...]
 *
 * That folder holds `pieces.json` and one picture for each thing, at twice the size of the game, with a second one for the night
 * when the thing is lit. Every thing becomes `props/island/prop_isle_<name>.sprite.json` with `base` and, when lit, `on`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell, type Cell } from './wardrobe/reduce.js';

interface Piece { readonly name: string; readonly size: readonly [number, number]; readonly anchor: readonly [number, number]; readonly lit: boolean }
/** What the game calls the drawings. */
export const ISLAND_PIECES: Readonly<Record<string, string>> = {
  old_oak: 'old oak with lanterns', planks: 'planks', stone_door: 'old stone door', stone_door_top: 'old stone door, top', crate: 'crate', rug: 'rug with goods', land_board: 'land board', wagon: "pedlar's wagon", signpost: 'signpost',
  boundary_stone_1: 'boundary stone 1', boundary_stone_2: 'boundary stone 2', ruin_2: 'broken wall, 2 tiles', ruin_3: 'broken wall, 3 tiles', ruin_4: 'broken wall, 4 tiles', ruin_5: 'broken wall, 5 tiles',
  bush: 'bush-small', bush_violet: 'bush-small-violet', bush_red: 'bush-small-red', bush_wide: 'bush-wide', bush_wide_violet: 'bush-wide-violet', bush_wide_red: 'bush-wide-red',
  plot_sold: 'pegged plot 5 x 6, sold', plot_sale: 'pegged plot 3 x 6, for sale',
  mug_table: 'mugTable', root_cellar: 'rootCellar', washing: 'washing', farm_gate: 'farmGate', milk_cart: 'milkCart', hen_house: 'henHouse', hives: 'hives',
  grave_lamp: 'grave-lamp', garden_fence_2: 'garden-fence-2', garden_fence_3: 'garden-fence-3',
  fin_hut: 'finHut', lake_finds: 'lakeFinds', ferry_bell: 'ferryBell', bell_frame: 'bellFrame', upturned: 'upturned', ferry: 'ferry', spire: 'spire',
  lake_stones: 'lake stones',
};

const [given, ...only] = process.argv.slice(2);
if (given === undefined) throw new Error('usage: import-island-art.ts <folder with pieces.json> [name...]');
const folder = resolve(given), pieces = JSON.parse(await readFile(join(folder, 'pieces.json'), 'utf8')) as Record<string, Piece>;
const props = fileURLToPath(new URL('props/island/', assetsRoot)), detail = fileURLToPath(new URL('detail/island/', assetsRoot)), characters = Object.keys((await loadPalette()).colors);
await mkdir(props, { recursive: true }); await mkdir(detail, { recursive: true });

for (const name of only.length > 0 ? only : Object.keys(ISLAND_PIECES)) {
  const drawn = ISLAND_PIECES[name], found = Object.entries(pieces).find(([, entry]) => entry.name === drawn);
  if (found === undefined) throw new Error(`nothing called ${name}`);
  const [from, piece] = found;
  const pictures = await Promise.all((piece.lit ? ['', '-lit'] : ['']).map(async night => decodePng(await readFile(join(folder, `${from}${night}.hd2.png`)))));
  const width = piece.size[0] * 2, height = piece.size[1] * 2, asset = `prop_isle_${name}`, file = `${asset}.hd2.png`;
  if (pictures.some(picture => picture.width !== width || picture.height !== height)) throw new Error(`${name} is not ${width} by ${height}`);
  // Translucent pixels are the shadow on the ground, which only the detail art has.
  const cells = pictures.map(({ rgba }): Cell => reduceCell({ width, height, rgba: new Uint32Array(rgba.slice().buffer).map(colour => colour >>> 24 === 255 ? colour : 0) }));
  const { named, sourcePalette } = namedColours(cells, characters), strip = new Uint8Array(width * pictures.length * height * 4);
  pictures.forEach(({ rgba }, index) => { for (let y = 0; y < height; y += 1) strip.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), (y * width * pictures.length + index * width) * 4); });
  const states = piece.lit ? ['base', 'on'] : ['base'];
  await writeFile(join(detail, file), encodePng(width * pictures.length, height, strip));
  await writeFile(join(props, `${asset}.sprite.json`), `${JSON.stringify({
    // An anchor lies inside the picture.
    name: asset, category: 'props', size: piece.size, anchor: [piece.anchor[0], Math.min(piece.anchor[1], piece.size[1] - 1)], frameKinds: Object.fromEntries(states.map(state => [state, 'state'])),
    approved: true, tags: ['island'], placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
    importedFrom: file, sourcePath: `packages/assets/detail/island/${file}`, sourcePaletteMode: 'exact', sourcePalette, frames: Object.fromEntries(states.map((state, index) => [state, [pixelGrid(cells[index]!, named)]])),
  })}\n`);
  console.log(`${asset} ${piece.size.join('x')} anchor ${piece.anchor.join()}; ${states.join(', ')}; ${Object.keys(sourcePalette).length} colours`);
}
