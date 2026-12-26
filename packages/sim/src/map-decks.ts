/** Decks as a map holds them (wiki: Architecture/Decks): places that carry a second walkable level above the ground. Data only; `deck.ts` has the
 * rules of walking. */
import type { WorldChunkManifest } from './world-chunk.js';

export const DECK_SIDES = ['n', 'e', 's', 'w'] as const;
export type DeckSide = typeof DECK_SIDES[number];
/** `level`: the ground outside is as high as the deck. `stairs` and `ladder` lead up from lower ground. `door`: nobody steps over it, but whoever
 * comes through a door to this tile arrives on the deck. */
export const DECK_WAYS = ['level', 'stairs', 'ladder', 'door'] as const;
export type DeckWay = typeof DECK_WAYS[number];
export interface DeckEnd { readonly tileX: number; readonly tileY: number; readonly side: DeckSide; readonly way: DeckWay }
export interface MapDeck {
  readonly id: string;
  /** The upper left corner of `rows`. */
  readonly tileX: number; readonly tileY: number;
  /** The terrain height of its floor. */
  readonly height: number;
  /** One text for each row of tiles: `.` floor, `#` wall or parapet, `/` a step of a stair up to the floor, space for no deck. A stair begins at an
   * end and rises by one step of the terrain on each tile, straight on from there. */
  readonly rows: readonly string[];
  readonly ends: readonly DeckEnd[];
  /** The heaviest that may go over it: people on foot, or riders as well. Left out, carts too. */
  readonly bears?: 'foot' | 'horse';
}

export const DECKS_MAX = 128, DECK_SIZE_MAX = 64;
/** Steps between ground and deck that people, horses and carts need to pass below. */
export const DECK_HEADROOM = 2;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/u, ROW = /^[.#/ ]+$/u;
const KEYS: readonly string[] = ['id', 'tileX', 'tileY', 'height', 'rows', 'ends', 'bears'], END_KEYS: readonly string[] = ['tileX', 'tileY', 'side', 'way'];
export const DECK_STEP: Readonly<Record<DeckSide, readonly [number, number]>> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const whole = (value: unknown, from: number, to: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= from && value <= to;
/** What a deck has on this tile: `.`, `#` or a space. */
export const deckCharAt = (deck: Pick<MapDeck, 'tileX' | 'tileY' | 'rows'>, tileX: number, tileY: number): string => deck.rows[tileY - deck.tileY]?.[tileX - deck.tileX] ?? ' ';
/** Whether one walks there: the floor, or a step up to it. */
export const deckWalkable = (char: string | undefined): boolean => char === '.' || char === '/';
/** The tile outside an end. */
export const deckEndOutside = ({ tileX, tileY, side }: Pick<DeckEnd, 'tileX' | 'tileY' | 'side'>): { readonly tileX: number; readonly tileY: number } => ({ tileX: tileX + DECK_STEP[side][0], tileY: tileY + DECK_STEP[side][1] });

/** Why this is no deck, or null. */
export function deckError(value: unknown, width: number, height: number): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'shape';
  const deck = value as MapDeck;
  if (Object.keys(deck).some(key => !KEYS.includes(key)) || typeof deck.id !== 'string' || !ID.test(deck.id)) return 'id';
  if (!whole(deck.height, -64, 64)) return 'height';
  if (deck.bears !== undefined && deck.bears !== 'foot' && deck.bears !== 'horse') return 'bears';
  const { rows, ends } = deck;
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > DECK_SIZE_MAX || !rows.every(row => typeof row === 'string' && ROW.test(row) && row.length === rows[0]!.length) || rows[0]!.length > DECK_SIZE_MAX) return 'rows';
  // One set of tiles has one form, so that equal decks compare equal.
  if ([rows[0]!, rows.at(-1)!].some(row => row.trim() === '') || rows.every(row => row.startsWith(' ')) || rows.every(row => row.endsWith(' '))) return 'rows';
  if (!whole(deck.tileX, 0, width - rows[0]!.length) || !whole(deck.tileY, 0, height - rows.length)) return 'outside';
  // A deck without a way onto it is a deck half drawn: nobody gets up, and the check of the map says so (`deckFaults`).
  if (!Array.isArray(ends)) return 'end';
  const seen = new Set<string>();
  for (const end of ends as readonly unknown[]) {
    if (typeof end !== 'object' || end === null || Object.keys(end).some(key => !END_KEYS.includes(key))) return 'end';
    const { tileX, tileY, side, way } = end as DeckEnd;
    if (!whole(tileX, 0, width - 1) || !whole(tileY, 0, height - 1) || !DECK_SIDES.includes(side) || !DECK_WAYS.includes(way) || !deckWalkable(deckCharAt(deck, tileX, tileY))) return 'end';
    const outside = deckEndOutside({ tileX, tileY, side }), name = `${tileX},${tileY},${side}`;
    if (seen.has(name) || (way === 'door' ? deckWalkable(deckCharAt(deck, outside.tileX, outside.tileY)) : deckCharAt(deck, outside.tileX, outside.tileY) !== ' ' || outside.tileX < 0 || outside.tileY < 0 || outside.tileX >= width || outside.tileY >= height)) return 'end';
    seen.add(name);
  }
  return null;
}

/** Every deck of a map in its one form: sorted, and no two over the same tile. */
export function parseMapDecks(value: unknown, width: number, height: number): readonly MapDeck[] {
  if (!Array.isArray(value) || value.length > DECKS_MAX) throw new TypeError('Map decks are invalid');
  const taken = new Set<number>(), ids = new Set<string>();
  for (const deck of value as readonly MapDeck[]) {
    const error = deckError(deck, width, height);
    if (error !== null) throw new TypeError(`Map deck is invalid: ${error}`);
    if (ids.has(deck.id)) throw new TypeError('Map deck is invalid: id');
    ids.add(deck.id);
    for (const { tileX, tileY } of deckTiles(deck)) { const key = deckTileKey(tileX, tileY); if (taken.has(key)) throw new TypeError('Map deck is invalid: overlap'); taken.add(key); }
  }
  return (value as readonly MapDeck[]).map(({ id, tileX, tileY, height: floor, rows, ends, bears }) => ({ id, tileX, tileY, height: floor, rows: [...rows],
    ends: ends.map(end => ({ tileX: end.tileX, tileY: end.tileY, side: end.side, way: end.way })).sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX || DECK_SIDES.indexOf(a.side) - DECK_SIDES.indexOf(b.side)), ...(bears === undefined ? {} : { bears }) }))
    .sort((a, b) => a.id < b.id ? -1 : 1);
}

export interface DeckTile { readonly tileX: number; readonly tileY: number; readonly floor: boolean; /** A step of a stair; one walks there as well. */ readonly step?: true }
export function* deckTiles(deck: Pick<MapDeck, 'tileX' | 'tileY' | 'rows'>): Generator<DeckTile> {
  for (const [down, row] of deck.rows.entries()) for (let across = 0; across < row.length; across += 1) if (row[across] !== ' ') yield { tileX: deck.tileX + across, tileY: deck.tileY + down, floor: deckWalkable(row[across]), ...(row[across] === '/' ? { step: true } : {}) };
}

export const deckTileKey = (tileX: number, tileY: number): number => tileY * 65_536 + tileX;

/** A stair of a deck: its tiles from the end up to the floor, and the height of the ground it has to begin at. */
export interface DeckStair { readonly end: DeckEnd; readonly tiles: readonly { readonly tileX: number; readonly tileY: number }[]; readonly from: number }
export const deckStairs = (deck: MapDeck): readonly DeckStair[] => deck.ends.flatMap(end => {
  const tiles: { tileX: number; tileY: number }[] = [], [dx, dy] = DECK_STEP[end.side];
  for (let { tileX, tileY } = end; end.way === 'stairs' && deckCharAt(deck, tileX, tileY) === '/'; tileX -= dx, tileY -= dy) tiles.push({ tileX, tileY });
  return tiles.length === 0 ? [] : [{ end, tiles, from: deck.height - tiles.length }];
});

const NONE: readonly MapDeck[] = [];
/** The decks a published map carries; the same list for the same manifest. */
export function worldChunkMapDecks(manifest: Pick<WorldChunkManifest, 'metadata'>): readonly MapDeck[] {
  const document = manifest.metadata['document'];
  const decks = document !== null && typeof document === 'object' && !Array.isArray(document) ? (document as Readonly<Record<string, unknown>>)['decks'] : undefined;
  return Array.isArray(decks) ? decks as unknown as readonly MapDeck[] : NONE;
}

/** The tiles below decks that hang too low for anybody on the ground, by their place in the arrays of the map. */
export function groundClosedByDecks(decks: readonly MapDeck[] | undefined, elevations: ArrayLike<number>, width: number): ReadonlySet<number> {
  const closed = new Set<number>();
  for (const deck of decks ?? []) for (const { tileX, tileY } of deckTiles(deck)) { const index = tileY * width + tileX; if (deck.height - (elevations[index] ?? 0) < DECK_HEADROOM) closed.add(index); }
  return closed;
}

/** Whether a thing of the map stands on a deck and not below it. It blocks nobody below; a wall on the deck is a `#` of the deck. */
export function standsOnDeck(decks: readonly MapDeck[] | undefined, { tileX, tileY, elevation }: { readonly tileX: number; readonly tileY: number; readonly elevation: number }): boolean {
  return decks !== undefined && decks.some(deck => deck.height === elevation && deckCharAt(deck, Math.floor(tileX), Math.floor(tileY)) !== ' ');
}
