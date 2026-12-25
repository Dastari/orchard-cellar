/**
 * Imports the old drains: the hatches, the tunnel and what stands in it from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-old-drains-art.ts /path/to/art/hd [name...]
 *
 * The pieces are those of `families/threeplaces/drains.mjs`. Flames and water move.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type PieceSpec } from './assets/drawn-pieces.js';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-old-drains-art.ts <art/hd folder> [name...]');
const { PIECES } = await import(pathToFileURL(join(resolve(folder), 'families/threeplaces/drains.mjs')).href) as { PIECES: Record<string, Omit<PieceSpec, 'category'> & Partial<Pick<PieceSpec, 'category'>>> };
await cutDrawnPieces({ pieces: Object.fromEntries(Object.entries(PIECES).map(([name, spec]) => [name, { category: 'props', ...spec }])), only, folder: 'old-drains', tag: 'old_drains' });
