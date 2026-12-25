import data from './horse-carts.json' with { type: 'json' };
import { collisionAt, stepped, type Standing } from '../deck.js';
import { collisionTileIsBlockedAtPlane, movePlayerAtSpeedPermille, terrainPlaneAtPosition, PLAYER_HITBOX_FOOT_OFFSET, PLAYER_HITBOX_TOP } from '../movement.js';
import { AUTHORITY_HZ } from '../net-timing.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type Direction, type PlayerState, type Vec2Fixed } from '../state.js';
import type { TravelPace } from '../travel-pace.js';

/**
 * Carts behind a horse or a person (wiki: Decisions/Craft-D5, Art/Art Bible/Horse Carts).
 *
 * Whoever pulls leaves a trail of the points it went over. Every cart stands on that trail, a fixed way behind what is in front of
 * it, and points along it. So each turns where the horse turned, and not when. The server and the screen of the driver work this
 * out with the same functions from the same row.
 *
 * Places are in fixed units (16 to a pixel). A *way* is a length as it looks on the ground: what runs up or down the picture is
 * drawn shorter, so it counts more. Trails run through the ground line of the horse, `GROUND` above its position.
 */
export type CartKind = 'farm' | 'pedlar' | 'dray';
export interface CartPart { readonly item: string; readonly count: number }
export interface CartStep { readonly name: string; readonly parts: readonly CartPart[] }
export interface CartSpec { readonly kind: CartKind; readonly name: string; readonly item: string; readonly places: number; readonly steps: readonly CartStep[] }
export const CART_KINDS = ['farm', 'pedlar', 'dray'] as const satisfies readonly CartKind[];
const KINDS = data.kinds as Readonly<Record<CartKind, Omit<CartSpec, 'kind'>>>;
export function cartSpec(kind: string): CartSpec | null {
  const found = CART_KINDS.find(known => known === kind);
  return found === undefined ? null : { kind: found, ...KINDS[found] };
}
export const cartForItem = (item: string): CartSpec | null => {
  const kind = CART_KINDS.find(known => KINDS[known].item === item);
  return kind === undefined ? null : cartSpec(kind);
};
export const CART_CHAIN = data.chain;
/** So many carts one player may own. */
export const CARTS_OWNED = data.mostOwned;
/** What a horse can be tied to, and from how far. */
export const HITCHING_RAIL: { readonly object: string; readonly wide: number; readonly reachTiles: number } = data.hitchingRail;
export const CART_REPAIR: readonly CartPart[] = data.wear.repair;

const PX = FIXED_UNITS_PER_PIXEL;
/** What lies along our line of sight is drawn shorter. The same number as `CART_WAY_DEPTH` of the drawings. */
const DEPTH = 0.65;
/** The ground line under the horse, above its position. */
export const CART_GROUND = 4.5 * PX;
/** From the axle to the ring in front and at the back, and what a tall cart adds where the way runs up or down. The same as in the drawings. */
export const CART_RINGS: Readonly<Record<CartKind, { readonly front: number; readonly back: number; readonly tall: number }>> = {
  farm: { front: 12.2, back: 13.4, tall: 0 }, pedlar: { front: 12.2, back: 13, tall: 7 }, dray: { front: 14, back: 15, tall: 3 },
};
/** From the ground line of the horse back to the front ring of the first cart, across the picture and lengthwise; and between two rings. */
const PIN = { horse: { across: 16, away: 22, towards: 33 }, person: { across: 13, away: 22, towards: 25 } } as const, GAP = { across: 9, lengthwise: 23 }, EASE = 18;
/** Half the width a cart needs to pass; the horse in front keeps a little more, so that whatever it goes through the carts go through. */
const CART_HALF = 5 * PX, HORSE_HALF = 6 * PX;
/** How far the horse goes before it turns by the next 45 degrees. */
export const CART_TURN_WAY = 9 * PX;
/** What is kept of the trail behind the last cart, so that the horse can be backed out of a dead end. */
const BACK_ROOM = 4 * TILE_SIZE_FIXED;
/** A point of the trail is left out when the way goes straight on through it. */
const STRAIGHT = PX * 0.6;

const RING: readonly Direction[] = ['right', 'upRight', 'up', 'upLeft', 'left', 'downLeft', 'down', 'downRight'];
export const cartDirection = (step: number): Direction => RING[((step % 8) + 8) % 8]!;
export const directionStep = (direction: Direction): number => RING.indexOf(direction);

export interface CartLink {
  readonly kind: CartKind;
  /** The ground under the axle. */
  readonly x: number; readonly y: number;
  /** Degrees, anticlockwise from the right, in steps of 45. */
  readonly heading: number;
  /** Way from the horse back to the axle. */
  readonly behind: number;
  /** Way rolled so far; the wheels turn with it. It goes back when the cart does. */
  readonly rolled: number;
  /** It is up on a deck, not on the ground below it. */
  readonly deck?: boolean;
}
export type CartPuller = 'horse' | 'person';
export interface CartTeam {
  readonly by: CartPuller;
  /** x, y of every bend, oldest first; the last point is the horse. */
  readonly trail: readonly number[];
  /** Where the horse points: 0 to 7, anticlockwise from the right. */
  readonly facing: number;
  /** Way since its last turn. */
  readonly since: number;
  readonly links: readonly CartLink[];
}

const wayOf = (dx: number, dy: number): number => Math.hypot(dx, dy / DEPTH);
interface TrailPoint { readonly x: number; readonly y: number; readonly dx: number; readonly dy: number }
/** The point so much way behind the horse, and the direction the trail has there. Beyond its end it goes on straight. */
export function trailPoint(trail: readonly number[], behind: number): TrailPoint {
  let left = Math.max(0, behind), dx = 1, dy = 0;
  for (let i = trail.length - 2; i >= 2; i -= 2) {
    const ex = trail[i]! - trail[i - 2]!, ey = trail[i + 1]! - trail[i - 1]!, length = wayOf(ex, ey);
    if (length === 0) continue;
    dx = ex / length; dy = ey / length;
    if (left <= length) return { x: trail[i]! - dx * left, y: trail[i + 1]! - dy * left, dx, dy };
    left -= length;
  }
  return { x: trail[0]! - dx * left, y: trail[1]! - dy * left, dx, dy };
}
/** How much the way runs up or down the picture around a place of the trail: 0 across, 1 straight up or down. */
function lengthwise(trail: readonly number[], behind: number): number {
  const ease = EASE * PX, front = trailPoint(trail, behind - ease), back = trailPoint(trail, behind + ease);
  const dx = front.x - back.x, dy = (front.y - back.y) / DEPTH, length = Math.hypot(dx, dy);
  return length === 0 ? 0 : Math.abs(dy) / length;
}
/** Where the axles want to be, each a fixed way behind what is in front of it. */
function wanted(trail: readonly number[], links: readonly { readonly kind: CartKind }[], by: CartPuller): number[] {
  const PINS = PIN[by];
  let ring = 0, before: CartKind | null = null;
  return links.map(({ kind }) => {
    const rings = CART_RINGS[kind], steep = lengthwise(trail, ring + 20 * PX);
    const front = trailPoint(trail, ring);
    const gap = before === null ? PINS.across + ((front.dy < 0 ? PINS.away : PINS.towards) - PINS.across) * steep
      : GAP.across + (GAP.lengthwise + Math.max(CART_RINGS[before].tall, rings.tall) - GAP.across) * steep;
    const axle = ring + (gap + rings.front) * PX;
    ring = axle + rings.back * PX;
    before = kind;
    return axle;
  });
}
/** The direction of a cart: along the trail between its rings. */
function headingAt(trail: readonly number[], kind: CartKind, behind: number): number {
  const front = trailPoint(trail, behind - CART_RINGS[kind].front * PX), back = trailPoint(trail, behind + CART_RINGS[kind].back * PX);
  const degrees = Math.atan2(-(front.y - back.y) / DEPTH, front.x - back.x) * 180 / Math.PI;
  return ((Math.round(degrees / 45) * 45) % 360 + 360) % 360;
}

function box(x: number, y: number, half: number) {
  const bottom = y + CART_GROUND - PLAYER_HITBOX_FOOT_OFFSET;
  return { left: x - half, right: x + half - 1, top: bottom - PLAYER_HITBOX_TOP, bottom: bottom - 1 };
}
/** Whether there is room for a cart on this ground, on the level it stands on. */
export function cartHasRoom(x: number, y: number, ground: CollisionMap, half = CART_HALF, deck?: boolean): boolean {
  const map = collisionAt({ x, y: y + CART_GROUND, ...(deck === undefined ? {} : { deck }) }, ground);
  const { left, right, top, bottom } = box(x, y, half), plane = terrainPlaneAtPosition({ x, y: y + CART_GROUND }, map);
  for (let tileY = Math.floor(top / TILE_SIZE_FIXED); tileY <= Math.floor(bottom / TILE_SIZE_FIXED); tileY += 1) {
    for (let tileX = Math.floor(left / TILE_SIZE_FIXED); tileX <= Math.floor(right / TILE_SIZE_FIXED); tileX += 1) {
      if (collisionTileIsBlockedAtPlane(map, tileX, tileY, plane)) return false;
    }
  }
  return !(map.obstacles ?? []).some(o => left <= o.right && right >= o.left && top <= o.bottom && bottom >= o.top);
}
/** Whether a cart may stand there: room under its axle and under both ends. */
export function cartMayStand(cart: Pick<CartLink, 'kind' | 'x' | 'y' | 'heading' | 'deck'>, map: CollisionMap): boolean {
  return [{ x: cart.x, y: cart.y }, cartRing(cart, 'front'), cartRing(cart, 'back')].every(({ x, y }) => cartHasRoom(Math.round(x), Math.round(y), map, CART_HALF, cart.deck));
}
/** The carts on the levels they came to: each goes up and down where its own wheels do. */
const onLevels = (before: readonly CartLink[], after: readonly CartLink[], map: CollisionMap): CartLink[] => map.decks === undefined ? [...after] : after.map((link, i) => {
  const from = before[i]!, spot: Standing = stepped<Standing>({ x: from.x, y: from.y + CART_GROUND, deck: from.deck === true }, { x: link.x, y: link.y + CART_GROUND }, map);
  return spot.deck === true ? { ...link, deck: true } : link;
});
/** The first way round, the wanted one before all others, in which the whole team has room behind this place. */
export function lineUpWithRoom(horse: Vec2Fixed, facing: number, links: readonly Pick<CartLink, 'kind' | 'rolled'>[], map: CollisionMap, by: CartPuller = 'horse'): CartTeam | null {
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
    const team = lineUp(horse, facing + turn & 7, links, by), last = team.links.at(-1);
    if (last === undefined) return team;
    let room = true;
    for (let way = 0; room && way <= last.behind + CART_RINGS[last.kind].back * PX; way += 8 * PX) { const { x, y } = trailPoint(team.trail, way); room = cartHasRoom(Math.round(x), Math.round(y), map); }
    if (room) return team;
  }
  return null;
}
/** Two carts do not stand in each other. Ground from the axle, in pixels: across the picture, slanted, and up or down. */
const FEET = [[12, 4], [10, 6], [8, 8]] as const;
/** On land that belongs to everybody a cart left alone gives way after a while: nobody can shut a bridge or a door with one. */
export const cartGivesWay = (shared: boolean, lastRolled: bigint, tick: bigint): boolean => shared && tick - lastRolled >= BigInt(data.standsInTheWaySeconds * AUTHORITY_HZ);
/** What a standing cart blocks for everybody else. */
export function cartObstacle({ x, y, heading }: Pick<CartLink, 'x' | 'y' | 'heading'>): CollisionObstacle {
  const [halfX, halfY] = FEET[heading % 180 === 0 ? 0 : heading % 90 === 0 ? 2 : 1]!, centre = y + CART_GROUND - PLAYER_HITBOX_FOOT_OFFSET;
  return { left: x - halfX * PX, right: x + halfX * PX - 1, top: centre - (halfY + 2) * PX, bottom: centre + (halfY - 2) * PX - 1, low: true };
}

/** The ground a cart covers, as it is drawn. */
export function cartFeet({ x, y, heading }: Pick<CartLink, 'x' | 'y' | 'heading'>): { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } {
  const [halfX, halfY] = FEET[heading % 180 === 0 ? 0 : heading % 90 === 0 ? 2 : 1]!, centre = y + CART_GROUND;
  return { left: x - halfX * PX, right: x + halfX * PX, top: centre - halfY * PX, bottom: centre + halfY * PX };
}

const placed = (trail: readonly number[], kind: CartKind, behind: number, rolled: number): CartLink => {
  const { x, y } = trailPoint(trail, behind);
  return { kind, x: Math.round(x), y: Math.round(y), heading: headingAt(trail, kind, behind), behind: Math.round(behind), rolled: Math.round(rolled) };
};
export const horseGround = ({ x, y }: Vec2Fixed): Vec2Fixed => ({ x, y: y - CART_GROUND });

function lengthOf(trail: readonly number[]): number {
  let length = 0;
  for (let i = 2; i < trail.length; i += 2) length += wayOf(trail[i]! - trail[i - 2]!, trail[i + 1]! - trail[i - 1]!);
  return length;
}
/** Forgets what lies further back than anybody needs. */
function cutTrail(trail: readonly number[], keep: number): number[] {
  let length = 0;
  for (let i = trail.length - 2; i >= 2; i -= 2) {
    length += wayOf(trail[i]! - trail[i - 2]!, trail[i + 1]! - trail[i - 1]!);
    if (length >= keep) return trail.slice(i - 2);
  }
  return [...trail];
}
/** The trail with the next point. A point the way goes straight through is left out. */
export function extendTrail(trail: readonly number[], x: number, y: number): number[] {
  const n = trail.length;
  if (n >= 4) {
    const ax = trail[n - 4]!, ay = trail[n - 3]!, bx = trail[n - 2]!, by = trail[n - 1]!, length = Math.hypot(x - ax, y - ay);
    const forward = (bx - ax) * (x - bx) + (by - ay) * (y - by) >= 0;
    if (forward && length > 0 && Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length <= STRAIGHT) return [...trail.slice(0, -2), x, y];
  }
  return [...trail, x, y];
}

const keepOf = (links: readonly CartLink[]): number => (links.at(-1)?.behind ?? 0) + 40 * PX + BACK_ROOM;
/** The carts after the horse went on by `moved` (or back, when it is less than nothing). A cart comes along as soon as its ring is
 * reached: one that stood too close waits, and none ever jumps. */
function follow(trail: readonly number[], links: readonly CartLink[], moved: number, by: CartPuller): CartLink[] {
  const targets = wanted(trail, links, by);
  return links.map((link, i) => {
    const stood = link.behind + moved;
    if (moved <= 0) return placed(trail, link.kind, stood, link.rolled + moved);
    const behind = Math.max(targets[i]!, stood - 1.8 * moved);
    const now = Math.min(stood, behind);
    return placed(trail, link.kind, now, link.rolled + stood - now);
  });
}

/** Harnesses the horse before a cart that stands there: where the horse must stand, and the team. */
export function harness(cart: Pick<CartLink, 'kind' | 'x' | 'y' | 'heading' | 'rolled'>, by: CartPuller = 'horse'): { readonly horse: Vec2Fixed; readonly facing: Direction; readonly team: CartTeam } {
  const step = Math.round(cart.heading / 45) % 8, angle = step * Math.PI / 4, ux = Math.cos(angle), uy = -Math.sin(angle) * DEPTH;
  const far = (keepOf([]) + 60 * PX), tail = [cart.x - ux * far, cart.y - uy * far].map(Math.round);
  const straight = (way: number) => [...tail, Math.round(cart.x + ux * way), Math.round(cart.y + uy * way)];
  const behind = Math.round(wanted(straight(60 * PX), [cart], by)[0]!), trail = straight(behind);
  const x = trail[2]!, y = trail[3]!;
  return {
    horse: { x, y: Math.round(y + CART_GROUND) }, facing: cartDirection(step),
    team: { by, trail, facing: step, since: CART_TURN_WAY, links: [{ ...cart, heading: step * 45, behind }] },
  };
}
/** The team in one straight line behind a horse that stands there, as after a gate. */
export function lineUp(horse: Vec2Fixed, facing: number, links: readonly Pick<CartLink, 'kind' | 'rolled'>[], by: CartPuller = 'horse'): CartTeam {
  const angle = facing * Math.PI / 4, ground = horseGround(horse), far = 260 * PX;
  const trail = [ground.x - Math.cos(angle) * far, ground.y + Math.sin(angle) * DEPTH * far, ground.x, ground.y].map(Math.round);
  return { by, trail, facing, since: CART_TURN_WAY, links: links.map((link, i) => placed(trail, link.kind, wanted(trail, links, by)[i]!, link.rolled)) };
}
/** How far the ring of a standing cart may be from the ring it is hung on. */
export const COUPLE_REACH = 2.25 * TILE_SIZE_FIXED;
/** The place on the ground of a ring of a cart. */
export function cartRing({ kind, x, y, heading }: Pick<CartLink, 'kind' | 'x' | 'y' | 'heading'>, end: 'front' | 'back'): Vec2Fixed {
  const along = (end === 'front' ? CART_RINGS[kind].front : -CART_RINGS[kind].back) * PX, angle = heading * Math.PI / 180;
  return { x: x + Math.cos(angle) * along, y: y - Math.sin(angle) * along * DEPTH };
}
/** Hangs a cart that stands there behind the last one. The trail then goes on through it, so it leaves its place from where it stands. */
export function couple(team: CartTeam, cart: Pick<CartLink, 'kind' | 'x' | 'y' | 'heading' | 'rolled'>, reach = COUPLE_REACH): CartTeam | null {
  const last = team.links.at(-1);
  if (last === undefined || team.links.length >= CART_CHAIN) return null;
  const from = cartRing(last, 'back'), to = cartRing(cart, 'front');
  if (Math.hypot(from.x - to.x, from.y - to.y) > reach) return null;
  // The old trail as far as the back ring, then straight to the cart, and on behind it.
  const way = last.behind + CART_RINGS[last.kind].back * PX, kept: number[] = [];
  let left = way;
  for (let i = team.trail.length - 2; i >= 0; i -= 2) {
    kept.unshift(team.trail[i]!, team.trail[i + 1]!);
    if (i < 2) break;
    const length = wayOf(team.trail[i]! - team.trail[i - 2]!, team.trail[i + 1]! - team.trail[i - 1]!);
    if (length >= left) break;
    left -= length;
  }
  const ring = trailPoint(team.trail, way), angle = cart.heading * Math.PI / 180, far = BACK_ROOM + 60 * PX;
  const start = kept.length > 2 ? kept.slice(2) : kept;
  const tail = [cart.x - Math.cos(angle) * far, cart.y + Math.sin(angle) * DEPTH * far, cart.x, cart.y, ring.x, ring.y].map(Math.round);
  const trail = [...tail, ...start], behind = way + wayOf(ring.x - cart.x, ring.y - cart.y);
  return { ...team, trail, links: [...team.links, { ...cart, behind: Math.round(behind) }] };
}

/** Loads by how full the places are: 0 empty, 1 a little, 2 half, 3 heaped. */
export const cartLevel = (used: number, places: number): number => (used <= 0 ? 0 : used * 3 <= places ? 1 : used * 3 < places * 2 ? 2 : 3);
export interface Hauled { readonly level: number; readonly worn: boolean }
/** What a horse and a person made when the numbers of the carts were tried out. */
const TRIED_AT = { horse: 2_000, person: 1_000 } as const;
/**
 * Thousandths for a step. Every cart and every load makes it slower, the road makes it faster. A cart keeps its ratio to the horse without one, or to somebody
 * who walks with free hands, whatever the pace is.
 */
export function cartPace(by: 'horse' | 'person', carts: readonly Hauled[], onRoad: boolean, travel: Pick<TravelPace, 'horse' | 'walk'>): number {
  const { pace } = data, drag = carts.reduce((sum, { level }) => sum + pace.eachCart + level * pace.eachLevel, 0) * (by === 'person' ? 0.6 : 1);
  const base = Math.max(pace.least, pace[by] - drag);
  return Math.round(base * (onRoad ? 1 : pace.offRoad / 1000) * (carts.some(({ worn }) => worn) ? pace.worn / 1000 : 1) * (by === 'horse' ? travel.horse : travel.walk) / TRIED_AT[by]);
}
/** The grounds a cart rolls well on. */
export const isCartRoad = (biome: string | null | undefined): boolean => biome === 'dirt_terrace' || biome === 'paving';
/** Whether a cart needs repair after so much way. It never breaks, it only gets slow. */
export const cartWorn = (sinceRepair: number): boolean => sinceRepair >= data.wear.wayTiles * TILE_SIZE_FIXED;

export interface Drive { readonly player: PlayerState; readonly team: CartTeam; /** The cart that had no room. */ readonly stuck?: number }
const stand = (player: PlayerState, team: CartTeam, stuck?: number): Drive => ({
  player: { ...player, facing: cartDirection(team.facing), moving: false }, team, ...(stuck === undefined ? {} : { stuck }) });

function go(player: PlayerState, team: CartTeam, facing: number, map: CollisionMap, permille: number): Drive | null {
  const wide: CollisionMap = { ...map, ...(map.decks === undefined ? {} : { weight: 'cart' as const }), clearance: (to, from) => {
    if (map.clearance !== undefined && !map.clearance(to, from)) return false;
    const spot = horseGround(to);
    if (cartHasRoom(spot.x, spot.y, map, HORSE_HALF, to.deck)) return true;
    const old = from === undefined ? null : horseGround(from);
    return old !== null && !cartHasRoom(old.x, old.y, map, HORSE_HALF, from?.deck);
  } };
  const next = movePlayerAtSpeedPermille(player, cartDirection(facing), wide, permille);
  if (next.position.x === player.position.x && next.position.y === player.position.y) return null;
  const ground = horseGround(next.position), moved = wayOf(next.position.x - player.position.x, next.position.y - player.position.y);
  const trail = extendTrail(team.trail, ground.x, ground.y), links = onLevels(team.links, follow(trail, team.links, moved, team.by), map);
  const stuck = links.findIndex((link, i) => !cartHasRoom(link.x, link.y, map, CART_HALF, link.deck) && cartHasRoom(team.links[i]!.x, team.links[i]!.y, map, CART_HALF, team.links[i]!.deck));
  if (stuck >= 0) return stand(player, team, stuck);
  return { player: { ...next, moving: true }, team: { by: team.by, trail: cutTrail(trail, keepOf(links)), facing, links, since: Math.min(CART_TURN_WAY, (facing === team.facing ? team.since : 0) + moved) } };
}
/** Back along the trail, which was free when they came. */
function back(player: PlayerState, team: CartTeam, map: CollisionMap, permille: number): Drive | null {
  const way = 12 * permille / 1000, last = team.links.at(-1)!;
  if (lengthOf(team.trail) < last.behind + CART_RINGS[last.kind].back * PX + way) return null;
  const spot = trailPoint(team.trail, way), trail = [...team.trail];
  let left = way;
  while (trail.length > 4) {
    const n = trail.length, length = wayOf(trail[n - 2]! - trail[n - 4]!, trail[n - 1]! - trail[n - 3]!);
    if (length > left) break;
    trail.length = n - 2; left -= length;
  }
  trail[trail.length - 2] = Math.round(spot.x); trail[trail.length - 1] = Math.round(spot.y);
  const links = onLevels(team.links, follow(trail, team.links, -way, team.by).map((link, i) => ({ ...link, behind: team.links[i]!.behind }))
    .map(link => placed(trail, link.kind, link.behind, link.rolled)), map);
  if (links.some(link => !cartHasRoom(link.x, link.y, map, CART_HALF, link.deck))) return null;
  const n = trail.length, heading = Math.atan2(-(trail[n - 1]! - trail[n - 3]!) / DEPTH, trail[n - 2]! - trail[n - 4]!);
  const facing = ((Math.round(heading * 4 / Math.PI) % 8) + 8) % 8;
  // The horse backs over the ends of a deck as well.
  const place = { x: Math.round(spot.x), y: Math.round(spot.y + CART_GROUND) }, up = stepped<Standing>({ ...player.position, deck: player.deck === true }, place, map), walker = { ...player };
  delete (walker as { deck?: true }).deck;
  return { player: { ...walker, position: place, ...(up.deck === true ? { deck: true as const } : {}), facing: cartDirection(facing), moving: true }, team: { by: team.by, trail, facing, links, since: CART_TURN_WAY } };
}
/** Whether the horse has room for the whole bow. Else it would start to turn, back out, and start again. */
function roomToTurn(player: PlayerState, team: CartTeam, side: number, turns: number, map: CollisionMap, permille: number): boolean {
  let now: Drive = { player, team: { ...team, links: [] } };
  for (let turned = 1; turned <= turns; turned += 1) {
    do {
      const next = go(now.player, now.team, team.facing + side * turned & 7, map, permille);
      if (next === null) return false;
      now = next;
    } while (now.team.since < CART_TURN_WAY);
  }
  return true;
}
/**
 * One step of a horse with its carts. It turns by 45 degrees at a time and goes on a little in between, so to turn round it drives a bow.
 * Where there is no room for the bow it backs out the way it came. If a cart cannot follow, nobody moves.
 */
export function drive(player: PlayerState, team: CartTeam, direction: Direction | null, map: CollisionMap, permille: number): Drive {
  if (direction === null || team.links.length === 0) return stand(player, team);
  const turn = ((directionStep(direction) - team.facing) % 8 + 8) % 8;
  if (turn === 0) return go(player, team, team.facing, map, permille) ?? stand(player, team);
  const near = turn <= 4 ? 1 : -1, sides = turn === 4 ? [1, -1] : [near], sharp = Math.min(turn, 8 - turn) >= 3;
  if (team.since >= CART_TURN_WAY) for (const side of sides) {
    if (sharp && !roomToTurn(player, team, side, Math.min(turn, 8 - turn), map, permille)) continue;
    const turned = go(player, team, team.facing + side & 7, map, permille);
    if (turned !== null && turned.stuck === undefined) return turned;
  } else {
    const on = go(player, team, team.facing, map, permille);
    if (on !== null && on.stuck === undefined) return on;
  }
  // No room for the turn: straight on while the way there is not against what was asked for, or back.
  return (sharp ? back(player, team, map, permille) : go(player, team, team.facing, map, permille)) ?? stand(player, team);
}
