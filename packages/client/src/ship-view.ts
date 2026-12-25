import { SHIP_ART, SHIP_HEADINGS, drawShip, shipHeading, type SailSide, type ShipArt, type ShipPose } from '@orchard/engine/ship-art';
import { facingHeading, headingBetween, headingFacing, headingPicture, sailingShip, type Sailing } from '@orchard/sim/sailing';
import type { Hull } from '@orchard/engine/ship-water';
import { SHIP_DATA } from '@orchard/sim/sailing';
import { netOut } from '@orchard/sim/ship-parts';
import type { Direction } from '@orchard/sim';

export interface Boat { readonly id: bigint; readonly kind: string; readonly facing: string; readonly rider: unknown }
/** What the world says about a ship that has been sailed; `pilot` is empty while nobody sails it. */
export type SeenHelm = Pick<Sailing, 'heading' | 'throttle' | 'speed' | 'anchor'> & { readonly pilot?: unknown };
/** This close to a wind from right ahead or right behind, the sails stay on the side they are on. */
const NO_SIDE = 65_536 / 64;

/** How each ship in sight looks: from its helm, or from the way it faces for a ship that is moved the old way. */
export class ShipViews {
  private readonly sides = new Map<bigint, SailSide>();
  pose(boat: Boat, helm: SeenHelm | null, wind: number, old: { readonly facing: Direction; readonly moving: boolean }, load: ShipPose['load'], seconds: number,
    boatAboard: boolean = sailingShip(boat.kind)?.boat != null, light = 0): ShipPose {
    // The row stays behind when somebody moves the ship the old way.
    const sailed = helm !== null && (helm.pilot != null || (boat.rider == null && headingFacing(helm.heading) === boat.facing)) ? helm : null;
    const heading = sailed?.heading ?? facingHeading(old.facing), across = headingBetween(heading, wind);
    let side = this.sides.get(boat.id) ?? 'starboard';
    if (Math.abs(across) > NO_SIDE && Math.abs(across) < 32_768 - NO_SIDE) { side = across > 0 ? 'starboard' : 'port'; this.sides.set(boat.id, side); }
    return {
      heading: headingPicture(heading, 16), sails: (sailed?.throttle ?? (old.moving ? 2 : 0)) as ShipPose['sails'], side,
      anchor: sailed?.anchor ?? 'up', moving: sailed === null ? old.moving : sailed.speed !== 0, load, net: netOut(boat.kind, sailed), boat: boatAboard, ...(light > 0 ? { light } : {}), seconds,
    };
  }
}
/** Ships that have a drawing for all their headings. Rowing boats are drawn elsewhere. */
export const shipArtOf = (kind: string): ShipArt | null => sailingShip(kind) === null ? null : SHIP_ART[kind] ?? null;
const HULLS = new Map<string, Hull>(Object.entries(SHIP_ART).flatMap(([kind, { headings }]) => SHIP_DATA[kind] === undefined ? []
  : [[kind, { footprints: SHIP_HEADINGS.map((_, heading) => headings[heading]!.footprint), speed: SHIP_DATA[kind].speed }] as const]));
/** What the water needs to know of a ship. */
export const shipHullOf = (kind: string): Hull | null => HULLS.get(kind) ?? null;
/** The lantern at the stern hangs a little behind and above whoever steers. */
export function shipLight(art: ShipArt, pose: ShipPose, x: number, y: number) {
  if (pose.light === undefined) return null;
  const { helm: [helmX, helmY] } = shipHeading(art, pose.heading);
  return { worldX: x + helmX * 1.25, worldY: y + helmY * 1.25 - 10, receiverDirectionWorldY: y, radiusTiles: pose.light, steady: { radiusTiles: pose.light, strengthPerMille: 1000 },
    color: { r: 255, g: 196, b: 120 }, strengthPerMille: 1000, profile: 'steady' as const };
}
export { drawShip };
