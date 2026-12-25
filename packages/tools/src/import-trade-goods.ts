/**
 * Imports the finished goods of the trades as they stand and hang in a home, from the art folder of ART-D1:
 *
 *   npx tsx packages/tools/src/import-trade-goods.ts /path/to/art/hd [name...]
 *
 * The drawings are those of `families/tradework/home.mjs`. The lantern has a second drawing for when it burns.
 */
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cutDrawnPieces, type Piece, type PieceSpec } from './assets/drawn-pieces.js';

const [folder, ...only] = process.argv.slice(2);
if (folder === undefined) throw new Error('usage: import-trade-goods.ts <art/hd folder> [name...]');
interface Good { readonly draw: () => readonly Piece[]; readonly hangs?: boolean; readonly lit?: boolean }
const { PIECES } = await import(pathToFileURL(join(resolve(folder), 'families/tradework/home.mjs')).href) as { PIECES: Readonly<Record<string, Good>> };

const pieces = Object.fromEntries(Object.entries(PIECES).map(([name, { draw, hangs, lit }]): readonly [string, PieceSpec] => {
  const [plain, burning] = draw();
  return [`prop_trade_${name}`, { category: 'props', draw: (on: number) => (on > 0 && burning !== undefined ? burning : plain!), ...(hangs === undefined ? {} : { hangs }), ...(lit === undefined ? {} : { lit }) }];
}));
await cutDrawnPieces({ pieces, only: only.map(name => `prop_trade_${name}`), folder: 'trades', tag: 'furniture' });
