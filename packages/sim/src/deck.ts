/** One walkable deck above the ground (wiki: Architecture/Decks): people pass over and under the same spot.
 *
 * A mover on the ground meets the map as it always was; a mover on a deck meets the same map with the deck laid over it (`collisionOnLevel`), so
 * that every rule that asks the map works on both levels. Which of the two holds is one yes or no for each mover (`deck`). It means something only on
 * a tile with a deck, and it changes only at an end: stepping over one from the ground leads up, leaving the deck leads down. Where the ground below is
 * closed to somebody there is only the deck, so nobody needs the mark there: whoever is set down on a bridge over a river stands on the bridge. */
import { collisionCellIndex, collisionTileIsBlocked, PLAYER_HITBOX_FOOT_OFFSET, playerHitboxBounds } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Vec2Fixed } from './state.js';
import { DECK_HEADROOM, DECK_SIDES, DECK_STEP, deckCharAt, deckEndOutside, deckStairs, deckTileKey, deckTiles, type DeckSide, type MapDeck } from './map-decks.js';
import { evenStairFlight, stairKey, type TerrainStairFlight, type TerrainTransitionDirection } from './terrain-elevation.js';

const endKey = (tileX: number, tileY: number, side: number): number => deckTileKey(tileX, tileY) * 4 + side;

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
  /** The stairs up to the floors, by the tiles of `terrainStairFlightAt`. */
  readonly flights: ReadonlyMap<number, TerrainStairFlight>;
}
/** The way up from an end is the way in. */
const INWARD: Readonly<Record<DeckSide, TerrainTransitionDirection>> = { s: 'up', n: 'down', e: 'left', w: 'right' };
const layers = new WeakMap<readonly MapDeck[], DeckLayer>();
/** The layer for a list of decks, or undefined when there is none: a map without a deck has no trace of one. */
export function deckLayer(decks: readonly MapDeck[] | undefined): DeckLayer | undefined {
  if (decks === undefined || decks.length === 0) return undefined;
  let layer = layers.get(decks);
  if (layer === undefined) layers.set(decks, layer = makeLayer(decks));
  return layer;
}
function makeLayer(decks: readonly MapDeck[]): DeckLayer {
  const tiles = new Map<number, { deck: MapDeck; floor: boolean }>(), ends = new Set<number>(), outer = new Set<number>(), doors = new Set<number>(), rails: CollisionObstacle[] = [], flights = new Map<number, TerrainStairFlight>();
  for (const deck of decks) {
    for (const { tileX, tileY, floor } of deckTiles(deck)) tiles.set(deckTileKey(tileX, tileY), { deck, floor });
    for (const end of deck.ends) if (end.way === 'door') doors.add(deckTileKey(end.tileX, end.tileY)); else { const out = deckEndOutside(end); ends.add(endKey(end.tileX, end.tileY, DECK_SIDES.indexOf(end.side))); outer.add(deckTileKey(out.tileX, out.tileY)); }
    for (const { end, tiles: steps } of deckStairs(deck)) { const flight = evenStairFlight(end, INWARD[end.side], steps.length, deck.height); for (const { tileX, tileY } of steps) flights.set(stairKey(tileX, tileY), flight); }
  }
  // A thin rail just outside every open edge. Beside a wall the wall stops people. A stair is entered at its head and at its foot, so between it and the
  // floor beside it a rail stands on the floor; the open edge in line with that one has its rail on the floor too, or people would catch on its end.
  for (const deck of decks) {
    const char = (x: number, y: number) => deckCharAt(deck, x, y), across = (x: number, y: number, dx: number) => { const way = flights.get(stairKey(x, y))?.direction; return way !== undefined && (way === 'up' || way === 'down') === (dx !== 0); };
    const besideStair = (x: number, y: number, dx: number, dy: number) => char(x, y) === '.' && char(x + dx, y + dy) === '/' && across(x + dx, y + dy, dx);
    const inLine = (x: number, y: number, dx: number, dy: number) => [1, -1].some(way => { let i = way; while (char(x + dy * i, y + dx * i) === '.' && char(x + dy * i + dx, y + dx * i + dy) === ' ') i += way; return besideStair(x + dy * i, y + dx * i, dx, dy); });
    for (const { tileX, tileY, floor } of deckTiles(deck)) if (floor) for (const [side, name] of DECK_SIDES.entries()) {
      const [dx, dy] = DECK_STEP[name], beside = besideStair(tileX, tileY, dx, dy);
      if (!beside && char(tileX + dx, tileY + dy) !== ' ' || ends.has(endKey(tileX, tileY, side))) continue;
      const thin = FIXED_UNITS_PER_PIXEL, back = beside || inLine(tileX, tileY, dx, dy) ? thin : 0, left = tileX * TILE_SIZE_FIXED, top = tileY * TILE_SIZE_FIXED, right = left + TILE_SIZE_FIXED - 1, bottom = top + TILE_SIZE_FIXED - 1;
      rails.push(name === 'n' ? { left, right, top: top - thin + back, bottom: top - 1 + back, low: true } : name === 's' ? { left, right, top: bottom + 1 - back, bottom: bottom + thin - back, low: true }
        : name === 'w' ? { left: left - thin + back, right: left - 1 + back, top, bottom, low: true } : { left: right + 1 - back, right: right + thin - back, top, bottom, low: true });
    }
  }
  return { decks, tiles, ends, outer, doors, rails, flights };
}

/** What the decks of a map add to its collision: the ground has them, and the water knows them as something overhead. */
export const decksOver = (medium: 'ground' | 'water', decks: readonly MapDeck[]): Pick<CollisionMap, 'decks' | 'overhead'> => {
  const layer = deckLayer(decks); return layer === undefined ? {} : medium === 'ground' ? { decks: layer } : { overhead: layer };
};

/** A place and, where a deck hangs over open ground, whether it is meant up there. Whoever is `afloat` in a boat is never on a deck, though the river is
 * closed to all others below it. */
export type Standing = Vec2Fixed & { readonly deck?: boolean; readonly afloat?: boolean };
/** The tile somebody stands on. */
export const footTile = ({ x, y }: Vec2Fixed): readonly [number, number] => [Math.floor(x / TILE_SIZE_FIXED), Math.floor((y - PLAYER_HITBOX_FOOT_OFFSET - 1) / TILE_SIZE_FIXED)];
type WithDecks = Pick<CollisionMap, 'decks'>;
export const deckAt = ({ decks }: WithDecks, tileX: number, tileY: number): MapDeck | undefined => decks?.tiles.get(deckTileKey(tileX, tileY))?.deck;
/** Whether one may step between these two tiles because an end of a deck lies between them. */
export function deckEndBetween(layer: DeckLayer, ax: number, ay: number, bx: number, by: number): boolean {
  const side = DECK_SIDES.findIndex(name => DECK_STEP[name][0] === bx - ax && DECK_STEP[name][1] === by - ay);
  return side >= 0 && (layer.ends.has(endKey(ax, ay, side)) || layer.ends.has(endKey(bx, by, (side + 2) % 4)));
}

/** Whether somebody stands on a deck: on a tile that has one, and marked so, or where the ground below is closed to them. `map` is the ground as
 * this mover meets it: a river is closed to people on foot and open to a boat. */
export function standsUp(position: Vec2Fixed, deck: boolean | undefined, map: Pick<CollisionMap, 'decks' | 'onDeck' | 'blocked' | 'footing' | 'width' | 'height' | 'originX' | 'originY'>): boolean {
  if (map.decks === undefined) return false;
  const [tileX, tileY] = footTile(position), tile = map.decks.tiles.get(deckTileKey(tileX, tileY));
  return tile !== undefined && (deck === true || map.onDeck === true || (tile.floor && (map.footing === undefined ? collisionTileIsBlocked(map, tileX, tileY) : map.footing[collisionCellIndex(map, tileX, tileY)] !== 0)));
}
/** Whether somebody stands above the streets, on a deck one gets onto only by a stair, a ladder or a door: a wall. A bridge that begins at its banks is a
 * piece of the street, however far below it the river runs. */
export function aboveStreets(one: Standing, map: Parameters<typeof standsUp>[2]): boolean {
  return standsUp(one, one.deck, map) && !map.decks!.tiles.get(deckTileKey(...footTile(one)))!.deck.ends.some(({ way }) => way === 'level');
}
/** What somebody walks on, for all that asks whether it is a road (the pace of a cart, the skill of a pathfinder): a deck is paved, whatever lies below it. */
export const biomeWalked = (below: string | null | undefined, { position, deck }: { readonly position: Vec2Fixed; readonly deck?: boolean }, map: Parameters<typeof standsUp>[2]): string | null | undefined =>
  standsUp(position, deck, map) ? 'paving' : below;
/** Whether somebody who comes out of a door at this place comes out onto a deck. */
export const arrivesUp = (position: Vec2Fixed, { decks }: WithDecks): boolean => decks !== undefined && decks.doors.has(deckTileKey(...footTile(position)));

/** The level after a step. */
export function deckAfterStep(from: Vec2Fixed, to: Vec2Fixed, up: boolean, { decks }: WithDecks): boolean {
  if (decks === undefined) return false;
  const [x, y] = footTile(to);
  if (!decks.tiles.has(deckTileKey(x, y))) return false;
  if (up) return true;
  const [fromX, fromY] = footTile(from);
  return !decks.tiles.has(deckTileKey(fromX, fromY)) && deckEndBetween(decks, fromX, fromY, x, y);
}

const isUp = (one: Standing, map: CollisionMap): boolean => one.afloat !== true && standsUp(one, one.deck, map);
/** False only for two of whom one stands on a deck and the other right below that deck. */
export function sameLevel(a: Standing, b: Standing, map: CollisionMap): boolean {
  if (map.decks === undefined) return true;
  if (isUp(a, map) === isUp(b, map)) return true;
  const over = deckAt(map, ...footTile(a));
  return over === undefined || over !== deckAt(map, ...footTile(b));
}

/** The one place that says whether a blow, a spell or a shot passes from one level of a deck to the other. It does not (wiki: Decisions/World-D8); what
 * whoever stands higher may do one day (reach, damage, cover of the parapet) goes in here. */
export const hitPasses = (fromUp: boolean, toUp: boolean): boolean => fromUp === toUp;

/** The map between two people, or null when a deck lies between them. From a deck one looks and shoots over the ground beyond as from a hill. */
export function mapBetween(a: Standing, b: Standing, map: CollisionMap): CollisionMap | null {
  if (map.decks === undefined) return map;
  const from = isUp(a, map), to = isUp(b, map);
  return !sameLevel(a, b, map) && !hitPasses(from, to) ? null : collisionOnLevel(map, from || to);
}
/** Whether something in flight is at the height of a deck after this step. What was shot up there stays so, and nothing flies below a deck that is
 * no higher than a step: a bridge between its banks. */
export function fliesUp(to: Vec2Fixed, up: boolean, map: CollisionMap): boolean {
  if (map.decks === undefined || up) return map.decks !== undefined;
  const x = Math.floor(to.x / TILE_SIZE_FIXED), y = Math.floor(to.y / TILE_SIZE_FIXED), deck = deckAt(map, x, y);
  return deck !== undefined && deck.height - (map.elevations?.[collisionCellIndex(map, x, y)] ?? 0) < DECK_HEADROOM;
}
/** Whether something in flight at this height meets whoever stands there: below a deck, or on it. */
export const flightMeets = (up: boolean, target: Standing, map: CollisionMap): boolean =>
  map.decks === undefined || deckAt(map, ...footTile(target)) === undefined || hitPasses(up, isUp(target, map));

/** Whether the deck on this tile is too weak for who comes. */
export const deckTooWeak = ({ decks, weight }: Pick<CollisionMap, 'decks' | 'weight'>, at: Vec2Fixed): boolean => {
  const bears = weight === undefined ? undefined : decks?.tiles.get(deckTileKey(...footTile(at)))?.deck.bears;
  return bears === 'foot' || (bears === 'horse' && weight === 'cart');
};

/** The map without its decks, for whoever is always below. */
export function belowDecks(map: CollisionMap): CollisionMap {
  if (map.decks === undefined && map.overhead === undefined) return map;
  const bare = { ...map };
  delete (bare as { decks?: DeckLayer }).decks; delete (bare as { overhead?: DeckLayer }).overhead;
  return bare;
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
  const below = ({ left, right, top, bottom }: CollisionObstacle): boolean => decks.tiles.has(deckTileKey(Math.floor((left + right) / 2 / TILE_SIZE_FIXED), Math.floor((top + bottom) / 2 / TILE_SIZE_FIXED)));
  const view: CollisionMap = { ...map, onDeck: true, blocked, elevations: heights, obstacles: [...(map.obstacles ?? []).filter(box => !below(box)), ...decks.rails] };
  views.set(map, view);
  return view;
}

/** The view that judges a step, or a place when both are the same. Somebody on a deck has that deck under them; whoever stands before an end
 * already meets it, because the foot box hangs over it before the foot does. */
export function collisionForStep(from: Standing, to: Standing, map: CollisionMap): CollisionMap {
  const { decks } = map;
  if (decks === undefined || map.onDeck === true) return map;
  const key = deckTileKey(...footTile(from));
  if (decks.tiles.has(key)) return collisionOnLevel(map, standsUp(from, from.deck, map));
  if (decks.outer.has(key) || decks.outer.has(deckTileKey(...footTile(to)))) return collisionOnLevel(map, true);
  const { left, right, top, bottom } = playerHitboxBounds(from);
  for (const x of [left, right]) for (const y of [top, bottom]) if (decks.outer.has(deckTileKey(Math.floor(x / TILE_SIZE_FIXED), Math.floor(y / TILE_SIZE_FIXED)))) return collisionOnLevel(map, true);
  return map;
}
/** The map as somebody at this place meets it. */
export const collisionAt = (at: Standing, map: CollisionMap): CollisionMap => collisionForStep(at, at, map);

/** The place after a step that was allowed, with its level. */
export function stepped<P extends Standing>(from: Standing, to: P, map: CollisionMap): P {
  if (map.decks === undefined) return to;
  const up = deckAfterStep(from, to, standsUp(from, from.deck, map), map);
  return (to.deck ?? false) === up ? to : { ...to, deck: up };
}
