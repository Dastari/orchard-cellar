/**
 * The climbing rope (wiki: Roadmap/Fewer Stairs on the Main Island): a hook in the edge of a wall and a rope down to its foot. Thrown from below it
 * goes as high as the arm is trained (`climbing-strength.ts`), let down from above it reaches eight steps. Everybody may climb it, and it hangs until its owner takes it back. Climbing itself is the same
 * push against the wall as with the skill (`climb.ts`): a rope only says how high the wall may be.
 */
import { deckEndBetween, standsUp, type Standing } from './deck.js';
import { climbAhead, climbFacing, climbTile, findClimbDownLanding, findClimbUpLanding, isClimbDirection, type ClimbDirection } from './climb.js';
import { deckTileKey } from './map-decks.js';
import { collisionCellIndex, collisionTileIsBlocked, movementPositionAllowed, positionCollides, terrainPlaneAtPosition } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';

export const CLIMBING_ROPE_ITEM = 'climbing_rope';
export const ROPE_STEPS_FROM_ABOVE = 8;
/** How many ropes of one player may hang at a time. The next one brings the oldest back into the bag. */
export const ropesAtOnce = (cliffClimberRank: number): number => cliffClimberRank > 0 ? 2 : 1;

/** Where a rope hangs: the last tile on top (at a deck with a parapet the tile of the parapet), and the way one climbs. The foot is the tile before it. */
export interface RopePlace { readonly tileX: number; readonly tileY: number; readonly direction: ClimbDirection; readonly steps: number }

/** The tile at the foot of a rope. */
export function ropeFoot({ tileX, tileY, direction }: Omit<RopePlace, 'steps'>): { readonly tileX: number; readonly tileY: number } {
  const [dx, dy] = climbAhead(direction);
  return { tileX: tileX - dx, tileY: tileY - dy };
}

/** The ways somebody looks. At a slant the wall above or below counts first. */
function looks(facing: string): readonly ClimbDirection[] {
  if (isClimbDirection(facing)) return [facing];
  const parts = /^(up|down)(Left|Right)$/u.exec(facing);
  return parts === null ? [] : [parts[1] as ClimbDirection, parts[2]!.toLowerCase() as ClimbDirection];
}

/** Why no rope goes over the edge of a deck here: nobody can stand below it (water, a wall, a closed tile), or it is higher than a rope is long. */
export type DeckRopeRefusal = 'ground' | 'high';
/** The edge of a deck right ahead (wiki: Decisions/World-D8), for whoever stands on it or on the ground before it: where a rope hangs there and where
 * it leads to. Where a parapet runs along the edge, one tile deep, the rope hangs from the parapet and one climbs over it. Null where there is no such edge. Nobody jumps from a deck, and nobody climbs one without a rope. */
export function deckRope(from: Standing, direction: string, map: CollisionMap): { readonly place: RopePlace; readonly to: Standing } | DeckRopeRefusal | null {
  const { decks, elevations } = map;
  if (decks === undefined || elevations === undefined || map.fixedTerrainPlane !== undefined || !isClimbDirection(direction)) return null;
  const [dx, dy] = climbAhead(direction), [x, y] = climbTile(from), up = standsUp(from, from.deck, map);
  const next = decks.tiles.get(deckTileKey(x + dx, y + dy)), over = next !== undefined && !next.floor ? 2 : 1, [endX, endY] = [x + dx * over, y + dy * over];
  const [topX, topY, footX, footY] = up ? [x, y, endX, endY] : [endX, endY, x, y];
  const top = decks.tiles.get(deckTileKey(topX, topY));
  if (top?.floor !== true || over === 2 && next?.deck !== top.deck || decks.tiles.has(deckTileKey(footX, footY)) || deckEndBetween(decks, topX, topY, footX, footY)) return null;
  const index = collisionCellIndex(map, footX, footY), steps = top.deck.height - (elevations[index] ?? 0);
  if (index < 0 || collisionTileIsBlocked(map, footX, footY)) return up ? 'ground' : null;
  if (steps < 1) return null;
  if (steps > ROPE_STEPS_FROM_ABOVE) return 'high';
  const climbs = up ? climbFacing(direction) : direction, [upX, upY] = climbAhead(climbs), place = { tileX: footX + upX, tileY: footY + upY, direction: climbs, steps };
  // The rope hangs straight, so one lands on the tile at its other end.
  for (const spotX of [from.x, x * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2]) for (let far = 2 * FIXED_UNITS_PER_PIXEL; far <= (over + 1) * TILE_SIZE_FIXED; far += 2 * FIXED_UNITS_PER_PIXEL) {
    const at: Standing = { x: (dx === 0 ? spotX : from.x) + dx * far, y: from.y + dy * far, ...(up ? {} : { deck: true }) }, [tileX, tileY] = climbTile(at);
    if (tileX === endX && tileY === endY && !positionCollides(at, map) && movementPositionAllowed(at, at, map)) return { place, to: at };
  }
  return 'ground';
}

/** Where the rope comes to hang if somebody lets it down or throws it up here, so many steps at most, or null where neither works. */
export function findRopePlace(from: Standing, facing: string, map: CollisionMap, thrownSteps: number): RopePlace | null {
  const [startX, startY] = climbTile(from), level = terrainPlaneAtPosition(from, map);
  for (const direction of looks(facing)) {
    const [dx, dy] = climbAhead(direction), down = findClimbDownLanding(from, direction, map);
    const to = down ?? findClimbUpLanding(from, direction, map, () => Math.min(thrownSteps, ROPE_STEPS_FROM_ABOVE));
    if (to === null) {
      const edge = deckRope(from, direction, map);
      if (edge !== null && typeof edge !== 'string' && (standsUp(from, from.deck, map) || edge.place.steps <= thrownSteps)) return edge.place;
      continue;
    }
    // The rope hangs straight: its other end is the next tile.
    const [endX, endY] = climbTile(to), steps = Math.abs(terrainPlaneAtPosition(to, map) - level);
    if (endX !== startX + dx || endY !== startY + dy || steps > ROPE_STEPS_FROM_ABOVE) continue;
    return down !== null ? { tileX: startX, tileY: startY, direction: climbFacing(direction), steps } : { tileX: endX, tileY: endY, direction, steps };
  }
  return null;
}

/** The place on top of the wall somebody pushes against: whoever climbs asks whether a rope hangs from there. */
export function ropeAhead(from: Vec2Fixed, direction: ClimbDirection): Omit<RopePlace, 'steps'> {
  const [x, y] = climbTile(from), [dx, dy] = climbAhead(direction);
  return { tileX: x + dx, tileY: y + dy, direction };
}

/** Why no rope can be let down from the edge of the deck somebody looks at, or null. */
export function deckRopeRefusal(from: Standing, facing: string, map: CollisionMap): DeckRopeRefusal | null {
  for (const direction of looks(facing)) { const edge = deckRope(from, direction, map); if (typeof edge === 'string') return edge; }
  return null;
}

/** One reaches a rope from both ends: from its own tile there and from the tiles around it. */
export function reachesRope(from: Vec2Fixed, place: Omit<RopePlace, 'steps'>): boolean {
  const [x, y] = climbTile(from), foot = ropeFoot(place);
  return [place, foot].some(({ tileX, tileY }) => Math.max(Math.abs(x - tileX), Math.abs(y - tileY)) <= 1);
}
