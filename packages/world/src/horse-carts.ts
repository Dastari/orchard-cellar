import { CART_HOLD_BASE, cartHoldNumber, deckAt, sameLevel, FIXED_UNITS_PER_PIXEL, SURVIVAL_CHUNK_TILES, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle, type ContentRegistry, type Direction, type ItemStack, type PlayerState } from '@orchard/sim';
import {
  cartForItem, cartGivesWay, cartHasRoom, cartLevel, cartMayStand, cartObstacle, cartPace, cartSpec, cartWorn, CART_CHAIN, CART_REPAIR, CARTS_OWNED, couple, COUPLE_REACH, directionStep, drive, harness, HITCHING_RAIL, horseGround, isCartRoad, lineUpWithRoom,
  type CartKind, type CartLink, type CartPart, type CartPuller, type CartTeam,
} from '@orchard/sim/horse-cart';
import { CART_LOAD_TICKS, serviceCart } from '@orchard/sim/cart-loading';
import type { TravelPace } from '@orchard/sim/travel-pace';
import { table, t } from 'spacetimedb/server';
import { ownHold, recoverShipCargo } from './ship-cargo.js';
import { openHold, writeHold, type HoldCell } from './filled-containers.js';
import { caughtUp, workshopRow, workshopSite, type WorkshopStore } from './workshop.js';
import type { WorldReducerContext } from './index.js';

/**
 * Horse carts (wiki: Decisions/Craft-D5, Art/Art Bible/Horse Carts). The rules of driving are `@orchard/sim/horse-cart`.
 *
 * Everybody sees the carts. What lies in one is a `ship_hold`, as in a ship, under the number `cartHoldNumber`; that row also says
 * whose cart it is. Errors are plain `Error(code)`; the world rethrows them as `SenderError`.
 */
export const horse_cart = table(
  { name: 'horse_cart', public: true, indexes: [{ accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] }, { accessor: 'by_lead', algorithm: 'btree', columns: ['lead'] }] },
  {
    id: t.u64().primaryKey().autoInc(),
    kind: t.string(),
    /** Steps of the building that are done, and what has been brought for the next one, in the order of its parts. */
    step: t.u8(), brought: t.array(t.u16()),
    spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
    /** The ground under the axle. */
    x: t.i32(), y: t.i32(), heading: t.u16(), rolled: t.i32(),
    /** The first cart of its chain, itself when it stands alone, and its place in it. */
    lead: t.u64(), place: t.u8(),
    /** Only for the first cart: `horse` or `person` when somebody is in the shafts, and whether that one is being ridden. */
    pulledBy: t.string(), horseId: t.u64(), driven: t.bool(),
    /** What one sees on it: hay, crops, boxes, barrels or mixed, and how much. */
    loadKind: t.string(), loadLevel: t.u8(),
    /** Way since the last repair. */
    wear: t.u32(),
    /** When it last rolled. */
    authorityTick: t.u64(),
    /** Whether it stands on a deck above open ground. */
    deck: t.bool().default(false),
  },
);
/** The team of a pulled chain: its trail, for whoever drives it. Gone when the horse is let out. */
export const horse_team = table(
  { name: 'horse_team', public: true, indexes: [{ accessor: 'by_person', algorithm: 'btree', columns: ['person'] }, { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] }] },
  {
    lead: t.u64().primaryKey(),
    /** The horse in the shafts, or a number of its own for a person. */
    horseId: t.u64().unique(), person: t.option(t.identity()),
    spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
    trail: t.array(t.i32()), facing: t.u8(), since: t.u16(), behind: t.array(t.i32()),
  },
);

type Db = WorldReducerContext['db'];
type Identity = WorldReducerContext['sender'];
export type CartRow = NonNullable<ReturnType<Db['horse_cart']['id']['find']>>;
type TeamRow = NonNullable<ReturnType<Db['horse_team']['lead']['find']>>;
type CartDb = Pick<Db, 'horse_cart' | 'horse_team'>;
type HoldDb = CartDb & Parameters<typeof ownHold>[0];
function fail(code: string): never { throw new Error(code); }

export { CART_HOLD_BASE, cartHoldNumber };
export const cartOfHold = (boatId: bigint): bigint | null => (boatId >= CART_HOLD_BASE ? boatId - CART_HOLD_BASE : null);
/** A person in the shafts has no horse. Their team is found by the number of the cart, above every animal. */
const PERSON_BASE = 1n << 52n;

const chunk = (fixed: number): number => Math.floor(fixed / (TILE_SIZE_FIXED * SURVIVAL_CHUNK_TILES));
const kindOf = (row: CartRow): CartKind => cartSpec(row.kind)?.kind ?? 'farm';
const linkOf = (row: CartRow, behind = 0): CartLink => ({ kind: kindOf(row), x: row.x, y: row.y, heading: row.heading, rolled: row.rolled, behind, ...(row.deck ? { deck: true } : {}) });
export const chainOf = (db: Pick<Db, 'horse_cart'>, lead: bigint): CartRow[] => [...db.horse_cart.by_lead.filter(lead)].sort((a, b) => a.place - b.place);
export const cartBuilt = (row: Pick<CartRow, 'kind' | 'step'>): boolean => row.step >= (cartSpec(row.kind)?.steps.length ?? 0);
const moved = (row: CartRow, spaceId: number, { x, y, heading, rolled, deck }: CartLink): CartRow => ({ ...row, spaceId, x, y, heading, rolled, deck: deck === true, chunkX: chunk(x), chunkY: chunk(y) });

const teamOf = (row: TeamRow, chain: readonly CartRow[]): CartTeam => ({
  by: row.person === undefined ? 'horse' : 'person', trail: row.trail, facing: row.facing, since: row.since, links: chain.map((cart, i) => linkOf(cart, row.behind[i] ?? 0)),
});
const teamRow = ({ trail, facing, since, links }: CartTeam, spaceId: number) => ({ spaceId, chunkX: chunk(trail.at(-2)!), chunkY: chunk(trail.at(-1)!), trail: [...trail], facing, since: Math.round(since), behind: links.map(({ behind }) => behind) });

/** Lets the horse or the person out. The carts stay where they stand, hung to each other. */
export function letOut(db: CartDb, lead: bigint): void {
  db.horse_team.lead.delete(lead);
  const cart = db.horse_cart.id.find(lead);
  if (cart !== null && cart.pulledBy !== '') db.horse_cart.id.update({ ...cart, pulledBy: '', horseId: 0n, driven: false });
}
/** Whoever pulled by hand and went away has let go. */
export function letOutAbsent(db: CartDb, here: (identity: Identity) => boolean): void {
  for (const row of [...db.horse_team.iter()]) if (row.person !== undefined && !here(row.person)) letOut(db, row.lead);
}
/** Somebody mounts or leaves the horse in the shafts. */
export function setDriven(db: CartDb, horseId: bigint, driven: boolean): void {
  const team = db.horse_team.horseId.find(horseId), cart = team === null ? null : db.horse_cart.id.find(team.lead);
  if (cart !== null && cart.driven !== driven) db.horse_cart.id.update({ ...cart, driven });
}
/** A horse in the shafts stays where it is until somebody rides on. One that fell is out of them. */
export function standsInShafts(db: CartDb, npc: { readonly id: bigint; readonly health: number }): boolean {
  const team = db.horse_team.horseId.find(npc.id);
  if (team === null) return false;
  if (npc.health > 0) { setDriven(db, npc.id, false); return true; }
  letOut(db, team.lead);
  return false;
}
/** What an unridden horse does that somebody has tied to a rail: it stays. */
export const TIED = 'tied';
/** Whether a hitching rail stands within reach of this place. */
export function railBeside(db: Pick<Db, 'world_placeable'>, { spaceId, x, y }: { readonly spaceId: number; readonly x: number; readonly y: number }): boolean {
  const { object, wide, reachTiles } = HITCHING_RAIL, reach = reachTiles * TILE_SIZE_FIXED, away = (at: number, from: number, size: number) => Math.max(from - at, 0, at - from - size);
  for (let chunkY = chunk(y - reach); chunkY <= chunk(y + reach); chunkY += 1) for (let chunkX = chunk(x - reach) - 1; chunkX <= chunk(x + reach); chunkX += 1) {
    for (const row of db.world_placeable.by_chunk.filter([spaceId, chunkX, chunkY])) {
      if (row.kind === object && row.carriedBy === undefined
        && Math.hypot(away(x, row.tileX * TILE_SIZE_FIXED, wide * TILE_SIZE_FIXED), away(y, row.tileY * TILE_SIZE_FIXED, TILE_SIZE_FIXED)) <= reach) return true;
    }
  }
  return false;
}
/** A tied horse waits. Whether its rail still stands is looked up every ten seconds; without it the horse is loose. */
export const staysTied = (db: Pick<Db, 'world_placeable'>, npc: { readonly id: bigint; readonly spaceId: number; readonly x: number; readonly y: number; readonly health: number; readonly wanderDirection: string }, tick: bigint): boolean =>
  npc.wanderDirection === TIED && npc.health > 0 && ((tick + npc.id) % 200n !== 0n || railBeside(db, npc));
/** Whether this horse is between the shafts of somebody else's cart. */
export function harnessedForAnother(db: HoldDb, horseId: bigint, actor: Identity): boolean {
  const team = db.horse_team.horseId.find(horseId);
  return team !== null && ownHold(db, actor, cartHoldNumber(team.lead)) === null;
}

// --- driving ---

export interface Haul {
  /** One step of movement for whoever pulls. */
  step(player: PlayerState, direction: Direction | 'idle', map: CollisionMap, biome: string | null | undefined): PlayerState;
  /** Writes the carts where they are now. */
  store(): void;
}
const teamFor = (db: CartDb, identity: Identity, mountId: bigint | null): TeamRow | null => {
  if (mountId !== null) return db.horse_team.horseId.find(mountId);
  for (const row of db.horse_team.by_person.filter(identity)) return row;
  return null;
};
export const pullsCart = (db: CartDb, identity: Identity, mountId: bigint | null): bigint | null => teamFor(db, identity, mountId)?.lead ?? null;
/** The carts behind this player, or null. If the player is no longer where the shafts are (thrown, called home, carried off), they are let out. */
export function haulOf(db: CartDb, at: { readonly identity: Identity; readonly x: number; readonly y: number; readonly spaceId: number }, mountId: bigint | null, tick: bigint, travel: TravelPace): Haul | null {
  const row = teamFor(db, at.identity, mountId);
  if (row === null) return null;
  const chain = chainOf(db, row.lead), ground = horseGround(at), by: CartPuller = row.person === undefined ? 'horse' : 'person';
  if (chain.length === 0 || chain[0]!.spaceId !== at.spaceId || row.trail.at(-2) !== ground.x || row.trail.at(-1) !== ground.y) { letOut(db, row.lead); return null; }
  const start = teamOf(row, chain), hauled = chain.map(cart => ({ level: cart.loadLevel, worn: cartWorn(cart.wear) }));
  let team = start;
  return {
    step(player, direction, map, biome) {
      const next = drive(player, team, direction === 'idle' ? null : direction, map, cartPace(by, hauled, isCartRoad(biome), travel));
      team = next.team;
      return next.player;
    },
    store() {
      if (team === start) return;
      db.horse_team.lead.update({ ...row, ...teamRow(team, at.spaceId) });
      chain.forEach((cart, i) => {
        const link = team.links[i]!;
        if (link.x !== cart.x || link.y !== cart.y || link.heading !== cart.heading || link.rolled !== cart.rolled || (link.deck === true) !== cart.deck) {
          db.horse_cart.id.update({ ...moved(cart, at.spaceId, link), wear: Math.min(0xffff_ffff, cart.wear + Math.abs(link.rolled - cart.rolled)), authorityTick: tick });
        }
      });
    },
  };
}

/** Through a gate to another land, or to another place: the carts stand in line behind, or this answers false and nothing changed. */
export function carryTeam(db: CartDb, identity: Identity, mountId: bigint | null, to: { readonly spaceId: number; readonly x: number; readonly y: number; readonly facing: Direction }, map: CollisionMap, write = true): boolean {
  const row = teamFor(db, identity, mountId);
  if (row === null) return true;
  const chain = chainOf(db, row.lead), team = lineUpWithRoom(to, directionStep(to.facing), chain.map(cart => linkOf(cart)), map, row.person === undefined ? 'horse' : 'person');
  if (team === null) return false;
  if (write) {
    db.horse_team.lead.update({ ...row, ...teamRow(team, to.spaceId) });
    chain.forEach((cart, i) => db.horse_cart.id.update(moved(cart, to.spaceId, team.links[i]!)));
  }
  return true;
}

/** Carts that nobody drives stand in the way of others, on shared land only for a while. One left on a deck lets people by: what stands in the way is
 * known for the ground only. */
export function cartObstacles(rows: Iterable<CartRow>, shared: boolean, tick: bigint): CollisionObstacle[] {
  const driven = new Set<bigint>(), standing: CartRow[] = [];
  for (const row of rows) { if (row.driven) driven.add(row.lead); standing.push(row); }
  return standing.filter(({ lead, authorityTick, deck }) => !deck && !driven.has(lead) && !cartGivesWay(shared, authorityTick, tick)).map(cartObstacle);
}

// --- what a player does with a cart ---

export interface CartHands {
  readonly identity: Identity;
  readonly position: { readonly x: number; readonly y: number; readonly deck?: boolean; readonly spaceId: number; readonly facing: Direction };
  /** The horse this player rides, or null. Anything else one can ride counts as `other`. */
  readonly horse: { readonly id: bigint } | null;
  readonly busy: boolean;
  readonly tick: bigint;
  readonly map: CollisionMap;
  /** Whether one may put things down here. Throws when not. */
  mayBuild(): void;
  count(item: string): number;
  /** Takes things from what the player carries; the caller has counted them. */
  take(parts: readonly CartPart[]): void;
  give(stacks: readonly ItemStack[]): void;
  /** Puts player and horse on this place. */
  stand(x: number, y: number, facing: Direction): void;
}
const REACH = 3.2 * TILE_SIZE_FIXED;
/** What is still missing for the next step of a building, in the order of its parts. */
export function cartNeeds(row: Pick<CartRow, 'kind' | 'step' | 'brought'>): CartPart[] {
  return (cartSpec(row.kind)?.steps[row.step]?.parts ?? []).map(({ item, count }, i) => ({ item, count: count - (row.brought[i] ?? 0) }));
}
const near = (hands: CartHands, row: CartRow): boolean => row.spaceId === hands.position.spaceId && Math.hypot(row.x - hands.position.x, row.y + 4 * FIXED_UNITS_PER_PIXEL - hands.position.y) <= REACH;
function reachable(db: CartDb, hands: CartHands, id: bigint): CartRow {
  const row = db.horse_cart.id.find(id);
  if (row === null) fail('cart_gone');
  if (!near(hands, row) || !sameLevel(hands.position, row, hands.map)) fail('cart_out_of_range');
  return row;
}
const own = (db: HoldDb, hands: CartHands, row: CartRow): void => { if (ownHold(db, hands.identity, cartHoldNumber(row.id)) === null) fail('cart_not_yours'); };
const onFoot = (hands: CartHands): void => { if (hands.busy) fail('hands_occupied'); if (hands.horse !== null) fail('mounted_action_forbidden'); };

export function placeCart(db: HoldDb & Pick<Db, 'ship_hold'>, hands: CartHands, item: string, tileX: number, tileY: number): bigint {
  onFoot(hands);
  hands.mayBuild();
  const spec = cartForItem(item);
  if (spec === null || hands.count(item) < 1) fail('cart_frame_missing');
  if ([...db.ship_hold.by_owner.filter(hands.identity)].filter(({ boatId }) => cartOfHold(boatId) !== null).length >= CARTS_OWNED) fail('cart_too_many');
  const place = { kind: spec.kind, x: (tileX + 0.5) * TILE_SIZE_FIXED, y: (tileY + 0.5) * TILE_SIZE_FIXED, heading: directionStep(hands.position.facing) * 45, rolled: 0 };
  if (Math.hypot(place.x - hands.position.x, place.y - hands.position.y) > REACH) fail('cart_out_of_range');
  if (deckAt(hands.map, tileX, tileY) !== undefined || !cartMayStand(place, hands.map)) fail('cart_no_room');
  hands.take([{ item, count: 1 }]);
  const row = db.horse_cart.insert({
    id: 0n, kind: spec.kind, step: 0, brought: [], spaceId: hands.position.spaceId, chunkX: chunk(place.x), chunkY: chunk(place.y),
    x: place.x, y: place.y, heading: place.heading, rolled: 0, lead: 0n, place: 0, pulledBy: '', horseId: 0n, driven: false, loadKind: '', loadLevel: 0, wear: 0, authorityTick: hands.tick, deck: false,
  });
  db.horse_cart.id.update({ ...row, lead: row.id });
  openHold(db, db.ship_hold.insert({ id: 0n, boatId: cartHoldNumber(row.id), owner: hands.identity, capacity: spec.places, cells: [], container: undefined }), `cart_${spec.kind}`);
  return row.id;
}
/** Puts in what one carries of the parts for the next step. Whoever stands by may help. */
export function buildCart(db: CartDb, hands: CartHands, id: bigint): void {
  onFoot(hands);
  const row = reachable(db, hands, id);
  if (cartBuilt(row)) fail('cart_built');
  const needs = cartNeeds(row), brings = needs.map(({ item, count }) => ({ item, count: Math.min(count, hands.count(item)) }));
  if (brings.every(({ count }) => count === 0)) fail('cart_parts_missing');
  hands.take(brings.filter(({ count }) => count > 0));
  const done = needs.every(({ count }, i) => brings[i]!.count === count);
  db.horse_cart.id.update({ ...row, step: row.step + Number(done), brought: done ? [] : needs.map((_, i) => (row.brought[i] ?? 0) + brings[i]!.count) });
}
function ready(db: HoldDb, hands: CartHands, id: bigint): CartRow[] {
  const row = reachable(db, hands, id);
  own(db, hands, row);
  const chain = chainOf(db, row.lead);
  if (chain.some(cart => !cartBuilt(cart))) fail('cart_unfinished');
  if (chain[0]?.pulledBy !== '') fail('cart_pulled');
  return chain;
}
/** Into the shafts of the first cart of this chain: the horse one rides, or oneself. */
export function hitchCart(db: HoldDb, hands: CartHands, id: bigint): void {
  if (hands.busy) fail('hands_occupied');
  const chain = ready(db, hands, id), lead = chain[0]!, by: CartPuller = hands.horse === null ? 'person' : 'horse';
  if (by === 'person' && chain.length > 1) fail('cart_too_heavy');
  if (pullsCart(db, hands.identity, hands.horse?.id ?? null) !== null) fail('cart_pulls_already');
  const put = harness(linkOf(lead), by), ground = horseGround(put.horse), others = { ...hands.map, obstacles: withoutCarts(hands.map, chain) };
  if (Math.hypot(put.horse.x - hands.position.x, put.horse.y - hands.position.y) > REACH) fail('cart_stand_in_front');
  if (!cartHasRoom(ground.x, ground.y, others)) fail('cart_front_blocked');
  let team: CartTeam | null = put.team;
  for (const cart of chain.slice(1)) team = team && couple(team, linkOf(cart), Infinity);
  if (team === null) fail('cart_pulled');
  hands.stand(put.horse.x, put.horse.y, put.facing);
  const horseId = hands.horse?.id ?? PERSON_BASE + lead.id;
  db.horse_team.insert({ lead: lead.id, horseId, person: by === 'person' ? hands.identity : undefined, ...teamRow(team, hands.position.spaceId) });
  db.horse_cart.id.update({ ...lead, pulledBy: by, horseId: hands.horse?.id ?? 0n, driven: true });
}
/** A collision map says nothing about what an obstacle is, so carts are found again by their place. */
function withoutCarts(map: CollisionMap, chain: readonly CartRow[]): CollisionObstacle[] {
  const own = new Set(chain.map(cart => JSON.stringify(cartObstacle(cart))));
  return (map.obstacles ?? []).filter(obstacle => !own.has(JSON.stringify(obstacle)));
}
export function unhitchCart(db: HoldDb, hands: CartHands, id: bigint): void {
  const row = reachable(db, hands, id);
  own(db, hands, row);
  if (db.horse_team.lead.find(row.lead) === null) fail('cart_not_pulled');
  letOut(db, row.lead);
}
/** Hangs a standing cart, with what hangs on it, behind the carts one pulls. */
export function coupleCart(db: HoldDb, hands: CartHands, id: bigint): void {
  const row = teamFor(db, hands.identity, hands.horse?.id ?? null);
  if (row === null) fail('cart_not_pulled');
  if (row.person !== undefined) fail('cart_too_heavy');
  const target = db.horse_cart.id.find(id);
  if (target === null) fail('cart_gone');
  own(db, hands, target);
  const added = chainOf(db, target.lead), chain = chainOf(db, row.lead);
  if (target.lead === row.lead || added[0]?.pulledBy !== '' || added.some(cart => !cartBuilt(cart)) || added[0].spaceId !== hands.position.spaceId) fail('cart_pulled');
  if (chain.length + added.length > CART_CHAIN) fail('cart_chain_full');
  let team: CartTeam | null = teamOf(row, chain);
  for (const [i, cart] of added.entries()) team = team && couple(team, linkOf(cart), i === 0 ? COUPLE_REACH : Infinity);
  if (team === null) fail('cart_too_far');
  db.horse_team.lead.update({ ...row, ...teamRow(team, hands.position.spaceId) });
  added.forEach((cart, i) => db.horse_cart.id.update({ ...cart, lead: row.lead, place: chain.length + i }));
}
/** Takes this cart off the one before it. What hangs behind it stays with it. */
export function uncoupleCart(db: HoldDb, hands: CartHands, id: bigint): void {
  const row = reachable(db, hands, id);
  own(db, hands, row);
  if (row.place === 0) fail('cart_not_coupled');
  const team = db.horse_team.lead.find(row.lead);
  for (const cart of chainOf(db, row.lead)) if (cart.place >= row.place) db.horse_cart.id.update({ ...cart, lead: row.id, place: cart.place - row.place });
  if (team !== null) db.horse_team.lead.update({ ...team, behind: team.behind.slice(0, row.place) });
}
export function repairCart(db: CartDb, hands: CartHands, id: bigint): void {
  const row = reachable(db, hands, id);
  if (hands.busy) fail('hands_occupied');
  if (!cartBuilt(row) || row.wear === 0) fail('cart_sound');
  if (CART_REPAIR.some(({ item, count }) => hands.count(item) < count)) fail('cart_parts_missing');
  hands.take(CART_REPAIR);
  db.horse_cart.id.update({ ...row, wear: 0 });
}
/** Everything that went into an empty cart comes back. */
export function takeCartApart(db: HoldDb & Pick<Db, 'ship_hold'>, hands: CartHands, id: bigint): void {
  onFoot(hands);
  const row = reachable(db, hands, id);
  own(db, hands, row);
  if (chainOf(db, row.lead).length > 1) fail('cart_coupled');
  if (row.pulledBy !== '') fail('cart_pulled');
  const hold = db.ship_hold.boatId.find(cartHoldNumber(row.id));
  if (hold !== null && ownHold(db, hands.identity, cartHoldNumber(row.id))!.cells.length > 0) fail('cart_not_empty');
  const spec = cartSpec(row.kind), back = new Map<string, number>(spec === null ? [] : [[spec.item, 1]]);
  spec?.steps.forEach(({ parts }, step) => parts.forEach(({ item, count }, i) => {
    const put = step < row.step ? count : step === row.step ? row.brought[i] ?? 0 : 0;
    if (put > 0) back.set(item, (back.get(item) ?? 0) + put);
  }));
  hands.give([...back].map(([itemKind, quantity]) => ({ itemKind, quantity })));
  recoverShipCargo(db, cartHoldNumber(row.id));
  db.horse_cart.id.delete(row.id);
}

/** The hold of a cart one stands beside, or whose horse one rides. Only its owner may look in. */
export function cartHold(db: HoldDb, identity: Identity, position: { readonly x: number; readonly y: number; readonly spaceId: number } | null, holdId: bigint) {
  const row = db.ship_hold.id.find(holdId), cart = row === null ? null : db.horse_cart.id.find(cartOfHold(row.boatId) ?? 0n);
  if (row === null || cart === null || position === null || !cartBuilt(cart) || cart.spaceId !== position.spaceId
    || Math.hypot(cart.x - position.x, cart.y - position.y) > 2 * REACH) return null;
  return ownHold(db, identity, row.boatId);
}
/** What one sees of a load: the sort most of it is of, or mixed. */
export function loadLook(registry: ContentRegistry, cells: readonly { readonly itemKind: string }[], places: number): { readonly loadKind: string; readonly loadLevel: number } {
  const counts = new Map<string, number>();
  for (const { itemKind } of cells) {
    const tags = registry.items.get(`item:${itemKind}`)?.tags ?? [];
    const sort = /barrel|cask|keg/u.test(itemKind) ? 'barrels' : /hay|straw|fodder/u.test(itemKind) ? 'hay'
      : tags.some(tag => /crop|fruit|vegetable|grain|produce|mushroom|herb/u.test(tag)) ? 'crops' : 'boxes';
    counts.set(sort, (counts.get(sort) ?? 0) + 1);
  }
  const [most] = [...counts].sort((a, b) => b[1] - a[1]);
  return { loadKind: most === undefined ? '' : most[1] * 10 >= cells.length * 7 ? most[0] : 'mixed', loadLevel: cartLevel(cells.length, places) };
}
export function showLoad(db: CartDb, registry: ContentRegistry, hold: { readonly boatId: bigint; readonly capacity: number }, cells: readonly { readonly itemKind: string }[]): void {
  const row = db.horse_cart.id.find(cartOfHold(hold.boatId) ?? 0n);
  if (row === null) return;
  const look = loadLook(registry, cells, hold.capacity);
  if (look.loadKind !== row.loadKind || look.loadLevel !== row.loadLevel) db.horse_cart.id.update({ ...row, ...look });
}

/** So long after its last turn of a wheel a cart stands. */
const CART_RESTS = 20n;
/** The carts that stand at workshops of their owners are filled by loaders and emptied by hoppers, every two seconds while somebody is there. */
export function serviceCarts(
  db: HoldDb, registry: ContentRegistry, spaces: Iterable<number>, tick: bigint,
  storeOf: (spaceId: number) => WorkshopStore | null | undefined, theirs: (spaceId: number, owner: Identity) => boolean,
): void {
  for (const spaceId of spaces) {
    if ((tick + BigInt(spaceId) * 2n) % BigInt(CART_LOAD_TICKS) !== 0n) continue;
    const carts = [...db.horse_cart.by_chunk.filter(spaceId)].filter(cart => cartBuilt(cart) && tick - cart.authorityTick >= CART_RESTS);
    const store = carts.length === 0 ? null : storeOf(spaceId);
    if (!store?.row || !store.site.automated) continue;
    let state: ReturnType<typeof caughtUp> | null = null, moved = false;
    for (const cart of carts) {
      const hold = db.ship_hold.boatId.find(cartHoldNumber(cart.id));
      if (hold === null || !theirs(spaceId, hold.owner)) continue;
      const open = openHold(db, hold); state ??= caughtUp(store);
      const next: ReturnType<typeof serviceCart<HoldCell>> = serviceCart<HoldCell>(state.works, workshopSite(store), {
        at: cart, spaceId, places: hold.capacity, cells: open.cells,
        plain: ({ durability, lit, gear, contents, label }) => durability === 0 && !lit && gear === undefined && contents === undefined && label === undefined,
        cell: (index, itemKind, quantity) => ({ index, itemKind, quantity, durability: 0, lit: false }),
      });
      if (next === null) continue;
      state = { ...state, works: next.works }; moved = true;
      writeHold(db, open, next.cells); showLoad(db, registry, hold, next.cells);
    }
    // Writing the row wakes a workshop that stood still.
    if (moved && state !== null) store.commit(workshopRow(state.works, store.row.receipt), state.works, undefined, { made: state.made });
  }
}
