/**
 * Imports the wood lodge, what stands in its glade and the furniture of its rooms from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-wood-lodge-art.ts /path/to/art/hd [name...]
 *
 * The pieces are those of `families/threeplaces/lodge.mjs`. Fires, lamps and the sleeping hound move.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type PieceSpec } from './assets/drawn-pieces.js';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-wood-lodge-art.ts <art/hd folder> [name...]');
const { PIECES } = await import(pathToFileURL(join(resolve(folder), 'families/threeplaces/lodge.mjs')).href) as { PIECES: Record<string, Omit<PieceSpec, 'category'> & Partial<Pick<PieceSpec, 'category'>>> };
await cutDrawnPieces({ pieces: Object.fromEntries(Object.entries(PIECES).map(([name, spec]) => [name, { category: 'props', ...spec }])), only, folder: 'wood-lodge', tag: 'wood_lodge' });
