/**
 * The climbing rope (wiki: Roadmap/Fewer Stairs on the Main Island): a hook in the edge of a wall and a rope down to its foot. Thrown from below it
 * goes as high as the arm is trained (`climbing-strength.ts`), let down from above it reaches eight steps. Everybody may climb it, and it hangs until its owner takes it back. Climbing itself is the same
 * push against the wall as with the skill (`climb.ts`): a rope only says how high the wall may be.
 */
import type { Standing } from './deck.js';
import { climbAhead, climbFacing, climbTile, findClimbDownLanding, findClimbUpLanding, isClimbDirection, type ClimbDirection } from './climb.js';
import { terrainPlaneAtPosition } from './movement.js';
import type { CollisionMap, Vec2Fixed } from './state.js';

export const CLIMBING_ROPE_ITEM = 'climbing_rope';
export const ROPE_STEPS_FROM_ABOVE = 8;
/** How many ropes of one player may hang at a time. The next one brings the oldest back into the bag. */
export const ropesAtOnce = (cliffClimberRank: number): number => cliffClimberRank > 0 ? 2 : 1;

/** Where a rope hangs: the last tile on top, and the way one climbs. The foot is the tile before it. */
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

/** Where the rope comes to hang if somebody lets it down or throws it up here, so many steps at most, or null where neither works. */
export function findRopePlace(from: Standing, facing: string, map: CollisionMap, thrownSteps: number): RopePlace | null {
  const [startX, startY] = climbTile(from), level = terrainPlaneAtPosition(from, map);
  for (const direction of looks(facing)) {
    const [dx, dy] = climbAhead(direction), down = findClimbDownLanding(from, direction, map);
    const to = down ?? findClimbUpLanding(from, direction, map, () => Math.min(thrownSteps, ROPE_STEPS_FROM_ABOVE));
    if (to === null) continue;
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

/** One reaches a rope from both ends: from its own tile there and from the tiles around it. */
export function reachesRope(from: Vec2Fixed, place: Omit<RopePlace, 'steps'>): boolean {
  const [x, y] = climbTile(from), foot = ropeFoot(place);
  return [place, foot].some(({ tileX, tileY }) => Math.max(Math.abs(x - tileX), Math.abs(y - tileY)) <= 1);
}
