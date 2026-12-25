import { offset, type Plan } from '@orchard/sim/automation';

/** How high the deck of a belt bridge lies over the ground, and how long each ramp is, in world pixels. */
const DECK = 8, RAMP = 13.5, LENGTH = 48;

/** Where its drawing stands: below the middle of the free tile, one tile further down for the way from north to south. */
export function bridgePlace(p: Plan) {
  const { tileX, tileY } = offset(p, p.direction);
  return { middle: tileX * 16 + 8, bottom: tileY * 16 + 32 };
}
/** Where a piece of goods lies that has come `tiles` of the three tiles, its feet counted, in world pixels. */
export function bridgeGoods(p: Plan, tiles: number) {
  const far = Math.max(0, Math.min(LENGTH, tiles * 16)), height = DECK * Math.min(1, far / RAMP, (LENGTH - far) / RAMP);
  const next = offset(p, p.direction), across = next.tileX - p.tileX, along = next.tileY - p.tileY;
  return { x: p.tileX * 16 + 8 + across * (far - 8), y: p.tileY * 16 + 8 + along * (far - 8) - height };
}
