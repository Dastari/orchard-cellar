import { TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';

/**
 * The body of a foe larger than a person. Its ground point is the middle of its feet, and a sword that touches a foot has
 * touched it: without this one would have to stand between its legs. An arrow comes down on the body as it is seen.
 */
export interface FoeBody {
  /** From side to side, where it stands. */
  readonly wideTiles: number;
  /** From its feet up, for what is shot at it. */
  readonly highTiles: number;
}
export const FOE_BODY_LIMITS = { wideTiles: 6, highTiles: 10 } as const;
/** Feet are seen from above and a little from the front: they are half as deep as they are wide. */
const DEPTH = 0.5;

/** The point of its feet that is nearest to somebody; the middle of a foe without a body of its own. */
export function nearestOfFoe(body: FoeBody | undefined, at: Vec2Fixed, from: Vec2Fixed): Vec2Fixed {
  if (body === undefined) return { x: at.x, y: at.y };
  const across = body.wideTiles * TILE_SIZE_FIXED / 2, deep = across * DEPTH, dx = from.x - at.x, dy = from.y - at.y, share = Math.hypot(dx / across, dy / deep);
  return share <= 1 ? { x: from.x, y: from.y } : { x: Math.round(at.x + dx / share), y: Math.round(at.y + dy / share) };
}
/** Where an arrow that comes down hits it. */
export function foeTargetBox(body: FoeBody, at: Vec2Fixed): { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } {
  const across = Math.round(body.wideTiles * TILE_SIZE_FIXED / 2);
  return { left: at.x - across, right: at.x + across, top: at.y - Math.round(body.highTiles * TILE_SIZE_FIXED), bottom: at.y + Math.round(across * DEPTH) };
}
