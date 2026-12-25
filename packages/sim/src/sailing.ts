import data from './sailing-ships.json' with { type: 'json' };
import { collisionCellIndex } from './movement.js';
import { SAIL_TRIM_PERCENT, SEA_LEGS_PERCENT } from './sailing-skills.js';
import { FIXED_UNITS_PER_PIXEL, SIM_TICKS_PER_SECOND, TILE_SIZE_FIXED, type CollisionMap, type Direction, type Vec2Fixed } from './state.js';

/**
 * How a ship sails (wiki Decisions/Ship-D1): more or less sail, a rudder and an anchor, and the ship moves by itself.
 * The world and the client's prediction run the same steps, so all state is whole numbers and no step uses Math.sin.
 * Rowing boats do not come here; they move in boats.ts.
 */

// ---- headings ------------------------------------------------------------------------------------------------------------
/** A full turn. Heading 0 looks north and grows clockwise. */
export const HEADING_TURN = 65_536;
const QUARTER = HEADING_TURN / 4, HALF = HEADING_TURN / 2;
/** One quarter of a sine wave times SINE_ONE. Written down, because browsers may differ in the last digit of Math.sin. */
const SINE_ONE = 16_384;
const SINE = [
  0, 402, 804, 1205, 1606, 2006, 2404, 2801, 3196, 3590, 3981, 4370, 4756, 5139, 5520, 5897, 6270, 6639, 7005,
  7366, 7723, 8076, 8423, 8765, 9102, 9434, 9760, 10080, 10394, 10702, 11003, 11297, 11585, 11866, 12140,
  12406, 12665, 12916, 13160, 13395, 13623, 13842, 14053, 14256, 14449, 14635, 14811, 14978, 15137, 15286,
  15426, 15557, 15679, 15791, 15893, 15986, 16069, 16143, 16207, 16261, 16305, 16340, 16364, 16379, 16384
] as const;
const SINE_STEP = QUARTER / (SINE.length - 1);

export const wrapHeading = (heading: number): number => ((heading % HEADING_TURN) + HEADING_TURN) % HEADING_TURN;
/** The shorter way from one heading to another, clockwise positive. */
export function headingBetween(from: number, to: number): number {
  const way = wrapHeading(to - from);
  return way > HALF ? way - HEADING_TURN : way;
}
function sine(heading: number): number {
  const turn = wrapHeading(heading), half = turn % HALF, rising = half <= QUARTER ? half : HALF - half;
  const at = Math.floor(rising / SINE_STEP), low = SINE[at]!, high = SINE[at + 1] ?? low;
  const value = low + Math.floor((high - low) * (rising - at * SINE_STEP) / SINE_STEP);
  return turn >= HALF ? 0 - value : value;
}
/** A distance along a heading, split into right and down. Backwards is exactly the opposite. */
export function along(heading: number, distance: number): Vec2Fixed {
  return { x: Math.trunc(distance * sine(heading) / SINE_ONE) + 0, y: Math.trunc(distance * -sine(heading + QUARTER) / SINE_ONE) + 0 };
}
/** The heading of a way to the right and down. By halves, because browsers may differ in the last digit of Math.atan2. */
export function headingOf(x: number, y: number): number {
  let low = x >= 0 && y < 0 ? 0 : x > 0 ? QUARTER : y > 0 ? HALF : HALF + QUARTER, high = low + QUARTER;
  while (high - low > 1) { const middle = (low + high) / 2; if (x * sine(middle + QUARTER) + y * sine(middle) >= 0) low = middle; else high = middle; }
  return wrapHeading(low);
}
const COMPASS: readonly Direction[] = ['up', 'upRight', 'right', 'downRight', 'down', 'downLeft', 'left', 'upLeft'];
/** Which of `pictures` drawings shows this heading: 0 looks north, then clockwise. */
export const headingPicture = (heading: number, pictures: 8 | 16): number => Math.floor(wrapHeading(heading) * pictures / HEADING_TURN + .5) % pictures;
export const headingFacing = (heading: number): Direction => COMPASS[headingPicture(heading, 8)]!;
export const facingHeading = (facing: Direction): number => COMPASS.indexOf(facing) * HEADING_TURN / COMPASS.length;
const WINDS = ['0,-1', '1,-1', '1,0', '1,1', '0,1', '-1,1', '-1,0', '-1,-1'];
/** Where the wind of weather.ts blows to. It knows eight directions. */
export const windHeading = ([x, y]: readonly [number, number]): number => Math.max(0, WINDS.indexOf(`${Math.sign(x)},${Math.sign(y)}`)) * HEADING_TURN / WINDS.length;

// ---- ships ---------------------------------------------------------------------------------------------------------------
/** One ship as written in sailing-ships.json: pixels, seconds and degrees. */
export interface ShipData {
  /** At the waterline. A longer hull turns more slowly by itself. */ readonly hull: { readonly length: number; readonly beam: number };
  /** The kind of rowing boat it carries. Its people go ashore in it wherever there is no dock. A ship without one lands them at beaches too, or they would be caught aboard. */
  readonly boat?: string;
  /** Places in its hold. */ readonly hold: number;
  /** So many people may go along with whoever steers. */ readonly crew?: number;
  /** It tows a net while it goes on under so much sail: one catch in so many tiles, and in fewer where the fish gather. */
  readonly net?: { readonly sail: number; readonly tiles: number; readonly groundTiles: number; readonly item: string };
  /** Pixels a second with everything up and no wind. */ readonly speed: number;
  /** From the least to the most, and which of them rests. Sails, or the lever of an engine with a step astern. */
  readonly throttle: readonly { readonly id: string; readonly permille: number }[]; readonly neutral: number;
  /** Thousandths of the speed with the wind from behind, 45, 90, 135 and 180 degrees off. Left out for ships that do not care. */
  readonly wind?: readonly number[];
  readonly speedUpSeconds: number; readonly slowDownSeconds: number;
  /** Degrees a second times the length of the hull. */ readonly steering: number;
  /** The part of the speed at which the rudder has half its power. Faster than that, circles get wider. */ readonly steeringSpeed: number;
  readonly rudderSeconds: number;
  /** Thousandths of its speed that the highest waves take from it, and the most sail it can carry in them. */ readonly waves?: { readonly slow: number; readonly sail: number };
  /** Pushing off with a pole or an oar: pixels and degrees a second. */ readonly pole: { readonly speed: number; readonly turn: number };
  /** Only large ships have one. `coastTiles`: how far from land the chain still finds the ground. `swing`: 65536ths of a turn each step. */
  readonly anchor?: { readonly coastTiles: number; readonly stopSeconds: number; readonly raiseSeconds: number; readonly swing: number };
}
/** The same in whole numbers for one step of 1/60 second. Speeds are in 256ths of a fixed unit. */
export interface Ship {
  readonly length: number; readonly beam: number; readonly boat: string | null; /** The landings its people step off at. */ readonly landsAt: readonly string[];
  readonly topSpeed: number; readonly speedUp: number; readonly slowDown: number;
  readonly throttle: readonly number[]; readonly throttleIds: readonly string[]; readonly neutral: number;
  readonly wind: readonly number[] | null;
  readonly turn: number; readonly steeringSpeed: number; readonly rudderStep: number;
  readonly poleSpeed: number; readonly poleTurn: number;
  readonly waves: { readonly slow: number; readonly sail: number };
  readonly anchor: { readonly coastTiles: number; readonly brake: number; readonly raiseSteps: number; readonly swing: number } | null;
  /** The hull as circles along the keel: their radius and how far each lies in front of the middle, in fixed units. */
  readonly radius: number; readonly keel: readonly number[];
}
const PARTS = 256, RUDDER = 1_000;

export function buildShip(from: ShipData): Ship {
  const { hull: { length, beam }, throttle, neutral, wind, anchor } = from, steps = SIM_TICKS_PER_SECOND;
  const positive = [length, beam, from.speed, from.speedUpSeconds, from.slowDownSeconds, from.steering, from.steeringSpeed, from.rudderSeconds, from.pole.speed, from.pole.turn,
    ...anchor === undefined ? [] : [anchor.coastTiles, anchor.stopSeconds, anchor.raiseSeconds, anchor.swing]];
  if (positive.some(value => !(value > 0)) || beam > length) throw new Error('ship_numbers_invalid');
  if (throttle[neutral]?.permille !== 0 || throttle.some(({ permille }, at) => at > 0 && permille <= throttle[at - 1]!.permille)) throw new Error('ship_throttle_invalid');
  // Never zero: nobody may lie becalmed.
  if (wind !== undefined && (wind.length !== 5 || wind.some(value => !(value >= 100)))) throw new Error('ship_wind_invalid');
  const waves = from.waves ?? { slow: 0, sail: throttle.length - 1 };
  if (!(waves.slow >= 0 && waves.slow <= 700) || !Number.isInteger(waves.sail) || !((throttle[waves.sail]?.permille ?? 0) > 0)) throw new Error('ship_waves_invalid');
  const perStep = (pixels: number) => Math.max(1, Math.round(pixels * FIXED_UNITS_PER_PIXEL * PARTS / steps)), degrees = (value: number) => Math.max(1, Math.round(value * HEADING_TURN / 360 / steps));
  const topSpeed = perStep(from.speed), within = (seconds: number) => Math.max(1, Math.round(topSpeed / (seconds * steps)));
  const radius = Math.round(beam * FIXED_UNITS_PER_PIXEL / 2), reach = Math.round(length * FIXED_UNITS_PER_PIXEL / 2) - radius, gaps = Math.ceil(2 * reach / radius);
  return Object.freeze({
    length, beam, boat: from.boat ?? null, landsAt: from.boat === undefined ? ['dock', 'beach'] : ['dock'], topSpeed, speedUp: within(from.speedUpSeconds), slowDown: within(from.slowDownSeconds),
    throttle: throttle.map(({ permille }) => permille), throttleIds: throttle.map(({ id }) => id), neutral, wind: wind ?? null,
    turn: degrees(from.steering / length), steeringSpeed: Math.max(1, Math.round(topSpeed * from.steeringSpeed)), rudderStep: Math.max(1, Math.ceil(RUDDER / (from.rudderSeconds * steps))),
    poleSpeed: perStep(from.pole.speed), poleTurn: degrees(from.pole.turn), waves,
    anchor: anchor === undefined ? null : { coastTiles: anchor.coastTiles, brake: within(anchor.stopSeconds), raiseSteps: Math.round(anchor.raiseSeconds * steps), swing: anchor.swing },
    radius, keel: gaps === 0 ? [0] : Array.from({ length: gaps + 1 }, (_, at) => Math.round(reach * (2 * at / gaps - 1))),
  });
}
export const SHIP_DATA: Readonly<Record<string, ShipData>> = data;
const SHIPS = new Map(Object.entries(SHIP_DATA).map(([kind, ship]) => [kind, buildShip(ship)]));
/** Null for a rowing boat and for everything else that nobody sails. */
export const sailingShip = (kind: string): Ship | null => SHIPS.get(kind) ?? null;

// ---- the water round a hull ----------------------------------------------------------------------------------------------
interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
export interface ShipPlace extends Vec2Fixed { readonly heading: number }

/** Everything solid within reach of a place, so that a step looks through the map once. */
function solidsNear(water: CollisionMap, { x, y }: Vec2Fixed, reach: number): readonly Box[] {
  const size = TILE_SIZE_FIXED, boxes: Box[] = [];
  for (let row = Math.floor((y - reach) / size); row <= Math.floor((y + reach) / size); row += 1) {
    for (let col = Math.floor((x - reach) / size); col <= Math.floor((x + reach) / size); col += 1) {
      const at = collisionCellIndex(water, col, row);
      if (at < 0 || (water.blocked[at] ?? 1) !== 0) boxes.push({ left: col * size, top: row * size, right: (col + 1) * size, bottom: (row + 1) * size });
    }
  }
  for (const box of water.obstacles ?? []) if (box.left <= x + reach && box.right >= x - reach && box.top <= y + reach && box.bottom >= y - reach) boxes.push(box);
  return boxes;
}
/** How deep a hull lies in solid things; 0 is free water. */
function overlap(ship: Ship, place: ShipPlace, solids: readonly Box[]): number {
  let depth = 0;
  if (solids.length === 0) return depth;
  for (const offset of ship.keel) {
    const { x, y } = along(place.heading, offset), px = place.x + x, py = place.y + y;
    for (const { left, top, right, bottom } of solids) {
      const dx = Math.max(0, left - px, px - right), dy = Math.max(0, top - py, py - bottom);
      depth += Math.max(0, ship.radius * ship.radius - dx * dx - dy * dy);
    }
  }
  return depth;
}
const hullReach = (ship: Ship): number => ship.radius + ship.keel.at(-1)!;
/** How far the hull reaches to the sides and up and down the map when it lies on a heading. */
export function hullBounds(ship: Ship, heading: number): Vec2Fixed {
  const { x, y } = along(heading, ship.keel.at(-1)!);
  return { x: Math.abs(x) + ship.radius, y: Math.abs(y) + ship.radius };
}
export const shipClear = (ship: Ship, place: ShipPlace, water: CollisionMap): boolean => overlap(ship, place, solidsNear(water, place, hullReach(ship))) === 0;

const roomToTurn = (ship: Ship, { x, y }: Vec2Fixed, solids: readonly Box[]): boolean => {
  const reach = hullReach(ship);
  return !solids.some(({ left, top, right, bottom }) => Math.max(0, left - x, x - right) ** 2 + Math.max(0, top - y, y - bottom) ** 2 < reach * reach);
};
/** Whether the whole ship can turn round on the spot. */
export const canTurnRound = (ship: Ship, place: Vec2Fixed, water: CollisionMap): boolean => roomToTurn(ship, place, solidsNear(water, place, hullReach(ship)));

/** The nearest place where a hull floats free: for a launch, and for a ship that a new map or a bigger hull has caught. Keeps the heading if it can. */
export function floatFree(ship: Ship, place: ShipPlace, water: CollisionMap, tiles: number): ShipPlace | null {
  const step = 4 * FIXED_UNITS_PER_PIXEL, rings = Math.ceil(tiles * TILE_SIZE_FIXED / step), solids = solidsNear(water, place, hullReach(ship) + rings * step);
  const spots: [number, number, number][] = [];
  for (let y = -rings; y <= rings; y += 1) for (let x = -rings; x <= rings; x += 1) if (x * x + y * y <= rings * rings) spots.push([x * x + y * y, x, y]);
  spots.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
    const heading = wrapHeading(place.heading + turn * HEADING_TURN / 8);
    for (const [, x, y] of spots) { const there = { x: place.x + x * step, y: place.y + y * step, heading }; if (overlap(ship, there, solids) === 0) return there; }
  }
  return null;
}

// ---- at the helm ---------------------------------------------------------------------------------------------------------
export type Helm = -1 | 0 | 1;
export interface Sailing extends ShipPlace {
  /** 256ths of a fixed unit still to be moved. */ readonly partX: number; readonly partY: number;
  /** 256ths of a fixed unit each step; below zero it goes astern. */ readonly speed: number;
  /** Where the rudder stands, -1000 port to 1000 starboard, and where it is wanted. */ readonly rudder: number; readonly steer: Helm;
  /** Which step of the ship's throttle is set. */ readonly throttle: number;
  /** Pushing off by hand, ahead or astern. */ readonly pole: Helm;
  readonly anchor: 'up' | 'falling' | 'down' | 'raising'; /** Until it is up. */ readonly anchorSteps: number;
  /** Steps in a row the shore has held it, under sail or pushing with the pole. */ readonly touching: number;
  /** The last place where the whole ship could turn round. */ readonly openX: number; readonly openY: number;
}
export function startSailing(ship: Ship, { x, y, heading }: ShipPlace): Sailing {
  return { x, y, heading: wrapHeading(heading), partX: 0, partY: 0, speed: 0, rudder: 0, steer: 0, throttle: ship.neutral, pole: 0, anchor: 'up', anchorSteps: 0, touching: 0, openX: x, openY: y };
}
/** Orders are wishes that stay until the next one, so an order that arrives twice does no harm. */
export function orderThrottle(state: Sailing, ship: Ship, throttle: number): Sailing {
  if (state.anchor !== 'up' || !Number.isInteger(throttle) || throttle < 0 || throttle >= ship.throttle.length) return state;
  return { ...state, throttle, pole: throttle === ship.neutral ? state.pole : 0, touching: 0 };
}
export const orderSteer = (state: Sailing, steer: Helm): Sailing => ({ ...state, steer });
/** Only with the sails down and the anchor up. */
export const orderPole = (state: Sailing, ship: Ship, pole: Helm): Sailing => ({ ...state, pole: state.throttle === ship.neutral && state.anchor === 'up' ? pole : 0 });
/** Whoever leaves the helm, the game or the connection lowers the sails. The anchor stays as it is. */
export const leaveHelm = (state: Sailing, ship: Ship): Sailing => ({ ...state, throttle: ship.neutral, steer: 0, pole: 0 });

/** The way out that never fails: back to the last place where the ship could turn round, or to the nearest one if the map has changed.
 * For somebody who has pushed with the pole for `STUCK_STEPS` and got nowhere. */
export const STUCK_STEPS = 180;
export function workFree(state: Sailing, ship: Ship, water: CollisionMap): Sailing | null {
  const last = { x: state.openX, y: state.openY }, round = { ...ship, radius: hullReach(ship), keel: [0] };
  const place = canTurnRound(ship, last, water) ? last : floatFree(round, state, water, 8);
  return place === null ? null : startSailing(ship, { x: place.x, y: place.y, heading: state.heading });
}

/** How far it still glides with the sails down, in fixed units. */
export const glideLeft = (state: Sailing, ship: Ship, brake = ship.slowDown): number => Math.floor(state.speed * state.speed / (2 * brake * PARTS));

// ---- the anchor ----------------------------------------------------------------------------------------------------------
/** Water that has to stay open. In tiles. */
export interface NoAnchor { readonly why: 'ferry' | 'harbour_mouth'; readonly tileX: number; readonly tileY: number; readonly radius: number }
export type AnchorRefusal = 'no_anchor' | 'busy' | 'too_deep' | NoAnchor['why'];
/** The map knows no depth, so land, a quay or a reef nearby stands for ground the chain reaches. The edge of the map is none. */
function coastWithin(water: CollisionMap, { x, y }: Vec2Fixed, tiles: number): boolean {
  const col = Math.floor(x / TILE_SIZE_FIXED), row = Math.floor(y / TILE_SIZE_FIXED);
  for (let dy = -tiles; dy <= tiles; dy += 1) for (let dx = -tiles; dx <= tiles; dx += 1) {
    if (dx * dx + dy * dy > tiles * tiles) continue;
    const at = collisionCellIndex(water, col + dx, row + dy);
    if (at >= 0 && water.blocked[at] !== 0) return true;
  }
  return false;
}
/** Why the anchor may not go down here, or null. Asks for the place where the ship will come to rest. */
export function anchorRefusal(state: Sailing, ship: Ship, water: CollisionMap, keepOpen: readonly NoAnchor[]): AnchorRefusal | null {
  if (ship.anchor === null) return 'no_anchor';
  if (state.anchor === 'falling' || state.anchor === 'down') return 'busy';
  const glide = along(state.heading, Math.sign(state.speed) * glideLeft(state, ship, ship.anchor.brake)), rest = { x: state.x + glide.x, y: state.y + glide.y };
  const taken = keepOpen.find(({ tileX, tileY, radius }) => {
    const dx = rest.x - (tileX + .5) * TILE_SIZE_FIXED, dy = rest.y - (tileY + .5) * TILE_SIZE_FIXED, reach = radius * TILE_SIZE_FIXED + hullReach(ship);
    return dx * dx + dy * dy <= reach * reach;
  });
  return taken?.why ?? (coastWithin(water, rest, ship.anchor.coastTiles) ? null : 'too_deep');
}
/** The sails come down with it. Ask `anchorRefusal` first. */
export const lowerAnchor = (state: Sailing, ship: Ship): Sailing => ship.anchor === null || state.anchor === 'falling' || state.anchor === 'down' ? state
  : { ...state, anchor: 'falling', anchorSteps: 0, throttle: ship.neutral, pole: 0 };
export const raiseAnchor = (state: Sailing, ship: Ship): Sailing => ship.anchor === null || (state.anchor !== 'falling' && state.anchor !== 'down') ? state
  : { ...state, anchor: 'raising', anchorSteps: ship.anchor.raiseSteps };

// ---- orders --------------------------------------------------------------------------------------------------------------
/** What a helmsman sends. Sail, rudder and pole are wishes that stay; the anchor is asked for once: 1 lets it go, -1 hauls it up. */
export interface HelmOrder { readonly throttle: number; readonly steer: Helm; readonly pole: Helm; readonly anchor: Helm }
/** The world and the prediction take an order in the same way. What is not possible here is left out. */
/** `water` is only asked for when the anchor is to go down: for the world that map is dear, and orders come often. */
export function takeOrder(state: Sailing, ship: Ship, order: HelmOrder, water: () => CollisionMap, keepOpen: readonly NoAnchor[]): Sailing {
  const anchored = order.anchor === 0 ? state : order.anchor < 0 ? raiseAnchor(state, ship)
    : anchorRefusal(state, ship, water(), keepOpen) === null ? lowerAnchor(state, ship) : state;
  return orderPole(orderSteer(orderThrottle(anchored, ship, order.throttle), order.steer), ship, order.pole);
}
/** For a ship that nobody will move from now on: it lies still, and an anchor on its way down is down. */
export const layUp = (state: Sailing, ship: Ship): Sailing => ({
  ...leaveHelm(state, ship), speed: 0, rudder: 0, partX: 0, partY: 0, touching: 0, anchor: state.anchor === 'falling' ? 'down' : state.anchor,
});
/** Ferries need this much water round their landings, in tiles. At Willowharbour that covers the mouth of the harbour too. */
export const FERRY_WATER_TILES = 6;
export function keptOpen(ferry: { readonly spaceId: number; readonly destinations: readonly { readonly threshold: { readonly tileX: number; readonly tileY: number } }[] } | null, spaceId: number): readonly NoAnchor[] {
  return ferry?.spaceId !== spaceId ? [] : ferry.destinations.map(({ threshold }) => ({ why: 'ferry', ...threshold, radius: FERRY_WATER_TILES }));
}

// ---- one step ------------------------------------------------------------------------------------------------------------
export interface SailingWeather {
  /** Where the wind blows to. */ readonly wind: number;
  /** Ranks of Sea Legs and Sail Trim. */ readonly legs: number; readonly trim: number;
  /** The wind streams of this sea (sea-streams.ts). Every step asks for its own place, so world and client agree also about steps that are done again. */
  readonly streams?: (place: Vec2Fixed) => StreamWind | null;
  /** How high the waves run at a place, in thousandths. */ readonly swell?: (place: Vec2Fixed) => number;
}
export interface StreamWind {
  /** Where the stream blows to. */ readonly heading: number;
  /** Thousandths: 1000 well inside, less near its edge. */ readonly part: number;
  /** Thousandths of its speed that a ship gains at most, right in the stream and straight along it. */ readonly gain: number;
}
/** Waves as high as this carry too much wind for full sail: the crew takes it in as far as the ship can bear. */
export const GALE = 700;
/** The most sail a ship can carry in these waves. */
export const mostSail = (ship: Ship, swell: number): number => swell >= GALE ? ship.waves.sail : ship.throttle.length - 1;
/** The wind at a place. Coming into a stream it turns from the wind of the day to that of the stream, the shorter way round. */
export function windAt({ wind, streams }: SailingWeather, place: Vec2Fixed): { readonly wind: number; readonly stream: StreamWind | null } {
  const stream = streams?.(place) ?? null;
  return { stream, wind: stream === null ? wind : wrapHeading(wind + Math.trunc(headingBetween(wind, stream.heading) * stream.part / 1_000)) };
}
/** Thousandths of the speed this heading gives in this wind, skills included. Sea Legs always helps; Sail Trim while the wind comes from the side.
 * A stream helps as far as the ship goes with it. Engines care about neither. */
export function sailingPermille(ship: Ship, heading: number, { wind, legs, trim }: Pick<SailingWeather, 'wind' | 'legs' | 'trim'>, stream: StreamWind | null = null): number {
  const skill = 1_000 + legs * SEA_LEGS_PERCENT * 10;
  if (ship.wind === null) return skill;
  const off = Math.abs(headingBetween(wind, heading)), part = HALF / 4, at = Math.min(3, Math.floor(off / part));
  const low = ship.wind[at]!, high = ship.wind[at + 1]!, base = low + Math.trunc((high - low) * (off - at * part) / part);
  const alone = Math.trunc(base * (skill + (off >= part && off <= 3 * part ? trim * SAIL_TRIM_PERCENT * 10 : 0)) / 1_000);
  if (stream === null) return alone;
  const gain = Math.trunc(stream.gain * stream.part * Math.max(0, sine(headingBetween(stream.heading, heading) + QUARTER)) / (1_000 * SINE_ONE));
  return Math.trunc(alone * (1_000 + gain) / 1_000);
}

const towards = (value: number, target: number, step: number): number => value < target ? Math.min(target, value + step) : Math.max(target, value - step);
/** A hull that brushes something slips aside by at most this much, in fixed units. */
const SLIPS = [2, -2, 4, -4, 8, -8];
/** The hull moves in parts of half a pixel, so that a fast ship cannot hop into a notch that the slow pole does not get it out of. */
const PART = 8, WRIGGLE = [1, -1, 2, -2];
/** So many steps ahead it looks for the shore, and takes a sixteenth of its speed off each step while it sees some. */
const LOOK_AHEAD = 16, FENDER = 16;
/** After a second against the shore the sails come down by themselves. */
export const TOUCHING_STEPS = 60;

/** One sixtieth of a second. A ship moves along its keel, turns on the spot or slips aside, always in small parts, and the pole can do each of these
 * both ways, wriggling the hull a little when it meets something. That gets a ship out of nearly everything it sailed into; `workFree` does the rest. */
export function stepSailing(state: Sailing, ship: Ship, water: CollisionMap, weather: SailingWeather): Sailing {
  const { pole } = state, { wind, stream } = windAt(weather, state);
  let { x, y, heading, partX, partY, speed, throttle, anchor, anchorSteps, touching } = state;
  const swell = weather.swell?.(state) ?? 0;
  throttle = Math.min(throttle, mostSail(ship, swell));
  const solids = solidsNear(water, state, hullReach(ship) + Math.ceil(Math.abs(speed) * LOOK_AHEAD / PARTS) + 4 * FIXED_UNITS_PER_PIXEL);
  let depth = overlap(ship, state, solids);
  /** Takes a new place if it is free, or at least freer than the one it has. */
  const take = (place: ShipPlace): boolean => {
    const next = overlap(ship, place, solids);
    if (next !== 0 && next >= depth) return false;
    ({ x, y, heading } = place); depth = next;
    return true;
  };
  const slip = (place: ShipPlace): boolean => SLIPS.some(aside => { const way = along(place.heading + QUARTER, aside); return take({ x: place.x + way.x, y: place.y + way.y, heading: place.heading }); });

  if (anchor === 'raising' && (anchorSteps -= 1) <= 0) { anchor = 'up'; anchorSteps = 0; }
  const held = anchor === 'down' || anchor === 'raising';

  // Turning.
  const rudder = towards(state.rudder, held ? 0 : state.steer * RUDDER, ship.rudderStep), pace = Math.abs(speed);
  const turn = anchor === 'down' ? towards(0, headingBetween(heading, wind + HALF), ship.anchor?.swing ?? 0)
    : Math.trunc(Math.max(ship.poleTurn, Math.floor(ship.turn * pace / (pace + ship.steeringSpeed))) * rudder / RUDDER);
  for (let left = Math.abs(turn); left > 0; left -= ship.poleTurn) {
    const turned = { x, y, heading: wrapHeading(heading + Math.sign(turn) * Math.min(left, ship.poleTurn)) };
    if (!take(turned) && (held || !slip(turned))) break;
  }

  // Speed.
  const wanted = anchor !== 'up' ? 0 : throttle === ship.neutral ? pole * ship.poleSpeed
    : Math.trunc(ship.topSpeed * ship.throttle[throttle]! / 1_000 * (ship.throttle[throttle]! < 0 ? 1_000 : sailingPermille(ship, heading, { ...weather, wind }, stream)) / 1_000 * (1_000 - Math.trunc(ship.waves.slow * swell / 1_000)) / 1_000);
  speed = towards(speed, wanted, anchor === 'falling' ? ship.anchor!.brake : Math.abs(wanted) > pace && wanted * speed >= 0 ? ship.speedUp : ship.slowDown);
  if (Math.abs(speed) > ship.poleSpeed) {
    const ahead = along(heading, Math.trunc(speed * LOOK_AHEAD / PARTS)), there = overlap(ship, { x: x + ahead.x, y: y + ahead.y, heading }, solids);
    if (there > depth) speed = Math.sign(speed) * Math.max(ship.poleSpeed, Math.abs(speed) - Math.ceil(ship.topSpeed / FENDER));
  }

  // Moving.
  let blocked = false;
  if (speed !== 0) {
    const way = along(heading, speed), fullX = partX + way.x, fullY = partY + way.y, moveX = Math.trunc(fullX / PARTS), moveY = Math.trunc(fullY / PARTS);
    partX = fullX - moveX * PARTS; partY = fullY - moveY * PARTS;
    const parts = Math.ceil(Math.max(Math.abs(moveX), Math.abs(moveY)) / PART);
    let slipped = false;
    for (let part = 1, wentX = 0, wentY = 0; part <= parts; part += 1) {
      const nextX = Math.trunc(moveX * part / parts), nextY = Math.trunc(moveY * part / parts), there = { x: x + nextX - wentX, y: y + nextY - wentY, heading };
      wentX = nextX; wentY = nextY;
      if (take(there)) continue;
      if (slip(there) || (pole !== 0 && WRIGGLE.some(way => { const turned = { ...there, heading: wrapHeading(heading + way * ship.poleTurn) }; return take(turned) || slip(turned); }))) { slipped = true; continue; }
      blocked = true; break;
    }
    if (blocked || slipped) { partX = 0; partY = 0; }
    if (blocked) speed = Math.trunc(speed / 2) + 0; else if (slipped) speed -= Math.trunc(speed / 64);
  }
  // Pressed against the shore a ship gathers a little speed and loses it again. Only real way counts as free.
  touching = blocked || (touching > 0 && wanted !== 0 && Math.abs(speed) < ship.poleSpeed) ? touching + 1 : 0;
  if (touching >= TOUCHING_STEPS && throttle !== ship.neutral) { throttle = ship.neutral; touching = 0; }
  if (anchor === 'falling' && speed === 0) anchor = 'down';
  const open = roomToTurn(ship, { x, y }, solids);
  return { x, y, heading, partX, partY, speed, rudder, steer: state.steer, throttle, pole, anchor, anchorSteps, touching, openX: open ? x : state.openX, openY: open ? y : state.openY };
}
