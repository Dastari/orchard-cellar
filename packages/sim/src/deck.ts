/** One walkable deck above the ground (wiki: Architecture/Decks): people pass over and under the same spot.
 *
 * A mover on the ground meets the map as it always was; a mover on a deck meets the same map with the deck laid over it (`collisionOnLevel`), so
 * that every rule that asks the map works on both levels. Which of the two holds is one yes or no for each mover (`deck`). It means something only on
 * a tile with a deck, and it changes only at an end: stepping over one from the ground leads up, leaving the deck leads down. Where the ground below is
 * closed to somebody there is only the deck, so nobody needs the mark there: whoever is set down on a bridge over a river stands on the bridge. */
import { collisionTileIsBlocked, PLAYER_HITBOX_FOOT_OFFSET, playerHitboxBounds } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';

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
  /** One text for each row of tiles: `.` floor, `#` wall or parapet, space for no deck. */
  readonly rows: readonly string[];
  readonly ends: readonly DeckEnd[];
  /** The heaviest that may go over it: people on foot, or riders as well. Left out, carts too. */
  readonly bears?: 'foot' | 'horse';
}

export const DECKS_MAX = 128, DECK_SIZE_MAX = 64;
/** Steps between ground and deck that people, horses and carts need to pass below. */
export const DECK_HEADROOM = 2;
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/u, ROW = /^[.# ]+$/u;
const KEYS: readonly string[] = ['id', 'tileX', 'tileY', 'height', 'rows', 'ends', 'bears'], END_KEYS: readonly string[] = ['tileX', 'tileY', 'side', 'way'];
const STEP: Readonly<Record<DeckSide, readonly [number, number]>> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
const whole = (value: unknown, from: number, to: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= from && value <= to;
const charAt = (deck: Pick<MapDeck, 'tileX' | 'tileY' | 'rows'>, tileX: number, tileY: number): string => deck.rows[tileY - deck.tileY]?.[tileX - deck.tileX] ?? ' ';
/** The tile outside an end. */
export const deckEndOutside = ({ tileX, tileY, side }: Pick<DeckEnd, 'tileX' | 'tileY' | 'side'>): { readonly tileX: number; readonly tileY: number } => ({ tileX: tileX + STEP[side][0], tileY: tileY + STEP[side][1] });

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
  if (!Array.isArray(ends) || ends.length === 0) return 'no_end';
  const seen = new Set<string>();
  for (const end of ends as readonly unknown[]) {
    if (typeof end !== 'object' || end === null || Object.keys(end).some(key => !END_KEYS.includes(key))) return 'end';
    const { tileX, tileY, side, way } = end as DeckEnd;
    if (!whole(tileX, 0, width - 1) || !whole(tileY, 0, height - 1) || !DECK_SIDES.includes(side) || !DECK_WAYS.includes(way) || charAt(deck, tileX, tileY) !== '.') return 'end';
    const outside = deckEndOutside({ tileX, tileY, side }), name = `${tileX},${tileY},${side}`;
    if (seen.has(name) || (way === 'door' ? charAt(deck, outside.tileX, outside.tileY) === '.' : charAt(deck, outside.tileX, outside.tileY) !== ' ' || outside.tileX < 0 || outside.tileY < 0 || outside.tileX >= width || outside.tileY >= height)) return 'end';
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
    for (const { tileX, tileY } of deckTiles(deck)) { const key = tileKey(tileX, tileY); if (taken.has(key)) throw new TypeError('Map deck is invalid: overlap'); taken.add(key); }
  }
  return (value as readonly MapDeck[]).map(({ id, tileX, tileY, height: floor, rows, ends, bears }) => ({ id, tileX, tileY, height: floor, rows: [...rows],
    ends: ends.map(end => ({ tileX: end.tileX, tileY: end.tileY, side: end.side, way: end.way })).sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX || DECK_SIDES.indexOf(a.side) - DECK_SIDES.indexOf(b.side)), ...(bears === undefined ? {} : { bears }) }))
    .sort((a, b) => a.id < b.id ? -1 : 1);
}

export interface DeckTile { readonly tileX: number; readonly tileY: number; readonly floor: boolean }
export function* deckTiles(deck: Pick<MapDeck, 'tileX' | 'tileY' | 'rows'>): Generator<DeckTile> {
  for (const [down, row] of deck.rows.entries()) for (let across = 0; across < row.length; across += 1) if (row[across] !== ' ') yield { tileX: deck.tileX + across, tileY: deck.tileY + down, floor: row[across] === '.' };
}

const tileKey = (tileX: number, tileY: number): number => tileY * 65_536 + tileX;
const endKey = (tileX: number, tileY: number, side: number): number => tileKey(tileX, tileY) * 4 + side;

/** The decks of a map, by tile. */
export interface DeckLayer {
  readonly decks: readonly MapDeck[];
  readonly tiles: ReadonlyMap<number, { readonly deck: MapDeck; readonly floor: boolean }>;
  /** Edges between deck and ground one may step over. */
  readonly ends: ReadonlySet<number>;
  /** The tiles on the ground before the ends. */
  readonly outer: ReadonlySet<number>;
  /** Where a door leads out onto a deck. */
  readonly doors: ReadonlySet<number>;
  readonly rails: readonly CollisionObstacle[];
}
const layers = new WeakMap<readonly MapDeck[], DeckLayer>();
/** The layer for a list of decks, or undefined when there is none: a map without a deck has no trace of one. */
export function deckLayer(decks: readonly MapDeck[] | undefined): DeckLayer | undefined {
  if (decks === undefined || decks.length === 0) return undefined;
  let layer = layers.get(decks);
  if (layer === undefined) layers.set(decks, layer = makeLayer(decks));
  return layer;
}
function makeLayer(decks: readonly MapDeck[]): DeckLayer {
  const tiles = new Map<number, { deck: MapDeck; floor: boolean }>(), ends = new Set<number>(), outer = new Set<number>(), doors = new Set<number>(), rails: CollisionObstacle[] = [];
  for (const deck of decks) {
    for (const { tileX, tileY, floor } of deckTiles(deck)) tiles.set(tileKey(tileX, tileY), { deck, floor });
    for (const end of deck.ends) if (end.way === 'door') doors.add(tileKey(end.tileX, end.tileY)); else { const out = deckEndOutside(end); ends.add(endKey(end.tileX, end.tileY, DECK_SIDES.indexOf(end.side))); outer.add(tileKey(out.tileX, out.tileY)); }
  }
  // A thin rail just outside every open edge. Beside a wall the wall stops people.
  for (const deck of decks) for (const { tileX, tileY, floor } of deckTiles(deck)) if (floor) for (const [side, name] of DECK_SIDES.entries()) {
    const [dx, dy] = STEP[name];
    if (charAt(deck, tileX + dx, tileY + dy) !== ' ' || ends.has(endKey(tileX, tileY, side))) continue;
    const left = tileX * TILE_SIZE_FIXED, top = tileY * TILE_SIZE_FIXED, right = left + TILE_SIZE_FIXED - 1, bottom = top + TILE_SIZE_FIXED - 1, thin = FIXED_UNITS_PER_PIXEL;
    rails.push(name === 'n' ? { left, right, top: top - thin, bottom: top - 1, low: true } : name === 's' ? { left, right, top: bottom + 1, bottom: bottom + thin, low: true }
      : name === 'w' ? { left: left - thin, right: left - 1, top, bottom, low: true } : { left: right + 1, right: right + thin, top, bottom, low: true });
  }
  return { decks, tiles, ends, outer, doors, rails };
}

/** The tile somebody stands on. */
const footTile = ({ x, y }: Vec2Fixed): readonly [number, number] => [Math.floor(x / TILE_SIZE_FIXED), Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED)];
type WithDecks = Pick<CollisionMap, 'decks'>;
export const deckAt = ({ decks }: WithDecks, tileX: number, tileY: number): MapDeck | undefined => decks?.tiles.get(tileKey(tileX, tileY))?.deck;
/** Whether one may step between these two tiles because an end of a deck lies between them. */
export function deckEndBetween(layer: DeckLayer, ax: number, ay: number, bx: number, by: number): boolean {
  const side = DECK_SIDES.findIndex(name => STEP[name][0] === bx - ax && STEP[name][1] === by - ay);
  return side >= 0 && (layer.ends.has(endKey(ax, ay, side)) || layer.ends.has(endKey(bx, by, (side + 2) % 4)));
}

/** Whether somebody stands on a deck: on a tile that has one, and marked so, or where the ground below is closed to them. `map` is the ground as
 * this mover meets it: a river is closed to people on foot and open to a boat. */
export function standsUp(position: Vec2Fixed, deck: boolean | undefined, map: Pick<CollisionMap, 'decks' | 'onDeck' | 'blocked' | 'width' | 'height' | 'originX' | 'originY'>): boolean {
  if (map.decks === undefined) return false;
  const [tileX, tileY] = footTile(position), tile = map.decks.tiles.get(tileKey(tileX, tileY));
  return tile !== undefined && (deck === true || map.onDeck === true || (tile.floor && collisionTileIsBlocked(map, tileX, tileY)));
}
/** Whether somebody who comes out of a door at this place comes out onto a deck. */
export const arrivesUp = (position: Vec2Fixed, { decks }: WithDecks): boolean => decks !== undefined && decks.doors.has(tileKey(...footTile(position)));

/** The level after a step. */
export function deckAfterStep(from: Vec2Fixed, to: Vec2Fixed, up: boolean, { decks }: WithDecks): boolean {
  if (decks === undefined) return false;
  const [x, y] = footTile(to);
  if (!decks.tiles.has(tileKey(x, y))) return false;
  if (up) return true;
  const [fromX, fromY] = footTile(from);
  return !decks.tiles.has(tileKey(fromX, fromY)) && deckEndBetween(decks, fromX, fromY, x, y);
}

/** False only for two of whom one stands on a deck and the other right below that deck. */
export function sameLevel(a: Vec2Fixed & { readonly deck?: boolean }, b: Vec2Fixed & { readonly deck?: boolean }, map: CollisionMap): boolean {
  if (map.decks === undefined) return true;
  const up = standsUp(a, a.deck, map);
  if (up === standsUp(b, b.deck, map)) return true;
  const over = deckAt(map, ...footTile(a));
  return over === undefined || over !== deckAt(map, ...footTile(b));
}

const views = new WeakMap<CollisionMap, CollisionMap>();
interface Laid { readonly decks: DeckLayer; readonly elevations: CollisionMap['elevations']; readonly blocked: Uint8Array; readonly heights: Int16Array }
/** By the cells of the map below: things on the ground change every moment, the ground does not. */
const laid = new WeakMap<Uint8Array, Laid>();
function laidOver(map: CollisionMap, decks: DeckLayer): Laid {
  const known = laid.get(map.blocked);
  if (known !== undefined && known.decks === decks && known.elevations === map.elevations) return known;
  const blocked = map.blocked.slice(), heights = map.elevations === undefined ? new Int16Array(blocked.length) : Int16Array.from(map.elevations);
  for (const deck of decks.decks) for (const { tileX, tileY, floor } of deckTiles(deck)) {
    const x = tileX - (map.originX ?? 0), y = tileY - (map.originY ?? 0);
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
    blocked[y * map.width + x] = floor ? 0 : 1; heights[y * map.width + x] = deck.height;
  }
  const next = { decks, elevations: map.elevations, blocked, heights };
  laid.set(map.blocked, next);
  return next;
}

/** The map as somebody on this level meets it. The very same object on the ground, and wherever there is no deck. */
export function collisionOnLevel(map: CollisionMap, up: boolean): CollisionMap {
  const { decks } = map;
  if (!up || decks === undefined || map.onDeck === true) return map;
  const known = views.get(map);
  if (known !== undefined) return known;
  const { blocked, heights } = laidOver(map, decks);
  const below = ({ left, right, top, bottom }: CollisionObstacle): boolean => decks.tiles.has(tileKey(Math.floor((left + right) / 2 / TILE_SIZE_FIXED), Math.floor((top + bottom) / 2 / TILE_SIZE_FIXED)));
  const view: CollisionMap = { ...map, onDeck: true, blocked, elevations: heights, obstacles: [...(map.obstacles ?? []).filter(box => !below(box)), ...decks.rails] };
  views.set(map, view);
  return view;
}

/** The view that judges a step. Whoever stands before an end already meets the deck: the foot box hangs over it before the foot does. */
export function collisionForStep(from: Vec2Fixed, to: Vec2Fixed, map: CollisionMap): CollisionMap {
  const { decks } = map;
  if (decks === undefined || map.onDeck === true) return map;
  const outer = (at: Vec2Fixed): boolean => decks.outer.has(tileKey(...footTile(at)));
  if (outer(from) || outer(to)) return collisionOnLevel(map, true);
  if (decks.tiles.has(tileKey(...footTile(from)))) return map;
  const { left, right, top, bottom } = playerHitboxBounds(from);
  for (const x of [left, right]) for (const y of [top, bottom]) if (decks.outer.has(tileKey(Math.floor(x / TILE_SIZE_FIXED), Math.floor(y / TILE_SIZE_FIXED)))) return collisionOnLevel(map, true);
  return map;
}
