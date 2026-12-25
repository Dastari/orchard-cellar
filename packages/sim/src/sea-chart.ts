import type { Sea, SeaStream } from './sea-streams.js';
import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';

/**
 * What a sailor knows of the sea (wiki Roadmap/Instruments, Sea Chart). The world remembers it for each character, in small rows of a mark and 64 bits:
 * a square of water with a bit for each piece somebody has sailed past, or a wind stream with a bit for each part they have sailed. The Sea Chart shows it.
 */
export interface SeaMark { readonly mark: string; readonly bits: bigint }

/** A piece of water is so many tiles wide, and a square has eight by eight of them. */
export const WATER_PIECE = 8, WATER_SQUARE = 8;
/** From a deck one knows the water for so many tiles around. */
const WATER_SEEN = 14;
/** A stream has so many parts of the same length. Whoever has been in all of them has sailed all of it. */
export const STREAM_PARTS = 12;
const DRAWN = 1n << 63n;
export const STREAM_SAILED = (1n << BigInt(STREAM_PARTS)) - 1n;
/** What it takes to draw a stream at sea. */
export const STREAM_PAPER = [['ink', 1], ['parchment', 1]] as const;

const waterMark = (squareX: number, squareY: number): string => `water:${squareX}:${squareY}`;
export const streamMark = (id: string): string => `stream:${id}`;
const pieceBit = (pieceX: number, pieceY: number): bigint => 1n << BigInt((pieceY - Math.floor(pieceY / WATER_SQUARE) * WATER_SQUARE) * WATER_SQUARE + pieceX - Math.floor(pieceX / WATER_SQUARE) * WATER_SQUARE);

/** In which piece of water a place lies. A ship that stays in it learns nothing new. */
export const waterPiece = ({ x, y }: Vec2Fixed): readonly [number, number] => [Math.floor(x / (WATER_PIECE * TILE_SIZE_FIXED)), Math.floor(y / (WATER_PIECE * TILE_SIZE_FIXED))];

/** The water one knows after having been in a piece. */
export function waterSeen(piece: readonly [number, number]): readonly SeaMark[] {
  const reach = Math.ceil(WATER_SEEN / WATER_PIECE), marks = new Map<string, bigint>();
  for (let down = -reach; down <= reach; down += 1) for (let right = -reach; right <= reach; right += 1) {
    if ((right * right + down * down) * WATER_PIECE * WATER_PIECE > WATER_SEEN * WATER_SEEN) continue;
    const x = piece[0] + right, y = piece[1] + down, mark = waterMark(Math.floor(x / WATER_SQUARE), Math.floor(y / WATER_SQUARE));
    marks.set(mark, (marks.get(mark) ?? 0n) | pieceBit(x, y));
  }
  return [...marks].map(([mark, bits]) => ({ mark, bits }));
}

/** Which of its parts of a stream a place is beside, counted from where the wind comes from. */
export function streamPart({ legs }: Pick<SeaStream, 'legs'>, { x, y }: Vec2Fixed): number {
  let before = 0, best = Infinity, at = 0;
  for (const leg of legs) {
    const along = Math.max(0, Math.min(1, ((x - leg.x) * leg.wayX + (y - leg.y) * leg.wayY) / leg.long)), long = Math.sqrt(leg.long);
    const dx = x - leg.x - leg.wayX * along, dy = y - leg.y - leg.wayY * along, way = dx * dx + dy * dy;
    if (way < best) { best = way; at = before + along * long; }
    before += long;
  }
  return Math.min(STREAM_PARTS - 1, Math.floor(at * STREAM_PARTS / before));
}

export const streamSailed = (bits: bigint): boolean => (bits & STREAM_SAILED) === STREAM_SAILED;
export const streamDrawn = (bits: bigint): boolean => (bits & DRAWN) !== 0n;
export const drawStream = (bits: bigint): bigint => bits | DRAWN;

/** What the chart shows of somebody's sea. */
export interface SeaKnown {
  readonly water: (tileX: number, tileY: number) => boolean;
  /** The streams on it: the printed ones, and those one has drawn. */ readonly streams: readonly SeaStream[];
  /** From the upper left to the lower right corner of all the water one knows, in tiles. Null for somebody who never sailed. */
  readonly bounds: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number } | null;
}
export function seaKnown(sea: Pick<Sea, 'streams'>, marks: Iterable<SeaMark>): SeaKnown {
  const known = new Map<string, bigint>();
  let bounds: { left: number; top: number; right: number; bottom: number } | null = null;
  for (const { mark, bits } of marks) {
    known.set(mark, (known.get(mark) ?? 0n) | bits);
    const [, x, y] = /^water:(-?\d+):(-?\d+)$/u.exec(mark) ?? [];
    if (x === undefined || y === undefined) continue;
    for (let bit = 0; bit < 64; bit += 1) if ((bits >> BigInt(bit) & 1n) === 1n) {
      const left = (Number(x) * WATER_SQUARE + bit % WATER_SQUARE) * WATER_PIECE, top = (Number(y) * WATER_SQUARE + Math.floor(bit / WATER_SQUARE)) * WATER_PIECE;
      bounds = bounds === null ? { left, top, right: left + WATER_PIECE, bottom: top + WATER_PIECE }
        : { left: Math.min(bounds.left, left), top: Math.min(bounds.top, top), right: Math.max(bounds.right, left + WATER_PIECE), bottom: Math.max(bounds.bottom, top + WATER_PIECE) };
    }
  }
  return {
    bounds, streams: sea.streams.filter(({ id, printed }) => printed === true || streamDrawn(known.get(streamMark(id)) ?? 0n)),
    water: (tileX, tileY) => {
      const x = Math.floor(tileX / WATER_PIECE), y = Math.floor(tileY / WATER_PIECE);
      return ((known.get(waterMark(Math.floor(x / WATER_SQUARE), Math.floor(y / WATER_SQUARE))) ?? 0n) & pieceBit(x, y)) !== 0n;
    },
  };
}
