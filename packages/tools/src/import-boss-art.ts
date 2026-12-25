/**
 * Brings the great foes, what they throw and the marks of elites into the game:
 *
 *   npx tsx packages/tools/src/import-boss-art.ts /path/to/art/hd [name...]
 *
 * The drawings come from `families/bosses` (`bash families/bosses/bake.sh <name>` makes them). One is far too large for a sprite
 * with all its frames, so each family of moves is one sheet that holds its pictures cut to their edges, as for a sailing ship;
 * `boss_<name>.boss.json` says where each picture lies in its sheet and which pictures make a move. `packages/engine/src/boss-art.ts`
 * reads that and draws them.
 */
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { namedColours, pixelGrid } from './assets/drawing-sprite.js';
import { assetsRoot, loadPalette } from './assets/load.js';
import { decodePng, encodePng } from './assets/png.js';
import { reduceCell } from './wardrobe/reduce.js';

/** What the game calls the drawings. */
const NAMES: Readonly<Record<string, string>> = { stag: 'rime_stag', queen: 'parasol_queen', giant: 'river_giant', wyrm: 'crystal_wyrm', bird: 'storm_bird', ruin: 'walking_ruin', fx: 'effects', portraits: 'portraits', sporeling: 'little_sporeling' };
interface Baked {
  readonly sheets: readonly { readonly name: string; readonly size: readonly [number, number] }[];
  readonly cells: readonly (readonly number[])[];
  readonly clips: Readonly<Record<string, { readonly frames: readonly number[]; readonly fps?: number; readonly loop?: boolean }>>;
}

const [given, ...only] = process.argv.slice(2);
if (given === undefined) throw new Error('usage: import-boss-art.ts <art/hd folder> [name...]');
const source = join(resolve(given), 'out/bosses'), characters = Object.keys((await loadPalette()).colors);
const folderOf = (path: string): string => fileURLToPath(new URL(path, assetsRoot));
const props = folderOf('props/bosses/'), detail = folderOf('detail/bosses/');
await mkdir(props, { recursive: true }); await mkdir(detail, { recursive: true });

for (const drawn of only.length > 0 ? only : Object.keys(NAMES)) {
  const name = NAMES[drawn];
  if (name === undefined) throw new Error(`nothing called ${drawn}`);
  const baked = JSON.parse(await readFile(join(source, drawn, `${drawn}.json`), 'utf8')) as Baked, asset = `boss_${name}`;
  // Sheets of an earlier import that this drawing no longer has.
  for (const folder of [props, detail]) for (const file of await readdir(folder)) if (file.startsWith(`${asset}_`)) await rm(join(folder, file));
  for (const sheet of baked.sheets) {
    const [width, height] = sheet.size, picture = decodePng(await readFile(join(source, drawn, `${sheet.name}.hd2.png`))), sprite = `${asset}_${sheet.name}`, file = `${sprite}.hd2.png`;
    if (picture.width !== width * 2 || picture.height !== height * 2) throw new Error(`${sprite} is not ${width * 2} by ${height * 2}`);
    // Translucent pixels are the shadow on the ground, which only the detail art has.
    const cell = reduceCell({ width: width * 2, height: height * 2, rgba: new Uint32Array(picture.rgba.slice().buffer).map(colour => colour >>> 24 === 255 ? colour : 0) });
    const { named, sourcePalette } = namedColours([cell], characters);
    await writeFile(join(detail, file), encodePng(width * 2, height * 2, picture.rgba));
    await writeFile(join(props, `${sprite}.sprite.json`), `${JSON.stringify({
      name: sprite, category: 'props', size: sheet.size, anchor: [0, 0], frameKinds: { sheet: 'state' }, approved: true, lintAllow: ['sparkle'], tags: ['boss.sheet'],
      placement: { layer: 'object', footprint: [1, 1], blocksMovement: false, builderAvailable: false },
      importedFrom: file, sourcePath: `packages/assets/detail/bosses/${file}`, sourcePaletteMode: 'exact', sourcePalette, frames: { sheet: [pixelGrid(cell, named)] },
    })}\n`);
  }
  await writeFile(folderOf(`props/${asset}.boss.json`), `${JSON.stringify({ kind: name, sheets: baked.sheets.map(sheet => `${asset}_${sheet.name}`), cells: baked.cells, clips: baked.clips })}\n`);
  console.log(`${asset}: ${baked.sheets.length} sheets, ${baked.cells.length} pictures, ${Object.keys(baked.clips).length} moves`);
}
