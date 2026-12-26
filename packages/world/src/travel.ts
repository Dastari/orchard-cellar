import { chance } from './chance.js';
import { SenderError, table, t } from 'spacetimedb/server';
import {
  AUTHORITY_HZ,
  anchorTile,
  essencePayment,
  journeyEssence,
  lodestoneArrival,
  lodestoneFoot,
  lodestoneNetwork,
  portalFarPlace,
  refuseFreight,
  runtimeActivityExperience,
  statelessRoll,
  TILE_SIZE_FIXED,
  tileAnchor,
  TRAVEL,
  UNDEAD_ESSENCE_BASIS_POINTS,
  travelLanding,
  withinTiles,
  type Lodestone,
  type LodestoneNetwork,
} from '@orchard/sim';
import { chunkAt } from './world-rules.js';
import type { TravelServices, WorldReducerContext as Context } from './index.js';

/**
 * Journeys by magic. Design: wiki `Roadmap/Spellbook`, chapter Travel; decision `Magic-D3`.
 *
 * A journey is a cast in `travel_cast`. It is checked when it starts, breaks when the traveller moves, is hit or opens a
 * trade, and is checked in full once more in the tick in which it ends. Paying, moving and the rest that follows happen
 * in that one tick, so there is no moment in which somebody has paid and stands still, or has gone and not paid.
 */
/** One row per character and stone that it has woken. Never taken away. */
export const player_lodestone = table(
  { name: 'player_lodestone', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] },
  { id: t.string().primaryKey(), identity: t.identity(), stone: t.string(), wokenTick: t.u64() },
);
/** When this character last travelled and fought, and the last word about a journey that did not happen. */
export const player_travel = table(
  { name: 'player_travel' },
  { identity: t.identity().primaryKey(), journeyTick: t.u64(), fightTick: t.u64(), word: t.string(), wordTick: t.u64() },
);
/** Somebody holds a hand on a stone, or is about to go. Everyone near sees it. */
export const travel_cast = table(
  {
    name: 'travel_cast', public: true,
    indexes: [
      { accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] },
      { accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] },
      { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] },
    ],
  },
  {
    id: t.u64().primaryKey().autoInc(), owner: t.identity(), spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(),
    /** 'wake', 'stone' or 'door'. */ kind: t.string(),
    x: t.i32(), y: t.i32(), /** The stone that is touched, or the number of the door. */ stone: t.string(), /** The stone it goes to, or ''. */ to: t.string(),
    start: t.u64(), ends: t.u64(), /** The traveller's own screen has the far land. */ ready: t.bool(),
  },
);
/** Somebody has just gone from here or come out here: what everyone near sees of it. Kept for a few seconds. */
export const travel_passage = table(
  { name: 'travel_passage', public: true, indexes: [{ accessor: 'by_space', algorithm: 'btree', columns: ['spaceId'] }, { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] }] },
  { id: t.u64().primaryKey().autoInc(), owner: t.identity(), spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(), kind: t.string(), coming: t.bool(), x: t.i32(), y: t.i32(), tick: t.u64() },
);
/** One end of a door of light. Every door has two rows, so that whoever is near one end knows all about it. */
export const travel_portal = table(
  {
    name: 'travel_portal', public: true,
    indexes: [
      { accessor: 'by_door', algorithm: 'btree', columns: ['door'] },
      { accessor: 'by_chunk', algorithm: 'btree', columns: ['spaceId', 'chunkX', 'chunkY'] },
    ],
  },
  {
    id: t.u64().primaryKey().autoInc(), door: t.u64(), owner: t.identity(), /** The end that leads to the stone, not the one beside it. */ entrance: t.bool(),
    spaceId: t.u16(), chunkX: t.i16(), chunkY: t.i16(), x: t.i32(), y: t.i32(), /** The other end. */ otherSpace: t.u16(), otherX: t.i32(), otherY: t.i32(),
    stone: t.string(), opened: t.u64(), closes: t.u64(), /** How many more may go through. */ guests: t.u8(),
  },
);
/** The place in a memory stone. The stone in the bag holds the number; the place and the journeys left are the owner's. */
export const memory_mark = table(
  { name: 'memory_mark', indexes: [{ accessor: 'by_owner', algorithm: 'btree', columns: ['owner'] }] },
  { /** Fits into the durability of a bag cell. */ number: t.u16().primaryKey(), owner: t.identity(), spaceId: t.u16(), tileX: t.i16(), tileY: t.i16(), look: t.string(), journeys: t.u8(), markedTick: t.u64() },
);
/** Essence that somebody has knocked out of the undead on this descent. The bag is shut down there, so it is handed out at
 * the way out. */
export const delve_essence = table({ name: 'delve_essence' }, { identity: t.identity().primaryKey(), quantity: t.u16() });
export const ownMark = t.object('MemoryMarkRecord', { number: t.u16(), spaceId: t.u16(), tileX: t.i16(), tileY: t.i16(), look: t.string(), journeys: t.u8() });
export const ownTravelRow = t.object('TravelRecord', {
  stones: t.array(t.string()), /** Ticks from which the next journey, and any journey after a fight, are allowed. */
  journeyReady: t.u64(), fightReady: t.u64(), word: t.string(), wordTick: t.u64(),
  /** The places in this character's memory stones. */ marks: t.array(ownMark),
});

type Identity = Context['sender'];
export type Traveller = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Cast = NonNullable<ReturnType<Context['db']['travel_cast']['id']['find']>>;
type State = NonNullable<ReturnType<Context['db']['player_travel']['identity']['find']>>;
type TravelDb = Pick<Context['db'], 'player_travel'>;
const PASSAGE_TICKS = 80n;

const stateOf = (db: TravelDb, identity: Identity): State => db.player_travel.identity.find(identity) ?? { identity, journeyTick: 0n, fightTick: 0n, word: '', wordTick: 0n };
function save(db: TravelDb, row: State): void { if (db.player_travel.identity.find(row.identity) === null) db.player_travel.insert(row); else db.player_travel.identity.update(row); }
const after = (tick: bigint, rest: number): bigint => tick === 0n ? 0n : tick + BigInt(rest);

/** Someone dealt or took damage. Written twice a second at most: fights are long, and the rule counts in seconds. */
export function noteFight(ctx: Pick<Context, 'db'>, identity: Identity, tick: bigint): void {
  const row = stateOf(ctx.db, identity); if (row.fightTick !== 0n && tick < row.fightTick + 10n) return;
  save(ctx.db, { ...row, fightTick: tick });
}
/** Whether somebody rests: no hit given or taken for as long as the balance says, and no cast running. */
export function isResting(ctx: Pick<Context, 'db'>, identity: Identity, tick: bigint, afterFightSeconds: number): boolean {
  const fought = stateOf(ctx.db, identity).fightTick;
  return (fought === 0n || tick >= fought + BigInt(afterFightSeconds * AUTHORITY_HZ))
    && [...ctx.db.travel_cast.by_owner.filter(identity)].length === 0 && ![...ctx.db.magic_cast.by_owner.filter(identity)].some(({ release }) => release > tick);
}
export function findDelveEssence(ctx: Pick<Context, 'db'>, identity: Identity, npc: bigint, tick: bigint): void {
  if (statelessRoll(chance(ctx.db, ['undead_essence', npc.toString(), tick.toString()]), 10_000) >= UNDEAD_ESSENCE_BASIS_POINTS) return;
  const found = ctx.db.delve_essence.identity.find(identity);
  if (found === null) ctx.db.delve_essence.insert({ identity, quantity: 1 }); else ctx.db.delve_essence.identity.update({ ...found, quantity: Math.min(99, found.quantity + 1) });
}
/** How much was found, once: the row is gone afterwards. */
export function takeDelveEssence(ctx: Pick<Context, 'db'>, identity: Identity): number { const quantity = ctx.db.delve_essence.identity.find(identity)?.quantity ?? 0; if (quantity > 0) ctx.db.delve_essence.identity.delete(identity); return quantity; }
export const rowId = (identity: Identity, stone: string): string => `${identity.toHexString()}:${stone}`;
export function hasWoken(ctx: Pick<Context, 'db'>, identity: Identity, stone: string): boolean { return ctx.db.player_lodestone.id.find(rowId(identity, stone)) !== null; }

type OwnDb = {
  player_travel: { identity: { find(identity: Identity): State | null | undefined } };
  player_lodestone: { by_identity: { filter(identity: Identity): Iterable<{ stone: string }> } };
  memory_mark: { by_owner: { filter(identity: Identity): Iterable<{ number: number; spaceId: number; tileX: number; tileY: number; look: string; journeys: number }> } };
};
export function ownTravelSnapshot(db: OwnDb, identity: Identity) {
  const row = db.player_travel.identity.find(identity);
  return { stones: [...db.player_lodestone.by_identity.filter(identity)].map(({ stone }) => stone).sort(),
    journeyReady: after(row?.journeyTick ?? 0n, TRAVEL.journeyRest), fightReady: after(row?.fightTick ?? 0n, TRAVEL.fightRest),
    word: row?.word ?? '', wordTick: row?.wordTick ?? 0n,
    marks: [...db.memory_mark.by_owner.filter(identity)].map(({ number, spaceId, tileX, tileY, look, journeys }) => ({ number, spaceId, tileX, tileY, look, journeys })).sort((a, b) => a.number - b.number) };
}

const seconds = (ticks: bigint): string => { const all = Number((ticks + BigInt(AUTHORITY_HZ) - 1n) / BigInt(AUTHORITY_HZ)); return all >= 90 ? `${Math.ceil(all / 60)} minutes` : all === 1 ? '1 second' : `${all} seconds`; };

/** Why this character cannot give its whole mind to a journey now, or null. `walks`: it may be on its feet. */
export function refuseStanding(ctx: Context, s: TravelServices, p: Traveller, tick: bigint, walks = false): string | null {
  const id = p.identity;
  if (ctx.db.player_public.identity.find(id)?.online !== true) return 'You are away';
  if (s.advancePlayerStats(ctx, id, tick).healthCenti <= 0) return 'You are knocked out';
  if (s.mountedNpcFor(ctx, id) !== null) return 'Dismount first. Animals stay behind';
  if (s.handsOccupiedFor(ctx, id)) return 'Put down what you carry';
  if (!walks && p.moving || (p.jumpUntilTick ?? 0n) > tick) return 'Stand still';
  if (ctx.db.player_seat.identity.find(id) !== null || ctx.db.rail_rider.identity.find(id) !== null) return 'Stand up first';
  if ((ctx.db.passage_rider?.identity.find(id) ?? null) !== null) return 'Wait until you are ashore';
  if (s.tradeForPlayer(ctx, id) !== null) return 'Finish the trade first';
  if (ctx.db.bow_charge.identity.find(id) !== null || ctx.db.fishing_cast.identity.find(id) !== null) return 'Your hands are not free';
  return null;
}
/** The rules that every journey shares, whatever carries it: where from, after which rest, with which load. `rests`: it
 * also keeps the two minutes between journeys. */
export function refuseJourney(ctx: Context, s: TravelServices, p: Traveller, tick: bigint, rests = true, walks = false): string | null {
  const standing = refuseStanding(ctx, s, p, tick, walks); if (standing !== null) return standing;
  if (s.rogueRunForIdentity(ctx, p.identity) !== null || s.spaceIsDelve(ctx, p.spaceId)) return 'No journey leads out of a delve';
  const state = stateOf(ctx.db, p.identity), fight = after(state.fightTick, TRAVEL.fightRest), rest = after(state.journeyTick, TRAVEL.journeyRest);
  if (fight > tick) return `Not in a fight. Wait ${seconds(fight - tick)}`;
  if (rests && rest > tick) return `You have just travelled. Wait ${seconds(rest - tick)}`;
  if (s.bondedFreight(ctx, p.identity)) return 'Hand over your freight order first. Bonded goods go by ship';
  const content = s.activeItemContainerContent(ctx), load = refuseFreight(s.everythingCarried(ctx, p.identity), content);
  if (load !== null) { const name = s.itemName(ctx, load.itemKind); return load.reason === 'cargo' ? `${name} cannot come along. Leave it behind` : `Too much to carry. Leave ${load.leave} ${name} behind`; }
  return null;
}
export function essenceHeld(ctx: Context, s: TravelServices, identity: Identity): Record<string, number> {
  const held: Record<string, number> = {}; for (const { itemKind, quantity } of s.hotbarAndBackpackCells(ctx, identity)) held[itemKind] = (held[itemKind] ?? 0) + quantity; return held;
}
export const refuseEssence = (ctx: Context, s: TravelServices, identity: Identity, price: number): string | null => essencePayment(price, essenceHeld(ctx, s, identity)) === null ? `You need ${price} Essence` : null;
/** Takes the essence out of the bag. Only after `refuseEssence` has said nothing. */
export function payEssence(ctx: Context, s: TravelServices, identity: Identity, price: number): void {
  const pay = essencePayment(price, essenceHeld(ctx, s, identity)); if (pay === null) throw new SenderError(`You need ${price} Essence`);
  for (const { itemKind, quantity } of pay) {
    let left = quantity;
    for (const cell of s.hotbarAndBackpackCells(ctx, identity)) {
      if (left === 0 || cell.itemKind !== itemKind || cell.quantity <= 0) continue; const taken = Math.min(left, cell.quantity); left -= taken;
      s.writeInventorySlot(ctx, { ...cell, quantity: cell.quantity - taken, itemKind: cell.quantity === taken ? 'empty' : cell.itemKind });
    }
  }
}

/** Where somebody comes out before this stone, or why nobody can. */
export function stoneLanding(ctx: Context, s: TravelServices, network: LodestoneNetwork, stone: Lodestone, turn = 0): { x: number; y: number } | string {
  const policy = s.liveIslandCombatPolicy(ctx), collision = s.collisionForSpace(ctx, network.spaceId), arrival = lodestoneArrival(stone);
  if (stone.land !== network.homeLand && !s.landIsOpen(ctx, stone.land)) return `${stone.name} cannot be reached yet`;
  const landing = travelLanding(arrival, collision, { turn, allowed: (tileX, tileY) => policy?.allowsHostileDamage({ spaceId: network.spaceId, tileX, tileY }) !== true });
  return landing === null ? `There is no free ground at ${stone.name}` : tileAnchor(landing.tileX, landing.tileY);
}
export const refuseGate = (ctx: Context, s: TravelServices, identity: Identity, stone: Lodestone): string | null => stone.gate === '' || s.questDone(ctx, identity, stone.gate) ? null : `You have not earned the way to ${stone.name} yet`;

const row = (p: Traveller) => ({ owner: p.identity, spaceId: p.spaceId, chunkX: p.chunkX, chunkY: p.chunkY, x: p.x, y: p.y });
/** Moves somebody and lets everyone near both ends see it. The caller has checked and been paid. */
export function depart(ctx: Context, s: TravelServices, p: Traveller, kind: string, to: { spaceId: number; x: number; y: number; deck?: boolean }, tick: bigint): void {
  ctx.db.travel_passage.insert({ id: 0n, ...row(p), kind, coming: false, tick });
  s.clearBowCharge(ctx, p.identity); s.teleportPlayer(ctx, p, to.spaceId, to.x, to.y, to.deck);
  ctx.db.travel_passage.insert({ id: 0n, ...row(ctx.db.player_position.identity.find(p.identity)!), kind, coming: true, tick });
}
export function noteJourney(ctx: Context, identity: Identity, tick: bigint): void { save(ctx.db, { ...stateOf(ctx.db, identity), journeyTick: tick }); }
/** Says why something did not happen, to that one player. */
export function say(ctx: Context, identity: Identity, word: string, tick: bigint): void { save(ctx.db, { ...stateOf(ctx.db, identity), word, wordTick: tick }); }

export function interruptTravel(ctx: Context, identity: Identity = ctx.sender): void { for (const cast of [...ctx.db.travel_cast.by_owner.filter(identity)]) ctx.db.travel_cast.id.delete(cast.id); }

export function stoneBeside(ctx: Context, s: TravelServices, p: Traveller, id: string): { network: LodestoneNetwork; stone: Lodestone } {
  const network = lodestoneNetwork(s.contentRegistry(ctx)), stone = network?.byId.get(id);
  if (network === null || stone === undefined || p.spaceId !== network.spaceId || !withinTiles(p, lodestoneFoot(stone), TRAVEL.reachTiles)) throw new SenderError('Go closer to the lodestone');
  return { network, stone };
}
/** Why this character cannot go from one stone to the other now, or null. */
function refuseStone(ctx: Context, s: TravelServices, p: Traveller, network: LodestoneNetwork, from: Lodestone, to: Lodestone, tick: bigint): string | null {
  if (from.id === to.id) return 'You are already here';
  if (!hasWoken(ctx, p.identity, from.id)) return `${from.name} still sleeps. Hold your hand on it`;
  if (!hasWoken(ctx, p.identity, to.id)) return `You have not woken the ${to.name}`;
  return refuseGate(ctx, s, p.identity, to) ?? refuseJourney(ctx, s, p, tick) ?? refuseEssence(ctx, s, p.identity, journeyEssence(network, from.land, to.land));
}
/** A hand on a stone: wakes it, or begins the journey to another one. `to` is '' to wake. */
export function touchLodestone(ctx: Context, s: TravelServices, { stone: id, to }: { stone: string; to: string }): void {
  const p = ctx.db.player_position.identity.find(ctx.sender), tick = ctx.db.world_clock.id.find(0)?.authorityTick; if (p === null || tick === undefined) throw new SenderError('player_not_ready');
  const { network, stone } = stoneBeside(ctx, s, p, id); if ([...ctx.db.travel_cast.by_owner.filter(p.identity)].length > 0) return;
  let ticks: number = TRAVEL.wakeTicks;
  if (to === '') {
    if (hasWoken(ctx, p.identity, stone.id)) return; const standing = refuseStanding(ctx, s, p, tick); if (standing !== null) throw new SenderError(standing);
  } else {
    const target = network.byId.get(to); if (target === undefined) throw new SenderError('That stone is not there'); ticks = TRAVEL.stoneTicks;
    const refusal = refuseStone(ctx, s, p, network, stone, target, tick); if (refusal !== null) throw new SenderError(refusal);
    // Know before the cast whether there is ground to stand on; the last tick looks again.
    const landing = stoneLanding(ctx, s, network, target); if (typeof landing === 'string') throw new SenderError(landing);
  }
  ctx.db.travel_cast.insert({ id: 0n, ...row(p), kind: to === '' ? 'wake' : 'stone', stone: stone.id, to, start: tick, ends: tick + BigInt(ticks), ready: to === '' });
}
/** The traveller's own screen has loaded the land at the other end. */
export function travelReady(ctx: Context, id: bigint): void { const cast = ctx.db.travel_cast.id.find(id); if (cast !== null && cast.owner.isEqual(ctx.sender) && !cast.ready) ctx.db.travel_cast.id.update({ ...cast, ready: true }); }

// ---- doors of light --------------------------------------------------------------------------------------------------------
type Door = NonNullable<ReturnType<Context['db']['travel_portal']['id']['find']>>;
/** Where the far end would stand, or why it cannot. */
export function portalLanding(ctx: Context, s: TravelServices, network: LodestoneNetwork, stone: Lodestone): { tileX: number; tileY: number } | string {
  if (stone.land !== network.homeLand && !s.landIsOpen(ctx, stone.land)) return `${stone.name} cannot be reached yet`;
  const policy = s.liveIslandCombatPolicy(ctx), doors = [...ctx.db.travel_portal.iter()].filter(door => door.spaceId === network.spaceId).map(door => anchorTile(door));
  return portalFarPlace(stone, s.collisionForSpace(ctx, network.spaceId), doors, (tileX, tileY) => policy?.allowsHostileDamage({ spaceId: network.spaceId, tileX, tileY }) !== true) ?? `There is no free ground at ${stone.name}`;
}
/** Opens a door at `place` that leads to the stone. Whoever calls has checked and been paid. */
export function openPortal(ctx: Context, p: Traveller, network: LodestoneNetwork, stone: Lodestone, place: { x: number; y: number }, far: { tileX: number; tileY: number }, tick: bigint): void {
  const other = tileAnchor(far.tileX, far.tileY), both = { id: 0n, owner: p.identity, stone: stone.id, opened: tick, closes: tick + BigInt(TRAVEL.portal.openTicks), guests: TRAVEL.portal.passengers };
  const near = ctx.db.travel_portal.insert({ ...both, door: 0n, entrance: true, spaceId: p.spaceId, chunkX: chunkAt(place.x), chunkY: chunkAt(place.y), ...place, otherSpace: network.spaceId, otherX: other.x, otherY: other.y });
  ctx.db.travel_portal.id.update({ ...near, door: near.id });
  ctx.db.travel_portal.insert({ ...both, door: near.id, entrance: false, spaceId: network.spaceId, chunkX: chunkAt(other.x), chunkY: chunkAt(other.y), ...other, otherSpace: p.spaceId, otherX: place.x, otherY: place.y });
}
function refuseDoor(ctx: Context, s: TravelServices, p: Traveller, door: Door | null, tick: bigint): string | null {
  if (door === null || !door.entrance || tick >= door.closes) return 'The door has closed';
  if (p.spaceId !== door.spaceId || !withinTiles(p, door, TRAVEL.doorTiles + 1)) return 'Go closer to the door';
  if (door.guests === 0) return 'The door lets nobody else through';
  const stone = lodestoneNetwork(s.contentRegistry(ctx))?.byId.get(door.stone); if (stone === undefined) return 'The door leads nowhere';
  return refuseGate(ctx, s, p.identity, stone) ?? refuseJourney(ctx, s, p, tick, true, true);
}
/** One step into a door. It takes a moment, in which everyone sees the traveller drawn in. */
export function enterPortal(ctx: Context, s: TravelServices, id: bigint): void {
  const p = ctx.db.player_position.identity.find(ctx.sender), tick = ctx.db.world_clock.id.find(0)?.authorityTick; if (p === null || tick === undefined) throw new SenderError('player_not_ready');
  if ([...ctx.db.travel_cast.by_owner.filter(p.identity)].length > 0) return;
  const door = ctx.db.travel_portal.id.find(id), refusal = refuseDoor(ctx, s, p, door, tick); if (refusal !== null) throw new SenderError(refusal);
  ctx.db.travel_cast.insert({ id: 0n, ...row(p), kind: 'door', stone: String(id), to: door!.stone, start: tick, ends: tick + BigInt(TRAVEL.doorTicks), ready: false });
}
function passDoor(ctx: Context, s: TravelServices, cast: Cast, p: Traveller, tick: bigint): void {
  // Whoever was on the threshold when it shut still comes through.
  const door = ctx.db.travel_portal.id.find(BigInt(cast.stone)), refusal = refuseDoor(ctx, s, p, door, door !== null && cast.start < door.closes ? cast.start : tick); if (door === null || refusal !== null) { say(ctx, p.identity, refusal ?? 'The door has closed', tick); return; }
  const end = anchorTile({ x: door.otherX, y: door.otherY }), landing = travelLanding({ tileX: end.tileX, tileY: end.tileY + 1 }, s.collisionForSpace(ctx, door.otherSpace), { turn: TRAVEL.portal.passengers - door.guests });
  if (landing === null) { say(ctx, p.identity, 'There is no free ground behind the door', tick); return; }
  for (const side of [...ctx.db.travel_portal.by_door.filter(door.door)]) ctx.db.travel_portal.id.update({ ...side, guests: door.guests - 1 });
  noteJourney(ctx, p.identity, tick); depart(ctx, s, p, 'door', { spaceId: door.otherSpace, ...tileAnchor(landing.tileX, landing.tileY) }, tick);
}

function finish(ctx: Context, s: TravelServices, cast: Cast, p: Traveller, tick: bigint): void {
  if (cast.kind === 'door') { passDoor(ctx, s, cast, p, tick); return; }
  const network = lodestoneNetwork(s.contentRegistry(ctx)), from = network?.byId.get(cast.stone); if (network === null || from === undefined) return;
  if (cast.kind === 'wake') {
    if (hasWoken(ctx, p.identity, from.id)) return;
    ctx.db.player_lodestone.insert({ id: rowId(p.identity, from.id), identity: p.identity, stone: from.id, wokenTick: tick });
    s.grantSkillExperience(ctx, p.identity, 'explorer', runtimeActivityExperience(s.contentRegistry(ctx), 'discover_region') * 3n);
    say(ctx, p.identity, `${from.name} is awake`, tick); return;
  }
  const to = network.byId.get(cast.to), refusal = to === undefined ? 'That stone is not there' : refuseStone(ctx, s, p, network, from, to, tick), landing = refusal === null ? stoneLanding(ctx, s, network, to!) : refusal;
  if (typeof landing === 'string') { say(ctx, p.identity, landing, tick); return; }
  payEssence(ctx, s, p.identity, journeyEssence(network, from.land, to!.land)); noteJourney(ctx, p.identity, tick);
  depart(ctx, s, p, 'stone', { spaceId: network.spaceId, ...landing }, tick);
}
/** Trees and rocks that the land had before the stones came would stand inside them. Looked at once a minute. */
function clearGround(ctx: Context, network: LodestoneNetwork): void {
  for (const { tileX, tileY } of network.stones) for (const chunkX of new Set([tileX - 3, tileX + 4].map(tile => chunkAt(tile * TILE_SIZE_FIXED)))) for (const chunkY of new Set([tileY - 2, tileY + 3].map(tile => chunkAt(tile * TILE_SIZE_FIXED))))
    for (const thing of [...ctx.db.world_resource.by_chunk.filter([network.spaceId, chunkX, chunkY])]) if (thing.tileX >= tileX - 3 && thing.tileX <= tileX + 4 && thing.tileY >= tileY - 2 && thing.tileY <= tileY + 3) ctx.db.world_resource.id.delete(thing.id);
}
export function stepTravel(ctx: Context, s: TravelServices, tick: bigint): void {
  if (tick % 1200n === 0n) { const network = lodestoneNetwork(s.contentRegistry(ctx)); if (network !== null) clearGround(ctx, network); }
  for (const cast of [...ctx.db.travel_cast.iter()]) {
    const p = ctx.db.player_position.identity.find(cast.owner), fight = ctx.db.player_travel.identity.find(cast.owner)?.fightTick ?? 0n;
    const door = cast.kind === 'door', moved = p !== null && !door && (p.x !== cast.x || p.y !== cast.y);
    const broken = p === null || p.spaceId !== cast.spaceId || moved ? 'You moved' : fight > cast.start ? 'You were hit' : refuseStanding(ctx, s, p, tick, door);
    if (broken !== null) { ctx.db.travel_cast.id.delete(cast.id); if (p !== null) say(ctx, cast.owner, `${broken}. ${cast.kind === 'wake' ? 'The stone still sleeps' : door ? 'You did not go through' : 'The journey broke off, and nothing was paid'}`, tick); continue; }
    if (tick < cast.ends || !cast.ready && tick < cast.ends + BigInt(TRAVEL.farPatience)) continue;
    ctx.db.travel_cast.id.delete(cast.id); finish(ctx, s, cast, p!, tick);
  }
  // Somebody may still stand on the threshold when it shuts.
  for (const door of [...ctx.db.travel_portal.iter()]) if (tick >= door.closes + BigInt(TRAVEL.doorTicks + TRAVEL.farPatience)) ctx.db.travel_portal.id.delete(door.id);
  for (const passage of [...ctx.db.travel_passage.iter()]) if (tick >= passage.tick + PASSAGE_TICKS) ctx.db.travel_passage.id.delete(passage.id);
}
/** The tile on which somebody stands, for places that are kept. */
export const standingTile = (p: Pick<Traveller, 'x' | 'y'>): { tileX: number; tileY: number } => anchorTile(p);
