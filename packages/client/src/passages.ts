import type { PointLight } from '@orchard/engine/lighting';
import type { ShipPose } from '@orchard/engine/ship-art';
import type { SeaLifeView, SeaSight } from '@orchard/engine/sea-life';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { clockWords, crewPlace, passageEnd, passageFacing, passageNear, passageNow, passageOf, passagePlace, seaPassages, type PassageContent, type PassageNow, type SeaPassage } from '@orchard/sim/sea-passage';
import { headingFacing } from '@orchard/sim/sailing';
import { rideHeight } from './passage-rides.js';
import { TILE_SIZE_FIXED } from '@orchard/sim/state';
import type { Direction } from '@orchard/sim';
import { ShipViews, shipArtOf, shipLight } from './ship-view.js';
import { lampsLit } from './sea-sights.js';

/** Ferries and balloons as one sees them and rides on them. All that is drawn follows one clock, or riders would slide about on deck. */
export interface PassageRider { readonly identity: { toHexString(): string }; readonly passage: string; readonly toEnd: number; readonly place: number }
const PIXELS = 16, FIXED_PER_PIXEL = TILE_SIZE_FIXED / PIXELS;
/** A balloon needs so many seconds to rise and to come down, and flies so many pixels up. */
const RISE = 7, HIGH = 74, DECK = 5;

/** In the air one passes before everything that stands on the land behind and beside it. */
export const aloftDepth = (up: number): number => up > DECK + 3 ? 160 : 0;

export interface PassageCraft { readonly passage: SeaPassage; readonly now: PassageNow; /** World pixels. */ readonly x: number; readonly y: number; readonly up: number;
  /** The height of the ground it is level with, and that in world pixels. */ readonly high: number; readonly lift: number }
/** How far up a craft and its riders are, in world pixels. */
export const passageHeight = ({ craft, takes }: Pick<SeaPassage, 'craft' | 'takes'>, now: Pick<PassageNow, 'waiting' | 'left'>): number => {
  if (craft !== 'balloon') return DECK;
  const part = now.waiting ? 0 : Math.max(0, Math.min(1, Math.min(now.left / AUTHORITY_HZ, takes - now.left / AUTHORITY_HZ) / RISE));
  return DECK + HIGH * part * part * (3 - 2 * part);
};
export function passageCrafts(content: PassageContent, spaceId: number, tick: number, view: SeaLifeView | null): readonly PassageCraft[] {
  return seaPassages(content).flatMap(passage => {
    const now = passageNow(passage, tick);
    if (now.spaceId !== spaceId || view !== null && (now.x < view.left - 8 || now.x > view.right + 8 || now.y - now.high < view.top - 8 || now.y - now.high > view.bottom + 14)) return [];
    return [{ passage, now, x: now.x * PIXELS, y: now.y * PIXELS, up: passageHeight(passage, now), high: now.high, lift: now.high * PIXELS }];
  });
}

export interface AboardAt { /** Fixed units, feet on deck. */ readonly x: number; readonly y: number; /** Where the craft touches the water: what hides whom. */ readonly footY: number; /** How far above its place it is drawn, and the part of that which is height of the ground. */ readonly up: number; readonly lift?: number; readonly facing: Direction; readonly craft: SeaPassage['craft'] }
/** Where a rider stands; null while the craft is in another space than the one on screen. */
export function aboardAt(content: PassageContent, rider: Pick<PassageRider, 'passage' | 'place'>, spaceId: number, tick: number): AboardAt | null {
  const passage = passageOf(content, rider.passage), now = passage === null ? null : passageNow(passage, tick);
  if (passage === null || now === null || now.spaceId !== spaceId) return null;
  const [x, y] = passagePlace(passage.craft, now.heading, rider.place);
  // Whoever stands nearer to the eye covers the others; all of them stand on the craft, never under it.
  const flies = passage.craft === 'ship' || passage.craft === 'balloon', over = flies ? passageHeight(passage, now) : rideHeight(passage, now), lift = now.high * PIXELS;
  return { x: now.x * TILE_SIZE_FIXED + x * FIXED_PER_PIXEL, y: now.y * TILE_SIZE_FIXED + y * FIXED_PER_PIXEL, footY: now.y * TILE_SIZE_FIXED + (1 + (y + 40) / 80 + (flies ? aloftDepth(over) : 0)) * FIXED_PER_PIXEL, up: lift + over, lift, facing: passageFacing(passage.craft, now.heading), craft: passage.craft };
}

/** Where somebody of the crew stands on a ship that another one steers. `ship`: where the ship is drawn, in fixed units. */
export function crewAboard(kind: string, ship: { readonly x: number; readonly y: number }, heading: number, place: number): AboardAt {
  const [x, y] = crewPlace(kind, heading, place);
  return { x: ship.x + x * FIXED_PER_PIXEL, y: ship.y + y * FIXED_PER_PIXEL, footY: ship.y + (1 + (y + 40) / 80) * FIXED_PER_PIXEL, up: DECK, facing: headingFacing(heading), craft: 'ship' };
}
/** What hangs before the people on deck, the sails above all, is drawn after them. */
export const BEFORE_CREW = 3;

/** The tick the picture shows. The step before is kept, for a frame that lies between two steps. */
export class PassageClock {
  private before = 0; private last = 0;
  step(tick: number): number { this.before = Math.abs(tick - this.last) > AUTHORITY_HZ ? tick : this.last; this.last = tick; return tick; }
  frame(alpha: number): number { return this.before + (this.last - this.before) * alpha; }
}

const views = new ShipViews();
/** A ferry is drawn as any other ship. The boat numbers of real ships are never below zero. */
export function ferryPose({ passage, now }: PassageCraft, index: number, wind: number, hour: number, seconds: number): ShipPose {
  const sails = now.waiting ? 0 : now.left < AUTHORITY_HZ * 3 ? 1 : 2, boat = { id: BigInt(-1 - index), kind: passage.look, facing: headingFacing(now.heading), rider: {} };
  return views.pose(boat, { heading: now.heading, throttle: sails, speed: now.waiting ? 0 : 1, anchor: 'up', pilot: true }, wind, { facing: 'down', moving: false }, 1, seconds, false, lampsLit(hour) ? 7 : 0);
}
export function ferryLight(craft: PassageCraft, pose: ShipPose): PointLight | null { const art = shipArtOf(craft.passage.look); return art === null ? null : shipLight(art, pose, craft.x, craft.y); }
/** The pictures of a balloon from the ground up: its shade, the basket with everything above it, and the near side of the basket, which goes before the riders. */
export function balloonSights({ passage, now, x, y, up }: PassageCraft, seconds: number, hour: number): { readonly shade: SeaSight; readonly back: SeaSight; readonly front: SeaSight } {
  const sight = (asset: string, height: number, group = 'base', frame = 0, alpha = 1): SeaSight => ({ asset, group, frame, x: x / PIXELS, y: y / PIXELS, up: height, alpha }), aloft = (up - DECK) / HIGH;
  // The fire burns by night, and by day while the balloon rises.
  const fire = lampsLit(hour) || !now.waiting && now.left > (passage.takes - RISE) * AUTHORITY_HZ, group = now.waiting ? fire ? 'on' : 'base' : fire ? 'fly_on' : 'fly';
  return { shade: sight('prop_north_balloon_shadow', 0, 'base', Math.min(4, Math.floor(aloft * 5)), 1 - aloft * .4), back: sight(`prop_north_balloon_${passage.look}`, up - DECK, group, Math.floor(seconds * 3)), front: sight('prop_north_balloon_front', up - DECK) };
}

export interface PassageOffer { readonly kind: 'board' | 'away' | 'ashore' | 'under_way'; readonly prompt: string; /** What is said once it is done. */ readonly done?: string; readonly x: number; readonly y: number }
export const coins = (bronze: number): string => bronze === 1 ? '1 coin' : `${bronze} coins`;
/** What one can do about a passage from here, with the time it leaves or comes. */
export function passageOffer(content: PassageContent, rider: PassageRider | null, place: { readonly x: number; readonly y: number }, spaceId: number, tick: number): PassageOffer | null {
  if (rider !== null) {
    const passage = passageOf(content, rider.passage);
    if (passage === null) return null;
    const now = passageNow(passage, tick), to = passageEnd(passage, rider.toEnd === 0 ? 0 : 1).name;
    const out = passage.craft === 'ship' ? 'step ashore' : 'get out', back = passage.price === 0 ? '' : ' and have your fare back';
    return now.waiting ? { ...place, kind: 'ashore', done: `You ${out}${back}`, prompt: `[E] ${out[0]!.toUpperCase()}${out.slice(1)} again. To ${to} in ${clockWords(now.left)}` } : { ...place, kind: 'under_way', prompt: `${to[0]!.toUpperCase()}${to.slice(1)} in ${clockWords(now.left)}` };
  }
  const near = passageNear(content, spaceId, place.x / TILE_SIZE_FIXED, place.y / TILE_SIZE_FIXED);
  if (near === null) return null;
  const { passage, end } = near, here = passageEnd(passage, end), x = (here.tileX + .5) * TILE_SIZE_FIXED, y = (here.tileY + .5) * TILE_SIZE_FIXED;
  const now = passageNow(passage, tick), round = (passage.takes + passage.waits) * AUTHORITY_HZ;
  // One steps to where it lies: whoever stands nearer to a ship of their own boards that one.
  if (now.waiting && now.end === end && !(passage.oneWay === true && end === 1)) return { x: Math.round(now.x * TILE_SIZE_FIXED), y: Math.round(now.y * TILE_SIZE_FIXED), kind: 'board', prompt: `[E] ${passage.name} to ${passageEnd(passage, end === 0 ? 1 : 0).name}: ${passage.price === 0 ? 'free' : coins(passage.price)}, leaves in ${clockWords(now.left)}` };
  // Under way to here, or lying at the other end, or still on its way there.
  if (passage.oneWay === true && end === 1) return { x, y, kind: 'away', prompt: `${passage.name}: one can only come down here` };
  const comes = now.end === end ? now.left : now.waiting ? now.left + passage.takes * AUTHORITY_HZ : now.left + round;
  return { x, y, kind: 'away', prompt: `${passage.name} to ${passageEnd(passage, end === 0 ? 1 : 0).name}: here in ${clockWords(comes)}` };
}
/** What E is for where such an offer is: aboard nothing else counts, and a notice that the ferry is away stands behind everything else one can do there. */
export const offerRank = ({ kind }: Pick<PassageOffer, 'kind'>): { readonly exclusive: boolean; readonly last: boolean } => ({ exclusive: kind === 'ashore' || kind === 'under_way', last: kind === 'away' });
export const PASSAGE_FAILURES: readonly (readonly [string, string])[] = [
  ['passage_away', 'It has just left'], ['passage_one_way', 'This only goes down'], ['passage_full', 'There is no room left on board'], ['passage_too_dear', 'You have not enough coins for the fare'], ['passage_under_way', 'You are under way already'],
  ['crew_no_landing', 'There is no land close enough here'], ['ship_under_way', 'Wait until the ship lies still'], ['crew_no_helmsman', 'Nobody steers this ship'], ['mount_out_of_range', 'The ship is too far away'],
  ['dismount_first', 'Leave your mount ashore first'], ['hands_occupied', 'Put down what you carry'], ['stand_before_action', 'Stand up first'],
];
