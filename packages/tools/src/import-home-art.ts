/**
 * Imports the furniture of three small homes (a trader's tent, a farmhouse, a hut by the water) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-home-art.ts /path/to/art/hd [name...]
 *
 * The drawings are those of `families/homes/homes.mjs`. Lamps and windows have a second drawing for the night.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type Piece, type PieceSpec } from './assets/drawn-pieces.js';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-home-art.ts <art/hd folder> [name...]');
const { PIECES } = await import(pathToFileURL(join(resolve(folder), 'families/homes/homes.mjs')).href) as { PIECES: Record<string, { draw: () => readonly Piece[] }> };

const HANGS = new Set(['camp_tool_line', 'farm_window', 'farm_pegs', 'shore_net', 'shore_window', 'shore_fish', 'shore_oilskin']);
/** Fires that never go out. */
const BURNS = new Set(['farm_hearth', 'shore_stove']);
const pieces = Object.fromEntries(Object.entries(PIECES).map(([name, { draw }]): readonly [string, PieceSpec] => {
  const [day, night] = draw();
  return [`prop_home_${name}`, { category: 'props', draw: (lit: number) => (lit > 0 && night !== undefined ? night : day!),
    ...(night === undefined ? {} : { nightOn: true }), ...(HANGS.has(name) ? { hangs: true } : {}), ...(BURNS.has(name) ? { alwaysLit: true } : {}) }];
}));
await cutDrawnPieces({ pieces, only, folder: 'homes', tag: 'homes' });
