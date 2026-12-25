import { drawCart, drawCartBar, drawCartLantern, cartLantern, shaftPin, shownRing, type ShownCart } from '@orchard/engine/horse-cart-view';
import type { WorldDepthItem } from '@orchard/engine/renderer';
import type { PointLight } from '@orchard/engine/lighting';
import { biomeWalked, cartHoldNumber, FIXED_UNITS_PER_PIXEL as PX, TILE_SIZE_FIXED, type CollisionMap, type Direction, type PlayerState } from '@orchard/sim';
import {
  cartForItem, cartGivesWay, cartMayStand, cartObstacle, cartPace, cartRing, cartSpec, cartWorn, CART_CHAIN, CART_REPAIR, COUPLE_REACH, directionStep, drive, horseGround, isCartRoad,
  type CartKind, type CartLink, type CartTeam,
} from '@orchard/sim/horse-cart';
import { USUAL_TRAVEL_PACE, type TravelPace } from '@orchard/sim/travel-pace';
import type { HorseCart, HorseTeam, ShipHold } from '@orchard/world-bindings/types';
import type { FailureWording } from './failure-wording.js';
import { RemoteSnapshotBuffer, type MovementReplay } from './net/netcode.js';
import { interpolateFixedPosition } from './overworld-prediction.js';
import type { WorldInteraction } from './world-interactions.js';

/** Horse carts on the screen: the team one drives, the carts of others, what they look like and what E does at them. What is true is said by the world. */

export { cartHoldNumber };
const kindOf = (row: HorseCart): CartKind => cartSpec(row.kind)?.kind ?? 'farm';
const built = (row: HorseCart): boolean => row.step >= (cartSpec(row.kind)?.steps.length ?? 0);
const chainOf = (rows: readonly HorseCart[], lead: bigint): HorseCart[] => rows.filter(row => row.lead === lead).sort((a, b) => a.place - b.place);

/** The carts nobody drives, for everybody who walks. */
export function cartCollision(rows: readonly HorseCart[], map: CollisionMap, shared: boolean, tick: bigint): CollisionMap {
  const driven = new Set(rows.filter(row => row.driven).map(row => row.lead)), standing = rows.filter(row => !driven.has(row.lead) && !cartGivesWay(shared, row.authorityTick, tick));
  if (standing.length === 0) return map;
  const key = standing.map(({ id, x, y, heading }) => `${id}:${x}:${y}:${heading}`).join(';');
  if (last?.map !== map || last.key !== key) last = { map, key, result: { ...map, obstacles: [...map.obstacles ?? [], ...standing.map(cartObstacle)] } };
  return last.result;
}
let last: { readonly map: CollisionMap; readonly key: string; readonly result: CollisionMap } | undefined;

interface Pose { readonly x: number; readonly y: number; readonly heading: number; readonly rolled: number; readonly deck?: boolean | undefined }
/** The carts behind this player, moved with every step they take, before the world has said so. */
export class CartDriver implements MovementReplay {
  private team: CartTeam | null = null;
  private before: CartTeam | null = null;
  private row: HorseTeam | null = null;
  private chain: readonly HorseCart[] = [];
  private map: CollisionMap | null = null;
  private travel: TravelPace = USUAL_TRAVEL_PACE;
  private biome: (tileX: number, tileY: number) => string | null | undefined = () => null;
  /** The cart that stops all others, by its place, while one pushes on. */
  stuck: number | undefined;

  /** Once a tick, before anything moves. */
  update(row: HorseTeam | null, rows: readonly HorseCart[], player: PlayerState | null, map: CollisionMap, biome: (tileX: number, tileY: number) => string | null | undefined, travel: TravelPace): void {
    this.travel = travel; this.row = row; this.chain = row === null ? [] : chainOf(rows, row.lead); this.map = map; this.biome = biome;
    if (row === null || this.chain.length === 0) { this.team = this.before = null; this.stuck = undefined; return; }
    if (this.team?.links.length !== this.chain.length && player !== null) this.begin(player);
    this.before = this.team;
  }
  get active(): boolean { return this.team !== null; }
  /** Who pulls: hooves are heard before a horse, steps before a person. */
  get pulledBy(): CartTeam['by'] | undefined { return this.team?.by; }
  begin(at: PlayerState): void {
    const row = this.row, ground = horseGround(at.position);
    this.team = row === null || row.behind.length !== this.chain.length || row.trail.at(-2) !== ground.x || row.trail.at(-1) !== ground.y ? null : {
      by: row.person === undefined ? 'horse' : 'person', trail: row.trail, facing: row.facing, since: row.since,
      links: this.chain.map((cart, i): CartLink => ({ kind: kindOf(cart), x: cart.x, y: cart.y, heading: cart.heading, rolled: cart.rolled, behind: row.behind[i]!, ...(cart.deck ? { deck: true } : {}) })),
    };
  }
  step(player: PlayerState, direction: Direction | null): PlayerState {
    if (this.team === null || this.map === null) return { ...player, moving: false };
    const biome = biomeWalked(this.biome(Math.floor(player.position.x / TILE_SIZE_FIXED), Math.floor(player.position.y / TILE_SIZE_FIXED)), player, this.map);
    const next = drive(player, this.team, direction, this.map, cartPace(this.team.by, this.chain.map(cart => ({ level: cart.loadLevel, worn: cartWorn(cart.wear) })), isCartRoad(biome), this.travel));
    this.team = next.team; this.stuck = direction === null ? undefined : next.stuck;
    return next.player;
  }
  /** Where its carts are to be drawn between two ticks. */
  poses(alpha: number): ReadonlyMap<bigint, Pose> {
    const now = this.team, then = this.before ?? now, found = new Map<bigint, Pose>();
    now?.links.forEach((link, i) => {
      const was = then?.links[i] ?? link;
      found.set(this.chain[i]!.id, { ...interpolateFixedPosition(was, link, alpha), heading: link.heading, rolled: was.rolled + (link.rolled - was.rolled) * alpha, deck: was.deck === true || link.deck === true });
    });
    return found;
  }
}

/** The carts of others, as smooth as their horses. */
export class CartViews {
  private readonly buffers = new Map<bigint, { row: HorseCart; buffer: RemoteSnapshotBuffer; now?: Pose; then?: Pose }>();
  tick(rows: readonly HorseCart[], renderTick: number): void {
    const here = new Set<bigint>();
    for (const row of rows) {
      here.add(row.id);
      let seen = this.buffers.get(row.id);
      if (seen === undefined || seen.row.spaceId !== row.spaceId) { seen = { row, buffer: new RemoteSnapshotBuffer() }; this.buffers.set(row.id, seen); }
      if (seen.row !== row || seen.buffer.depth === 0) {
        seen.buffer.push({ authorityTick: row.authorityTick, x: row.x, y: row.y, facing: `${row.heading}:${row.rolled}`, actionKind: 'none', actionStartedTick: 0n, equippedKind: 'empty', equippedLit: true, deck: row.deck });
        seen.row = row;
      }
      const sample = seen.buffer.sample(renderTick);
      if (sample === null) continue;
      const [heading = 0, rolled = 0] = sample.facing.split(':').map(Number), now = { x: sample.x, y: sample.y, heading, rolled, deck: sample.deck };
      seen.then = seen.now ?? now; seen.now = now;
    }
    for (const id of this.buffers.keys()) if (!here.has(id)) this.buffers.delete(id);
  }
  pose(row: HorseCart, alpha: number): Pose {
    const seen = this.buffers.get(row.id);
    return seen?.now === undefined ? row : { ...interpolateFixedPosition(seen.then ?? seen.now, seen.now, alpha), heading: seen.now.heading, rolled: seen.now.rolled, deck: seen.now.deck };
  }
}

export interface PullerView { readonly x: number; readonly y: number; readonly facing: Direction; readonly hand: boolean }
export interface CartScene {
  readonly context: CanvasRenderingContext2D; readonly cameraX: number; readonly cameraY: number; readonly scale: number;
  readonly visible: (x: number, y: number) => boolean;
  /** `deck`: it is up on a deck. */
  readonly enqueue: (x: number, footY: number, item: WorldDepthItem, deck: boolean) => void;
  readonly light: (light: PointLight, y: number, deck: boolean) => void;
  /** The lantern burns when the lamps of the streets do. */
  readonly dark: boolean;
  /** Where whoever pulls this chain is drawn, in pixels. */
  readonly puller: (lead: HorseCart) => PullerView | null;
}
const stage = (row: HorseCart): ShownCart['built'] => (built(row) ? 'whole' : row.step === 0 ? 'site' : row.step === 1 ? 'wheels' : 'body');
export function enqueueCarts(rows: readonly HorseCart[], pose: (row: HorseCart) => Pose, scene: CartScene): void {
  const place = { cameraX: scene.cameraX, cameraY: scene.cameraY, zoom: scene.scale };
  for (const lead of rows) if (lead.place === 0) {
    const puller = lead.pulledBy === '' ? null : scene.puller(lead);
    let ring: readonly [number, number] | null = puller && shaftPin(puller.x, puller.y, puller.facing, puller.hand), ringFoot = puller?.y ?? 0;
    for (const row of chainOf(rows, lead.id)) {
      const at = pose(row), deck = at.deck === true, cart: ShownCart = { id: String(row.id), kind: kindOf(row), x: at.x / PX, y: at.y / PX, heading: at.heading, rolled: at.rolled / PX, loadKind: row.loadKind, loadLevel: row.loadLevel, built: stage(row), stands: row.place === 0 && puller === null };
      const seen = scene.visible(cart.x, cart.y), front = shownRing(cart, 'front'), from = ring;
      if (seen) scene.enqueue(cart.x, cart.y, { footY: cart.y, tie: `horse-cart:${row.id}`, draw: () => { drawCart(scene.context, cart, place); if (scene.dark) drawCartLantern(scene.context, cart, place); } }, deck);
      if (seen && from !== null && Math.hypot(from[0] - front[0], from[1] - front[1]) > 1) {
        scene.enqueue(front[0], Math.min(ringFoot, cart.y) + 0.3, { footY: Math.min(ringFoot, cart.y) + 0.3, tie: `horse-cart-bar:${row.id}`, draw: () => drawCartBar(scene.context, from, front, place) }, deck);
      }
      const lamp = scene.dark ? cartLantern(cart) : null;
      if (lamp !== null) scene.light({ worldX: lamp.x, worldY: lamp.y, radiusTiles: lamp.radiusTiles, color: { r: 255, g: 190, b: 96 }, strengthPerMille: 760, profile: 'flame' }, cart.y, deck);
      ring = shownRing(cart, 'back'); ringFoot = cart.y;
    }
  }
}
// --- what E does ---

export const CART_FAILURES: FailureWording = [
  ['cart_gone', 'The cart is no longer here'], ['cart_out_of_range', 'Go closer to the cart'], ['cart_not_yours', 'This cart belongs to somebody else'],
  ['cart_frame_missing', 'Select the frame of a cart first'], ['cart_too_many', 'You own as many carts as one person can look after'], ['cart_no_room', 'No room for a cart here'],
  ['cart_built', 'This cart is finished'], ['cart_parts_missing', 'You carry none of the parts it needs'], ['cart_unfinished', 'Finish the cart first'],
  ['cart_pulled', 'Let the horse out first'], ['cart_too_heavy', 'That takes a horse'], ['cart_pulls_already', 'Your horse already pulls a cart'],
  ['cart_stand_in_front', 'Stand in front of the cart'], ['cart_front_blocked', 'No room in front of the cart'], ['cart_not_pulled', 'Harness a horse first'],
  ['cart_chain_full', 'A horse pulls three carts, no more'], ['cart_too_far', 'Drive closer, with the back of your cart towards it'], ['cart_not_coupled', 'It hangs on nothing'],
  ['cart_sound', 'It needs no repair'], ['cart_coupled', 'Take it off the others first'], ['cart_not_empty', 'Empty the cart first'],
  ['cart_no_room_there', 'No room there for the carts. Let the horse out first'], ['cart_no_jump', 'Not with a cart behind you'], ['inventory_full', 'Not enough room in your bags'],
];
export interface CartHost {
  readonly rows: readonly HorseCart[];
  readonly holds: { get(boatId: bigint): ShipHold | undefined } | undefined;
  readonly player: { readonly x: number; readonly y: number; readonly facing: Direction };
  readonly riding: 'horse' | 'other' | null;
  /** The chain this player pulls. */
  readonly pulls: bigint | null;
  readonly handsFull: boolean;
  /** What is carried in both arms, if it goes into a cart. */
  readonly load: string | null;
  readonly selected: string;
  readonly map: CollisionMap;
  readonly count: (item: string) => number;
  readonly label: (item: string) => string;
  readonly act: (action: string, cart: bigint, done: string | null) => void;
  readonly place: (item: string, tileX: number, tileY: number) => void;
  readonly open: (cart: bigint) => void;
  readonly stow: (boatId: bigint) => void;
}
const HARNESS_REACH = 2.2 * TILE_SIZE_FIXED;
const near = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const parts = (needs: readonly { readonly item: string; readonly count: number }[], label: (item: string) => string): string => needs.map(({ item, count }) => `${count} ${label(item)}`).join(', ');
const STEP: Readonly<Record<Direction, readonly [number, number]>> = { right: [1, 0], upRight: [1, -1], up: [0, -1], upLeft: [-1, -1], left: [-1, 0], downLeft: [-1, 1], down: [0, 1], downRight: [1, 1] };

/** Everything E does at carts now. At the front one takes the shafts, at the back one hangs on or off, and in the middle one loads. */
export function cartInteractions(host: CartHost): WorldInteraction<never>[] {
  const { rows, player, riding, pulls } = host, found: WorldInteraction<never>[] = [], foot = { x: player.x, y: player.y - 4 * PX };
  const offer = (id: string, at: { readonly x: number; readonly y: number }, reach: number, prompt: string, activate: () => void, more: Partial<WorldInteraction<never>> = {}) => {
    if (near(at, foot) <= reach) found.push({ kind: 'horse_cart', stableId: `horse-cart:${id}`, x: at.x, y: at.y + 4 * PX, priority: -1, prompt, activate, ...more });
  };
  if (riding === 'other') return [];
  const chain = pulls === null ? [] : chainOf(rows, pulls), back = chain.length === 0 ? null : cartRing({ ...chain.at(-1)!, kind: kindOf(chain.at(-1)!) }, 'back');
  for (const row of rows) {
    const mine = host.holds?.get(cartHoldNumber(row.id)) !== undefined, kind = kindOf(row), spec = cartSpec(kind)!, front = cartRing({ ...row, kind }, 'front');
    if (riding === 'horse') {
      if (!mine || !built(row) || row.place !== 0 || row.pulledBy !== '') continue;
      // Where the rider is, as getting off is: in front of a cart that waits, E is for the shafts. Two tiles further on it is for getting off again.
      if (pulls === null) {
        if (near(front, foot) <= HARNESS_REACH) found.push({ kind: 'horse_cart', stableId: `horse-cart:${row.id}:hitch`, x: player.x, y: player.y, priority: -2, exclusive: true, prompt: '[E] Harness the horse', activate: () => host.act('hitch', row.id, 'The horse is in the shafts') });
      } else if (back !== null && near(back, front) <= COUPLE_REACH && chain.length < CART_CHAIN) {
        found.push({ kind: 'horse_cart', stableId: `horse-cart:${row.id}:couple`, x: player.x, y: player.y, priority: -1, exclusive: true, prompt: `[E] Hang on the ${spec.name}`, activate: () => host.act('couple', row.id, `${spec.name} hung on`) });
      }
      continue;
    }
    if (pulls !== null) {
      if (row.id === pulls) found.push({ kind: 'horse_cart', stableId: 'horse-cart:let-go', x: player.x, y: player.y, priority: -1, exclusive: true, prompt: '[E] Let go of the shafts', activate: () => host.act('unhitch', row.id, null) });
      continue;
    }
    if (!built(row)) {
      const needs = (spec.steps[row.step]?.parts ?? []).map(({ item, count }, i) => ({ item, count: count - (row.brought[i] ?? 0) })).filter(({ count }) => count > 0);
      const has = needs.some(({ item }) => host.count(item) > 0), step = `${spec.steps[row.step]?.name ?? ''} (${row.step + 1} of ${spec.steps.length})`;
      offer(`${row.id}:build`, row, 3 * TILE_SIZE_FIXED, `${has ? '[E] Put in' : 'Still needed'}: ${parts(needs, host.label)}. ${step}`, () => { if (has) host.act('build', row.id, null); });
      continue;
    }
    if (host.load !== null) { if (mine) offer(`${row.id}:stow`, row, 2.4 * TILE_SIZE_FIXED, `[E] Load ${host.load}`, () => host.stow(cartHoldNumber(row.id))); continue; }
    if (host.handsFull) continue;
    const worn = cartWorn(row.wear), mend = CART_REPAIR.every(({ item, count }) => host.count(item) >= count);
    const wants = `Worn wheels: ${parts(CART_REPAIR, host.label)} mend them`;
    if (worn && mend) offer(`${row.id}:repair`, row, 2 * TILE_SIZE_FIXED, `[E] Repair with ${parts(CART_REPAIR, host.label)}`, () => host.act('repair', row.id, 'As good as new'));
    else if (worn && !mine) offer(`${row.id}:repair`, row, 2 * TILE_SIZE_FIXED, wants, () => undefined);
    if (!mine) continue;
    if (!worn || !mend) {
      const apart = host.selected === 'hammer' && row.loadLevel === 0 && row.pulledBy === '';
      offer(`${row.id}:open`, row, 2 * TILE_SIZE_FIXED, `${apart ? `[E] Take the ${spec.name} apart` : `[E] Open the ${spec.name}`}${worn ? `. ${wants}` : ''}`, () => (apart ? host.act('dismantle', row.id, 'Taken apart') : host.open(row.id)));
    }
    if (row.place > 0) offer(`${row.id}:uncouple`, front, 1.4 * TILE_SIZE_FIXED, '[E] Take the cart off', () => host.act('uncouple', row.id, 'Taken off'));
    else if (row.pulledBy === 'horse' && !row.driven) offer(`${row.id}:unhitch`, front, 1.4 * TILE_SIZE_FIXED, '[E] Let the horse out', () => host.act('unhitch', row.id, 'The horse is free'));
    else if (row.pulledBy === '') offer(`${row.id}:pull`, front, 1.4 * TILE_SIZE_FIXED, chainOf(rows, row.lead).length > 1 ? 'Too heavy to pull by hand' : '[E] Take the shafts', () => { if (chainOf(rows, row.lead).length === 1) host.act('hitch', row.id, null); });
  }
  const frame = riding === null && pulls === null && !host.handsFull ? cartForItem(host.selected) : null;
  if (frame !== null) {
    const [dx, dy] = STEP[player.facing], tileX = Math.floor(foot.x / TILE_SIZE_FIXED) + dx * 2, tileY = Math.floor(foot.y / TILE_SIZE_FIXED) + dy * 2;
    const spot = { kind: frame.kind, x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED, heading: directionStep(player.facing) * 45 }, free = cartMayStand(spot, host.map);
    found.push({ kind: 'horse_cart', stableId: 'horse-cart:place', x: player.x, y: player.y, last: true, prompt: free ? `[E] Build a ${frame.name} here` : 'No room for a cart in front of you', activate: () => { if (free) host.place(frame.item, tileX, tileY); } });
  }
  return found;
}
