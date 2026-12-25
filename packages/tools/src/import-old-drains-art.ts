/**
 * Imports the old drains: the hatches, the tunnels and what stands in them from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-old-drains-art.ts /path/to/art/hd [name...]
 *
 * The pieces are those of `families/threeplaces/drains.mjs` and `ways.mjs`. Flames and water move.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type PieceSpec } from './assets/drawn-pieces.js';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-old-drains-art.ts <art/hd folder> [name...]');
type Pieces = Record<string, Omit<PieceSpec, 'category'> & Partial<Pick<PieceSpec, 'category'>>>;
const read = async (file: string) => (await import(pathToFileURL(join(resolve(folder), 'families/threeplaces', file)).href) as { PIECES: Pieces }).PIECES;
const PIECES: Pieces = { ...await read('drains.mjs'), ...await read('ways.mjs') };
await cutDrawnPieces({ pieces: Object.fromEntries(Object.entries(PIECES).map(([name, spec]) => [name, { category: 'props', ...spec }])), only, folder: 'old-drains', tag: 'old_drains' });
