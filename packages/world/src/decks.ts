/** What the world adds to the walkable decks of the maps (`packages/sim/src/deck.ts`, wiki: Architecture/Decks): the level that a row keeps. */
import { arrivesUp, combatSegmentObstructed, deckAt, footTile, sameLevel, standsUp, stepped, TILE_SIZE_FIXED, type CollisionMap, type Standing, type Vec2Fixed } from '@orchard/sim';

/** The ground of a space without what stands on it, or nothing: what the level of somebody is read from. */
type Ground = CollisionMap | null | undefined;

/** Where a step, a throw or a leap ends, with the level for the row. Off a deck the mark is always gone. */
export function arrived(from: Standing, { x, y }: Vec2Fixed, map: CollisionMap): Vec2Fixed & { readonly deck: boolean } {
  const { deck } = map.decks === undefined ? { deck: false } : stepped<Standing>(from, { x, y }, map);
  return { x, y, deck: deck === true };
}
/** Whether whoever is set down at this place comes out onto a deck, through a door that leads there. */
export const setDownUp = (at: Vec2Fixed, ground: Ground): boolean => ground?.decks !== undefined && arrivesUp(at, ground);
/** Whether a deck lies between two of whom one is above it and the other below. */
export const deckParts = (a: Standing, b: Standing, ground: Ground): boolean => ground?.decks !== undefined && !sameLevel(a, b, ground);
/** The level for the row of something that somebody lets go of where they stand. */
export const levelOf = (at: Standing, ground: Ground): boolean => ground?.decks !== undefined && standsUp(at, at.deck, ground);
/** A place in a fight whose height is known: on the deck when that has this height and the ground below has another. */
export function atHeight(at: Vec2Fixed, height: number, map: CollisionMap): Standing {
  if (map.decks === undefined) return at;
  const [x, y] = footTile(at), ground = map.elevations?.[(y - (map.originY ?? 0)) * map.width + x - (map.originX ?? 0)] ?? 0;
  return { x: at.x, y: at.y, deck: deckAt(map, x, y)?.height === height && ground !== height };
}
/** The height at which somebody stands: that of the deck they are on, or of the ground. In a boat it is the water, also below a bridge. */
export function heightAt(at: Standing, map: CollisionMap): number {
  if (at.afloat !== true && map.decks !== undefined && standsUp(at, at.deck, map)) return deckAt(map, ...footTile(at))!.height;
  const x = Math.floor(at.x / TILE_SIZE_FIXED), y = Math.floor(at.y / TILE_SIZE_FIXED);
  return x < 0 || y < 0 || x >= map.width || y >= map.height ? -32768 : map.elevations?.[y * map.width + x] ?? 0;
}
/** Whether an axe reaches this place of a hull. A bridge lies between a boat below it and whoever stands on it. `line`: the map for what goes over water. */
export const reachesHull = (from: Standing, { x, y }: Vec2Fixed, map: CollisionMap, line: CollisionMap): boolean => {
  const hull: Standing = { x, y, afloat: true };
  return heightAt(from, map) === heightAt(hull, map) && !combatSegmentObstructed(from, hull, line);
};
