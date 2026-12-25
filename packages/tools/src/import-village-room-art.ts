/**
 * Imports the furniture and work places of the village houses (inn, smithy, store, workshops, cottages) from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-village-room-art.ts /path/to/art/hd [name...]
 *
 * The drawings are those of `families/village-rooms/index.mjs`. Lamps and windows have a second drawing for the night, and what moves has one closed round.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type Piece, type PieceSpec } from './assets/drawn-pieces.js';

interface Drawn { readonly draw?: () => readonly Piece[]; readonly loop?: readonly [pieces: readonly Piece[], fps: number]; readonly hangs?: true; readonly burns?: true }
const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-village-room-art.ts <art/hd folder> [name...]');
const { PIECES } = await import(pathToFileURL(join(resolve(folder), 'families/village-rooms/index.mjs')).href) as { PIECES: Record<string, Drawn> };

const pieces = Object.fromEntries(Object.entries(PIECES).filter(([name]) => only.length === 0 || only.includes(`prop_${name}`)).map(([name, { draw, loop, hangs, burns }]): readonly [string, PieceSpec] => {
  const drawn = loop?.[0] ?? draw!(), night = loop === undefined ? drawn[1] : undefined;
  return [`prop_${name}`, { category: 'props', draw: (lit, turn) => loop === undefined ? (lit > 0 && night !== undefined ? night : drawn[0]!) : drawn[Math.round(turn * drawn.length)]!,
    ...(loop === undefined ? {} : { moves: { count: drawn.length, fps: loop[1] } }), ...(night === undefined ? {} : { nightOn: true }), ...(hangs === undefined ? {} : { hangs }), ...(burns === undefined ? {} : { alwaysLit: burns }) }];
}));
await cutDrawnPieces({ pieces, only, folder: 'village-rooms', tag: 'village_rooms' });
