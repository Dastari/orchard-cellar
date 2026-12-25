/**
 * Imports the new houses of Willowharbour, what stands round them and the furniture of their rooms from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-house-art.ts /path/to/art/hd [name...]
 *
 * The pieces are those of `families/houses/index.mjs`.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type PieceSpec } from './assets/drawn-pieces.js';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-house-art.ts <art/hd folder> [name...]');
const { PIECES } = await import(pathToFileURL(join(resolve(folder), 'families/houses/index.mjs')).href) as { PIECES: Record<string, PieceSpec> };
await cutDrawnPieces({ pieces: PIECES, only, folder: 'houses', tag: 'houses' });
