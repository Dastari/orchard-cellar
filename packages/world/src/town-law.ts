import { chanceNumber } from './chance.js';
import { ownStandingRows, rememberLocal } from './place-standing.js';
import { SenderError, table, t } from 'spacetimedb/server';
import {
  HOUSE_VISITS, SHELF_VISIT, localDiscount, TOWN_PATTERNS, paperPresent, aboveStreets, alarmedSenses, askedAnswer, AUTHORITY_HZ, authorityDayProgress, buyerGives, buyersFor, buyerTerms, calmLook, carriedLamp, CELL_DOOR, TOWER_SHELF, shelfLock, roomHolds, FIXED_UNITS_PER_PIXEL, clearingCosts, clockMinutesAtDayProgress, COVER, dearerPermille, fullPrice, GOOD_NAME, guardLanterns, honestWorth, insideTown, isTableFood,
  isChild, isFirstStay, isSettleWay, LOOK_AGAIN_SECONDS, looksAtTick, nameToday, noiseReach, onWatch, paceSteps, playerWalkMilliTiles, positionCollides, reachesGood, TABLE_REACH_FIXED, TAKING_REACH_FIXED, realDay, guardRound, roundLeg, visitEnd, settledName, settlement, takingTicks, TILE_SIZE_FIXED, townGood, townLawOf, townLock, TOPSIDE_SPACE_ID,
  warnedName, wildChest, type CarriedLamp, type CollisionMap, type ContentRegistry, type CrimeKind, type MapRegion, type SettleWay, type TownGood, type TownGuard, type TownLawDefinition, type TownLock, type TownName, type TownPlace, type TownWord,
} from '@orchard/sim';
import type { CalendarLead } from '@orchard/sim/calendar-pace';
import { chunkAt } from './world-rules.js';
import { openLock } from './town-locks.js';
import { belongs, isLedOut, minds, seenInside, tickPrivateAreas, type AreaServices, type Trespasser } from './private-areas.js';
import { goAfter, isPursuing, stepPursuits } from './private-answers.js';
import { attends, forgetsNoise, hearTown, ringThread, stepWoken, WONDER_SECONDS } from './town-hearing.js';
import { threadAt } from './door-threads.js';
import { advance, present, route, same, site, type Point, type Site } from './resident-route.js';
import { ASLEEP, BOTH_LOOK_ROUND, finds, wake, wondersAt } from './sleep.js';
import type { Watch } from './watching.js';
import { deckParts } from './decks.js';
import { ringTownAlarm } from './town-bell.js';
import { beginSentence, deedsOf, endSentence, forgetDeeds, isGone, knowCrime, owedDeeds, waive } from './known-crimes.js';
import type { WorldReducerContext as Context } from './index.js';

/**
 * The law of a town: whose things stand about, who sees them taken, and what happens then. All numbers and places are the row `town_law` of the content.
 *
 * What is taken lies under the coat, in a table of its own, and never in the bag. So nobody can trade it, drop it, sell it in a shop, melt it down
 * or be given it by surprise. Everybody has a copy of each thing for themselves, once a day, so nobody can empty a shelf for others.
 */
export const town_taken = table({ name: 'town_taken', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] }, {
  /** Player and thing. */ id: t.string().primaryKey(), identity: t.identity(), good: t.string(), item: t.string(),
  /** The real day; on the next one it stands there again. */ day: t.u32(), /** Still under the coat. */ carried: t.bool(),
});
/** What the hands of a player are doing at a thing or a lock. */
export const town_hand = table({ name: 'town_hand' }, {
  identity: t.identity().primaryKey(), good: t.string(), /** For goods, locks, and the visit at the shelf. */ stage: t.string(), sinceTick: t.u64(), dueTick: t.u64(), x: t.i32(), y: t.i32(),
  /** Who saw them at it and called; 0 for nobody. The hands may go on. */ seenBy: t.u64().default(0n),
});
/** What a town thinks of a player. No row is a good name. */
export const town_name = table({ name: 'town_name' }, {
  identity: t.identity().primaryKey(), warnedUntil: t.u64(), /** No longer used, like `soughtUntil` and `keeper`: what is known is a row of `known_crime`. */ settledUntil: t.u64(), soughtUntil: t.u64(), dearerUntil: t.u64(), keeper: t.string(),
  day: t.u32(), timesToday: t.u16(), clearedToday: t.u16(),
  ledAtMicros: t.u64().default(0n), ledToCell: t.bool().default(false), ledBy: t.u64().default(0n),
});
/** What a player has sold to one buyer on one real day, at the full price. */
export const town_sold = table({ name: 'town_sold', indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }] }, {
  /** Player and buyer. */ id: t.string().primaryKey(), identity: t.identity(), buyer: t.string(), day: t.u32(), bronze: t.u32(),
});
/** Somebody the guards look for, hold, or let sit. */
export const town_sought = table({ name: 'town_sought' }, {
  identity: t.identity().primaryKey(), /** called, chase, held or sitting */ stage: t.string(), sinceTick: t.u64(), dueTick: t.u64(),
  /** Where and when they were seen last. */ spaceId: t.u16(), x: t.i32(), y: t.i32(), seenTick: t.u64(), /** Since when a guard stands beside them; 0 for not. */ besideTick: t.u64(),
  /** The guard who holds them. */ guard: t.u64(),
  /** Wall time, including time away. Zero on rows from before the cell. */ releaseMicros: t.u64().default(0n), leaveTick: t.u64().default(0n),
});
export const town_guard = table({ name: 'town_guard' }, {
  npcId: t.u64().primaryKey(), leg: t.u16(), /** The stop of the round on the way to somewhere far, or -1. */ via: t.i16(), target: t.option(t.identity()),
  goal: t.string(), path: t.array(t.i32()), retryTick: t.u64(), waitTick: t.u64(), misses: t.u8(),
});
/** All that a player learns about it, and only about themselves. */
export const ownTownLawRow = t.row('TownLawView', {
  takenGoods: t.array(t.string()), takenDays: t.array(t.u32()), carriedGoods: t.array(t.string()),
  handGood: t.string(), handStage: t.string(), handSinceTick: t.u64(), handDueTick: t.u64(),
  soughtStage: t.string(), soughtDueTick: t.u64(), guard: t.u64(), releaseMicros: t.u64(), cellOpen: t.bool(), ledAtMicros: t.u64(), ledToCell: t.bool(), ledBy: t.u64(),
  warnedUntil: t.u64(), dearerUntil: t.u64(), day: t.u32(), clearedToday: t.u16(),
  /** What was sold to whom, on which day. */ soldTo: t.array(t.string()), soldDays: t.array(t.u32()), soldBronze: t.array(t.u32()), /** How far buyers trust the player. */ trust: t.u8(),
  /** What the guards know and would settle: the deed, what it was about, what is gone since, and until when they remember. */ knownKinds: t.array(t.string()), knownWhat: t.array(t.string()), knownOwed: t.array(t.u32()), knownUntil: t.array(t.u64()), knownWhen: t.array(t.u64()),
});

type Identity = Context['sender'];
type Position = NonNullable<ReturnType<Context['db']['player_position']['identity']['find']>>;
type Npc = NonNullable<ReturnType<Context['db']['world_npc']['id']['find']>>;
type Hand = NonNullable<ReturnType<Context['db']['town_hand']['identity']['find']>>;
type Sought = NonNullable<ReturnType<Context['db']['town_sought']['identity']['find']>>;
type Guard = NonNullable<ReturnType<Context['db']['town_guard']['npcId']['find']>>;
/** What the world lends to this file. */
export interface TownServices {
  readonly registry: (ctx: Context) => ContentRegistry;
  readonly calendarTick: (ctx: Context) => bigint;
  /** Refuses whoever may not do anything now: hurt, mounted, in a scene, in a descent. */ readonly requireReady: (ctx: Context, position: Position) => void;
  /** The same for the law itself, which waits until it may lead somebody away. */ readonly mayBeLed: (ctx: Context, identity: Identity) => boolean;
  readonly busyHands: (ctx: Context, identity: Identity) => boolean;
  readonly teleport: (ctx: Context, position: Position, spaceId: number, x: number, y: number) => void;
  readonly give: (ctx: Context, itemKind: string, label?: string) => boolean;
  /** Eats it there and then, with all that it does. */ readonly eat: (ctx: Context, itemKind: string) => void;
  readonly has: (ctx: Context, itemKind: string) => boolean;
  readonly spend: (ctx: Context, itemKind: string) => void;
  /** Lays what a chest holds at the feet of the one who opened it, for them alone. */ readonly find: (ctx: Context, identity: Identity, lootId: `loot:${string}`) => void;
  readonly earned: (ctx: Context, bronze: bigint) => void;
  /** How far those who buy trust somebody: 0 for a stranger. */ readonly trust: (ctx: Context, identity: Identity) => number;
  /** A blow of somebody of a private place, in thousandths of the full health. Whoever falls wakes up at `door`. */ readonly strike: (ctx: Context, one: Position, from: Site, permille: number, door: Site | null) => void;
  readonly areas: AreaServices;
}
export interface TownTick {
  readonly tick: bigint; readonly calendarTick: bigint; /** What the calendar is ahead of the clock of the world. */ readonly lead: CalendarLead; readonly players: readonly Position[]; readonly watch: Watch;
  readonly ground: (spaceId: number, definition: string) => CollisionMap | null;
  /** On a deck, and not below it or in a boat. Each level has its own private areas. */
  readonly up: (one: Position) => boolean;
  readonly write: (npc: Npc) => void;
  /** The painted regions of the island. Asked only when one of them is private. */
  readonly regions: () => readonly MapRegion[];
}

export const second = (count: number): bigint => BigInt(Math.round(count * AUTHORITY_HZ));
export const nowOf = (ctx: Context): bigint => ctx.timestamp.microsSinceUnixEpoch;
export const tickOf = (ctx: Context): bigint => ctx.db.world_clock.id.find(0)?.authorityTick ?? 0n;
/** Everything in the law that takes a while is real time: a second to a player is a second. Only opening hours and hours of duty are the game's. */
export const gameHour = (calendarTick: bigint): number => Math.floor(clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) / 60);
export const lawOf = (ctx: Context, services: TownServices): { readonly registry: ContentRegistry; readonly law: TownLawDefinition } => {
  const registry = services.registry(ctx), law = townLawOf(registry);
  if (law === null) throw new SenderError('town_no_law');
  return { registry, law };
};
const spaceOf = (registry: ContentRegistry, space: string | undefined): number | undefined => space === undefined ? TOPSIDE_SPACE_ID : registry.spaces.get(space as `space:${string}`)?.spaceId;
/** There, and on the same level: the way through a gate and the wall over it are two places. */
const arrived = (npc: Site, at: Site, map: CollisionMap | null): boolean => present(npc, at) && (map === null || aboveStreets(npc, map) === aboveStreets(at, map));
const placeOf = (registry: ContentRegistry, { space, tileX, tileY, deck }: TownPlace): Site | null => {
  const spaceId = spaceOf(registry, space);
  return spaceId === undefined ? null : { ...site(spaceId, tileX, tileY), ...(deck ? { deck } : {}) };
};
const npcIdOf = (registry: ContentRegistry, npc: string): bigint | null => {
  const id = registry.npcs.get(npc as `npc:${string}`)?.runtimeId;
  return id === undefined ? null : BigInt(id);
};
/** The lanterns of the guards who are in this place now. */
export function guardLamps(ctx: Context, registry: ContentRegistry, spaceId: number, calendarTick: bigint): readonly CarriedLamp[] {
  const lanterns = guardLanterns(registry, calendarTick);
  return lanterns === null ? [] : [...lanterns.guards.keys()].flatMap(id => { const npc = lanterns.lit(id, spaceId) ? ctx.db.world_npc.id.find(id) : null; return npc?.spaceId === spaceId ? [carriedLamp(npc, lanterns.light)] : []; });
}
export const tileOf = ({ x, y }: { readonly x: number; readonly y: number }): { readonly tileX: number; readonly tileY: number } => ({ tileX: Math.floor(x / TILE_SIZE_FIXED), tileY: Math.floor(y / TILE_SIZE_FIXED) });
export const apart = (a: Site, b: Site): number => a.spaceId === b.spaceId ? Math.hypot(a.x - b.x, a.y - b.y) / TILE_SIZE_FIXED : Number.POSITIVE_INFINITY;

const nameOf = (ctx: Context, identity: Identity): TownName => ctx.db.town_name.identity.find(identity) ?? GOOD_NAME;
function keepName(ctx: Context, identity: Identity, name: TownName): void {
  const row = { ledAtMicros: 0n, ledToCell: false, ledBy: 0n, settledUntil: 0n, soughtUntil: 0n, keeper: '', ...name, identity };
  if (ctx.db.town_name.identity.find(identity) === null) ctx.db.town_name.insert(row); else ctx.db.town_name.identity.update(row);
}
export const carriedBy = (ctx: Context, identity: Identity) => [...ctx.db.town_taken.by_identity.filter(identity)].filter(({ carried }) => carried);
export const takenId = (identity: Identity, good: string): string => `${identity.toHexString()}:${good}`;
/** Everything under the coat goes back to where it was. For this player it stands there again tomorrow. */
function returnAll(ctx: Context, identity: Identity): void { for (const row of carriedBy(ctx, identity)) ctx.db.town_taken.id.update({ ...row, carried: false }); }

const SPEECH_SECONDS = 4;
export function say(ctx: Context, law: TownLawDefinition, npc: Npc, word: TownWord, tick: bigint, words?: string): void {
  for (const speech of [...ctx.db.world_speech.by_space.filter(npc.spaceId)]) if (speech.speakerNpcId === npc.id) ctx.db.world_speech.id.delete(speech.id);
  const lines = law.words[word];
  // A reply can come from a player's reducer. Only the NPC speaks to bystanders.
  ctx.db.world_speech.insert({ id: 0n, speaker: ctx.databaseIdentity, speakerNpcId: npc.id, speakerDisplayName: npc.displayName, kind: word === 'call' || word === 'intruder' ? 'shout' : 'say', body: words ?? lines[Number((tick / 20n + npc.id) % BigInt(lines.length))]!,
    x: npc.x, y: npc.y, createdTick: tick, expiresTick: tick + second(SPEECH_SECONDS), spaceId: npc.spaceId });
}

// ---- What a player asks for ----

type InRoom = Pick<TownGood, 'id' | 'space' | 'x' | 'y'> & Pick<TownLock, 'loot'>;
/** Somebody low, with free hands, in reach of a thing or a lock. */
export function handsBefore<T extends InRoom>(ctx: Context, services: TownServices, find: (law: TownLawDefinition) => T | null, /** For what one may simply step up to. */ upright = false) {
  const { registry, law } = lawOf(ctx, services), good = find(law), position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  services.requireReady(ctx, position);
  if (good === null) throw new SenderError('town_no_such_thing');
  if (answeringShelf(ctx.db.town_hand.identity.find(ctx.sender)?.stage)) throw new SenderError('hands_occupied');
  if (services.busyHands(ctx, ctx.sender)) throw new SenderError('hands_occupied');
  if (spaceOf(registry, good.space) !== position.spaceId || !reachesGood(position, good, upright ? TABLE_REACH_FIXED : TAKING_REACH_FIXED)) throw new SenderError('out_of_range');
  // Only what belongs to somebody needs the low walk.
  if (!position.low && !upright && !wildChest(good)) throw new SenderError('town_stand_low');
  const sought = ctx.db.town_sought.identity.find(ctx.sender);
  if (good.id === CELL_DOOR) {
    if (sought?.stage !== 'sitting' || sought.leaveTick > 0n || sentenceOver(ctx, sought)) throw new SenderError('town_no_lock');
  } else if (sought?.stage === 'held' || sought?.stage === 'sitting') throw new SenderError('town_held');
  return { registry, law, good, position };
}
/** What lies behind a lock cannot be reached for. */
const goodBefore = (ctx: Context, services: TownServices, id: string) => handsBefore(ctx, services, law => { const good = townGood(law, id); return good !== null && good.inside === undefined && !isTableFood(services.registry(ctx), good) && paperPresent(id, realDay(nowOf(ctx))) ? good : null; });
export function keepHand(ctx: Context, row: Hand): void { if (ctx.db.town_hand.identity.find(row.identity) === null) ctx.db.town_hand.insert(row); else ctx.db.town_hand.identity.update(row); }

/** The first press only looks. It says whose the thing is, and nothing has happened yet. */
export function askForGood(ctx: Context, services: TownServices, id: string): void {
  const { law, good, position } = goodBefore(ctx, services, id), today = realDay(nowOf(ctx)), tick = tickOf(ctx);
  const own = [...ctx.db.town_taken.by_identity.filter(ctx.sender)];
  if (own.some(row => row.good === id && (row.carried || row.day === today))) throw new SenderError('town_taken_today');
  if (own.filter(({ carried }) => carried).length >= law.taking.mostCarried) throw new SenderError('town_coat_full');
  keepHand(ctx, { identity: ctx.sender, good: good.id, stage: 'asked', sinceTick: tick, dueTick: tick, x: position.x, y: position.y, seenBy: 0n });
}
/** The second press, after time to read, begins to take it. */
export function takeGood(ctx: Context, services: TownServices, id: string): void {
  const { registry, law, good, position } = goodBefore(ctx, services, id), tick = tickOf(ctx), hand = ctx.db.town_hand.identity.find(ctx.sender);
  if (hand === null || hand.good !== id || hand.stage !== 'asked') throw new SenderError('town_look_first');
  const answer = askedAnswer(hand.sinceTick, tick);
  if (answer !== 'counts') throw new SenderError(answer === 'early' ? 'town_too_quick' : 'town_look_first');
  if (position.moving) throw new SenderError('town_stand_still');
  keepHand(ctx, { ...hand, stage: 'taking', sinceTick: tick, dueTick: tick + BigInt(takingTicks(law, good, honestWorth(registry, good.item))), x: position.x, y: position.y });
}
export function letGoOfGood(ctx: Context): void {
  const hand = ctx.db.town_hand.identity.find(ctx.sender);
  if (hand === null || hand.stage === 'warned') return;
  // An answer and closing the dialogue both end the speech. The ordinary escort check still runs.
  if (hand.stage === 'speaking') keepHand(ctx, { ...hand, dueTick: tickOf(ctx) });
  else if (!answeringShelf(hand.stage)) ctx.db.town_hand.identity.delete(ctx.sender);
}
/** Puts a thing back in its place, as if it had never been gone. */
export function putGoodBack(ctx: Context, services: TownServices, id: string): void {
  handsBefore(ctx, services, law => townGood(law, id));
  const row = ctx.db.town_taken.id.find(takenId(ctx.sender, id));
  if (row === null || !row.carried) throw new SenderError('town_not_carried');
  ctx.db.town_taken.id.delete(row.id);
}

function pay(ctx: Context, identity: Identity, bronze: number): void {
  const wallet = ctx.db.player_wallet.identity.find(identity);
  if (wallet === null) throw new SenderError('wallet_not_ready');
  if (wallet.balanceBronze < BigInt(bronze)) throw new SenderError('insufficient_funds');
  if (bronze > 0) ctx.db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze - BigInt(bronze) });
}
/** The answer to a guard. */
export function settleWithGuard(ctx: Context, services: TownServices, way: string): void {
  const { registry, law } = lawOf(ctx, services), sought = ctx.db.town_sought.identity.find(ctx.sender), position = ctx.db.player_position.identity.find(ctx.sender);
  if (sought === null || sought.stage !== 'held' || position === null) throw new SenderError('town_not_held');
  if (!isSettleWay(way)) throw new SenderError('town_no_such_way');
  settle(ctx, services, registry, law, position, sought, way, () => services.requireReady(ctx, position));
}
/** Everything that is known is settled at once: what is under the coat goes back, what is gone is paid for, and the list is empty. `ready` refuses whoever cannot be led away now. */
function settle(ctx: Context, services: TownServices, registry: ContentRegistry, law: TownLawDefinition, one: Position, sought: Sought, way: SettleWay, ready?: () => void): void {
  const { identity } = one, purse = Number(ctx.db.player_wallet.identity.find(identity)?.balanceBronze ?? 0n), { bronze, seconds } = settlement(law, owedDeeds(ctx, identity), way, purse), tick = tickOf(ctx), guard = ctx.db.world_npc.id.find(sought.guard);
  const { cell, room: watch } = law.settle;
  const room = seconds > 0 ? placeOf(registry, cell === undefined ? watch : { ...watch, tileX: cell.tileX, tileY: cell.tileY }) : null;
  // Nobody is moved into the room with a horse, a cart or a scene around them. To pay all of it always works.
  if (seconds > 0) {
    ready?.();
    if (room === null || !services.mayBeLed(ctx, identity)) throw new SenderError('player_unavailable');
  }
  if (bronze > 0) pay(ctx, identity, bronze);
  keepName(ctx, identity, settledName(law, nameOf(ctx, identity), nowOf(ctx)));
  returnAll(ctx, identity);
  if (guard !== null && room === null) say(ctx, law, guard, 'thanks', tick);
  if (room === null) { forgetDeeds(ctx, identity); ctx.db.town_sought.identity.delete(identity); return; }
  beginSentence(ctx, identity, bronze);
  ctx.db.town_sought.identity.update({ ...sought, stage: 'sitting', sinceTick: tick, dueTick: tick + second(seconds), releaseMicros: nowOf(ctx) + BigInt(seconds) * 1_000_000n, guard: 0n });
  escort(ctx, services, one, room, sought.guard, true);
}
/** Move once in the same transaction. The owner's view carries only the start of the picture. */
export function escort(ctx: Context, services: TownServices, one: Position, to: Site, ledBy: bigint, ledToCell = false): void {
  const name = { ...nameOf(ctx, one.identity), ledAtMicros: nowOf(ctx), ledToCell, ledBy };
  ctx.db.active_dialogue.identity.delete(one.identity);
  keepName(ctx, one.identity, name);
  services.teleport(ctx, one, to.spaceId, to.x, to.y);
}
const BUYER_REACH_TILES = 3;
function atBuyer(ctx: Context, services: TownServices, id: string) {
  const { registry, law } = lawOf(ctx, services), position = ctx.db.player_position.identity.find(ctx.sender);
  if (position === null) throw new SenderError('player_not_ready');
  services.requireReady(ctx, position);
  const trust = services.trust(ctx, ctx.sender), hour = gameHour(services.calendarTick(ctx));
  const near = buyersFor(law, trust).flatMap(buyer => { const npcId = npcIdOf(registry, buyer.npc), npc = npcId === null ? null : ctx.db.world_npc.id.find(npcId), far = npc === null ? Number.POSITIVE_INFINITY : apart(position, npc); return far > BUYER_REACH_TILES ? [] : [{ buyer, far }]; }).sort((a, b) => a.far - b.far);
  // A buyer who does not trust somebody is no buyer for them. The answer is the same as if nobody stood there.
  if (near.length === 0) throw new SenderError('out_of_range');
  const buyer = near.find(one => onWatch(hour, one.buyer))?.buyer;
  if (buyer === undefined) throw new SenderError('town_buyer_only_at_night');
  // Whoever a guard holds answers the guard first, or the things would be gone before the question.
  if (ctx.db.town_sought.identity.find(ctx.sender)?.stage === 'held') throw new SenderError('town_held');
  const row = ctx.db.town_taken.id.find(takenId(ctx.sender, id)), good = townGood(law, id);
  if (row === null || !row.carried) throw new SenderError('town_not_carried');
  if (good?.opens !== undefined) throw new SenderError('town_no_keys');
  const terms = buyerTerms(law, buyer.id, good?.trade, trust);
  if (terms === null) throw new SenderError('out_of_range');
  return { law, row, good, buyer, terms, worth: honestWorth(registry, row.item) };
}
export function sellGood(ctx: Context, services: TownServices, id: string): void {
  const { row, good, buyer, terms, worth } = atBuyer(ctx, services, id), wallet = ctx.db.player_wallet.identity.find(ctx.sender), day = realDay(nowOf(ctx));
  if (wallet === null) throw new SenderError('wallet_not_ready');
  const key = `${ctx.sender.toHexString()}:${buyer.id}`, before = ctx.db.town_sold.id.find(key), sold = before !== null && before.day === day ? before.bronze : 0, bronze = BigInt(buyerGives(terms, worth, sold));
  ctx.db.player_wallet.identity.update({ ...wallet, balanceBronze: wallet.balanceBronze + bronze });
  ctx.db.town_taken.id.update({ ...row, carried: false });
  const next = { id: key, identity: ctx.sender, buyer: buyer.id, day, bronze: sold + fullPrice(terms, worth) };
  if (before === null) ctx.db.town_sold.insert(next); else ctx.db.town_sold.id.update(next);
  services.earned(ctx, bronze);
  if (good !== null) isGone(ctx, ctx.sender, good, worth);
}
/** Pays for a thing after all, so that it is honestly one's own and goes into the bag. */
export function clearGood(ctx: Context, services: TownServices, id: string): void {
  const { law, row, worth } = atBuyer(ctx, services, id), name = nameToday(nameOf(ctx, ctx.sender), nowOf(ctx));
  if (name.clearedToday >= law.buyer.clearedADay) throw new SenderError('town_cleared_today');
  const pool = TOWN_PATTERNS[id];
  let label: string | undefined;
  if (pool) {
    const registry = services.registry(ctx), hex = ctx.sender.toHexString();
    const available = pool.recipes.filter(recipe => {
      const row = registry.recipes.get('recipe:' + recipe);
      return row && !row.retired;
    });
    const fresh = available.filter(recipe => ctx.db.player_known_recipe.id.find(hex + ':' + recipe) === null);
    const choices = fresh.length ? fresh : available;
    if (!choices.length) throw new SenderError('town_no_such_thing');
    label = 'recipe:' + choices[chanceNumber(ctx.db, ['town.paper', hex, id, row.day]) % choices.length];
  }
  pay(ctx, ctx.sender, clearingCosts(law, worth, id));
  if (!services.give(ctx, row.item.replace(/^item:/u, ''), label)) throw new SenderError('inventory_full');
  ctx.db.town_taken.id.update({ ...row, carried: false });
  keepName(ctx, ctx.sender, { ...name, clearedToday: name.clearedToday + 1 });
}
/** What a shop asks more of this player now, in thousandths. */
export function townDearer(ctx: Context, registry: ContentRegistry, npcId: bigint): number {
  const name = ctx.db.town_name.identity.find(ctx.sender);
  const law = townLawOf(registry), npc = [...registry.npcs.values()].find(({ runtimeId }) => runtimeId === String(npcId));
  return npc === undefined ? 0 : dearerPermille(law, name, nowOf(ctx)) - localDiscount(registry, npc.id, ownStandingRows(ctx, registry));
}

export function ownTownLawRows(ctx: Context, trust = 0) {
  const taken = [...ctx.db.town_taken.by_identity.filter(ctx.sender)], hand = ctx.db.town_hand.identity.find(ctx.sender), sought = ctx.db.town_sought.identity.find(ctx.sender), name = ctx.db.town_name.identity.find(ctx.sender);
  const known = [...ctx.db.known_crime.by_identity.filter(ctx.sender)].filter(({ waived, serving }) => !waived && !serving).sort((a, b) => Number(a.id - b.id));
  if (taken.length === 0 && hand === null && sought === null && name === null && known.length === 0) return [];
  const { warnedUntil, dearerUntil, day, clearedToday } = name ?? GOOD_NAME, sold = [...ctx.db.town_sold.by_identity.filter(ctx.sender)];
  // Whoever is only being looked for learns it from the guards, not from a table.
  const shown = sought !== null && (sought.stage === 'held' || sought.stage === 'sitting') ? sought : null;
  return [{ takenGoods: taken.map(({ good }) => good), takenDays: taken.map(row => row.day), carriedGoods: taken.filter(({ carried }) => carried).map(({ good }) => good),
    handGood: hand?.good ?? '', handStage: hand?.stage ?? '', handSinceTick: hand?.sinceTick ?? 0n, handDueTick: hand?.dueTick ?? 0n,
    soughtStage: shown?.stage ?? (sought === null ? '' : 'sought'), soughtDueTick: shown?.dueTick ?? 0n, guard: shown?.guard ?? 0n,
    releaseMicros: shown?.releaseMicros ?? 0n, cellOpen: (shown?.leaveTick ?? 0n) > 0n, ledAtMicros: name?.ledAtMicros ?? 0n, ledToCell: name?.ledToCell ?? false, ledBy: name?.ledBy ?? 0n,
    warnedUntil, dearerUntil, day, clearedToday,
    soldTo: sold.map(({ buyer }) => buyer), soldDays: sold.map(row => row.day), soldBronze: sold.map(({ bronze }) => bronze), trust,
    knownKinds: known.map(({ kind }) => kind), knownWhat: known.map(({ what }) => what), knownOwed: known.map(({ owedBronze }) => owedBronze), knownUntil: known.map(({ untilMicros }) => untilMicros), knownWhen: known.map(({ when }) => when) }];
}

// ---- What happens by itself ----

interface Door { readonly from: Site; readonly to: Site }
/** `from`: the doors out of each place, with the island as one of them. `hops`: how many doors it is to a place from every other one. */
interface Doors { readonly from: ReadonlyMap<number, readonly Door[]>; readonly hops: Map<number, ReadonlyMap<number, number>> }
const doorsOf = new WeakMap<ContentRegistry, Doors>();
/** The rooms through which the guards go on their rounds. */
const visitedRooms = (registry: ContentRegistry, law: TownLawDefinition): ReadonlySet<number | undefined> => new Set((law.visits ?? []).flat().map(({ space }) => spaceOf(registry, space)));
/** The doors between the island and the rooms, as the content has them. Doors from one room to another count only in a house that the guards visit. */
function doors(registry: ContentRegistry): Doors {
  let known = doorsOf.get(registry);
  if (known === undefined) {
    const law = townLawOf(registry), visited = law === null ? new Set() : visitedRooms(registry, law), out = new Map<number, Door>(), into = new Map<number, Door>(), inner: Door[] = [];
    for (const space of registry.spaces.values()) for (const portal of space.portals ?? []) {
      const from = spaceOf(registry, portal.fromSpace), to = spaceOf(registry, portal.toSpace);
      if (from === undefined || to === undefined || from === to) continue;
      const door = { from: site(from, portal.fromTileX, portal.fromTileY), to: site(to, portal.toTileX, portal.toTileY) };
      if (from !== TOPSIDE_SPACE_ID && to !== TOPSIDE_SPACE_ID) { if (visited.has(from) && visited.has(to)) inner.push(door); }
      else if (to === TOPSIDE_SPACE_ID) { if (!out.has(from)) out.set(from, door); } else if (!into.has(to)) into.set(to, door);
    }
    // The room of the guards has no door of its own in the content: players are brought there and let out. The guards walk in and out where players come out.
    const room = law === null ? null : placeOf(registry, law.settle.room), street = law === null ? null : placeOf(registry, law.settle.out);
    if (room !== null && street !== null) { if (!out.has(room.spaceId)) out.set(room.spaceId, { from: room, to: street }); if (!into.has(room.spaceId)) into.set(room.spaceId, { from: street, to: room }); }
    const from = new Map<number, Door[]>();
    for (const door of [...out.values(), ...into.values(), ...inner]) from.set(door.from.spaceId, [...from.get(door.from.spaceId) ?? [], door]);
    doorsOf.set(registry, known = { from, hops: new Map() });
  }
  return known;
}
function hopsTo({ from, hops }: Doors, goal: number): ReadonlyMap<number, number> {
  let known = hops.get(goal);
  if (known === undefined) {
    const found = new Map([[goal, 0]]);
    for (let last = [goal], far = 1; last.length > 0; far += 1) {
      last = [...from].filter(([space, doors]) => !found.has(space) && doors.some(({ to }) => last.includes(to.spaceId))).map(([space]) => space);
      for (const space of last) found.set(space, far);
    }
    hops.set(goal, known = found);
  }
  return known;
}
/** The door to go through now on the way to a place elsewhere, or undefined. A house may have several: the one that lies best, and `kept` until they are through it. */
function doorTo(registry: ContentRegistry, npc: Site, goal: Site, kept = ''): Door | undefined {
  const known = doors(registry), hops = hopsTo(known, goal.spaceId), left = hops.get(npc.spaceId), steps = (a: Site, b: Site): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  if (left === undefined) return undefined;
  const way = ({ from, to }: Door): number => steps(npc, from) + (to.spaceId === goal.spaceId ? steps(to, goal) : 0), fit = (known.from.get(npc.spaceId) ?? []).filter(({ to }) => hops.get(to.spaceId) === left - 1);
  return fit.find(({ from }) => placeKey(from) === kept) ?? fit.reduce<Door | undefined>((best, one) => best === undefined || way(one) < way(best) ? one : best, undefined);
}
/** Where somebody comes out who leaves a house from here by the nearest doors, and how many tiles it is to there. Null: there is no such way. */
function outOfDoors(registry: ContentRegistry, at: Site): { readonly to: Site; readonly tiles: number } | null {
  let to = at, tiles = 0;
  while (to.spaceId !== TOPSIDE_SPACE_ID) { const door = doorTo(registry, to, site(TOPSIDE_SPACE_ID, 0, 0)); if (door === undefined) return null; tiles += apart(to, door.from); to = door.to; }
  return { to, tiles };
}
export const facingOf = (from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }): 'up' | 'down' | 'left' | 'right' =>
  Math.abs(to.x - from.x) > Math.abs(to.y - from.y) ? to.x < from.x ? 'left' : 'right' : to.y < from.y ? 'up' : 'down';
// A host can send someone out via the main hall without opening upstairs to patrols.
function frontStep(registry: ContentRegistry, front: string): Site | undefined {
  const hall = spaceOf(registry, front);
  return hall === undefined ? undefined : outOfDoors(registry, site(hall, 0, 0))?.to;
}
const answeringShelf = (stage?: string) => stage === 'marked' || stage === 'appearing' || stage === 'speaking' || stage === 'waiting';
/** The connection lease can outlive a closed client. End the visit with the connection itself. */
export function leaveShelf(ctx: Context, identity: Identity): void {
  const hand = ctx.db.town_hand.identity.find(identity);
  if (hand && shelfLock(hand.good)) ctx.db.town_hand.identity.delete(identity);
}

/** The private hand already follows the lock. The mark and the visit live only on that same row. */
function studyShelf(ctx: Context, one: Position, tick: bigint): void {
  if (!one.low || one.moving || !reachesGood(one, TOWER_SHELF) || ctx.db.town_hand.identity.find(one.identity) !== null) return;
  if (![...ctx.db.connection_presence_v2.by_identity.filter(one.identity)].some(p => ctx.db.connection_notice.connectionId.find(p.connectionId))) return;
  if (![...ctx.db.character_spell.by_identity.filter(one.identity)].some(spell => spell.learned)) return;
  if ((ctx.db.player_stats.identity.find(one.identity)?.healthCenti ?? 0) <= 0) return;
  keepHand(ctx, { identity: one.identity, good: TOWER_SHELF.id, stage: 'studying', sinceTick: tick, dueTick: tick + second(2), x: one.x, y: one.y, seenBy: 0n });
}
function stepShelf(ctx: Context, services: TownServices, registry: ContentRegistry, one: Position, hand: Hand, tick: bigint): boolean {
  const { identity, stage, dueTick } = hand;
  const cellar = registry.spaces.get(TOWER_SHELF.space);
  if (one.spaceId !== cellar?.spaceId || !cellar.roomPlan?.rooms.some(room => room.id === SHELF_VISIT.room && roomHolds(room, one.x / FIXED_UNITS_PER_PIXEL, one.y / FIXED_UNITS_PER_PIXEL)) || (ctx.db.player_stats.identity.find(identity)?.healthCenti ?? 0) <= 0) {
    leaveShelf(ctx, identity); return true;
  }
  if (stage === 'picking' || stage === 'easing') return false;
  if (stage === 'studying' || stage === 'covered') {
    if (!one.low || one.moving || one.x !== hand.x || one.y !== hand.y) leaveShelf(ctx, identity);
    else if (stage === 'studying' && tick >= dueTick) keepHand(ctx, { ...hand, stage: 'covered' });
    return true;
  }
  if (stage === 'reading') {
    if (tick >= dueTick || !reachesGood(one, TOWER_SHELF)) leaveShelf(ctx, identity);
    return true;
  }
  if (tick < dueTick) return true;
  const next = (stage: string, seconds: number) => keepHand(ctx, { ...hand, stage, sinceTick: tick, dueTick: tick + second(seconds) });
  if (stage === 'marked') next('appearing', .6);
  else if (stage === 'appearing') {
    ctx.db.active_dialogue.identity.delete(identity);
    next('speaking', 6);
  } else if (!services.mayBeLed(ctx, identity)) {
    // Nothing holds the controls during combat. Resume only when the usual escort rules allow it.
    next('waiting', 1);
  } else {
    const wizard = registry.npcs.get(TOWER_SHELF.owner), door = frontStep(registry, SHELF_VISIT.front);
    leaveShelf(ctx, identity);
    if (wizard && door) escort(ctx, services, one, door, BigInt(wizard.runtimeId));
  }
  return true;
}
/** Where somebody is led to who should not be here. */
export function wayOut(ctx: Context, registry: ContentRegistry, one: Position): Site | null {
  const out = registry.privateAreas.get(ctx.db.trespass.identity.find(one.identity)?.area as `private_area:${string}`)?.out;
  return out === undefined ? outOfDoors(registry, one)?.to ?? null : placeOf(registry, out);
}
/** How long a guard looks round at each stop inside a house. */
const LOOK_ROUND_SECONDS = 3;
/** Beside somebody. */
export const BESIDE_TILES = 1.5;
/** Whoever is held and goes this far has run away. */
const RAN_TILES = 4;
/** So long after the last look a guard still knows which door somebody took. */
const DOOR_SECONDS = 2;

/** One tick of the town. It returns everybody whose movement belongs to this file. */
export function tickTownLaw(ctx: Context, services: TownServices, env: TownTick): ReadonlySet<bigint> {
  const registry = services.registry(ctx), law = townLawOf(registry), owned = new Set<bigint>();
  if (law === null) return owned;
  const guards = law.guards.flatMap(plan => { const id = npcIdOf(registry, plan.npc); return id === null ? [] : [{ plan, id }]; });
  for (const { id } of guards) owned.add(id);
  // Whoever buys at night has a day of their own (`rounds` of their row), so nobody here moves them.
  const { tick } = env, player = new Map(env.players.map(one => [one.identity.toHexString(), one])), rooms = new Set([...law.goods.map(({ space }) => spaceOf(registry, space)), ...visitedRooms(registry, law)]);
  const roomId = spaceOf(registry, law.settle.room.space), about = env.players.filter(one => one.spaceId === roomId || rooms.has(one.spaceId) || (one.spaceId === TOPSIDE_SPACE_ID && insideTown(law, one)));

  const cellar = spaceOf(registry, TOWER_SHELF.space);
  for (const one of env.players) if (one.spaceId === cellar) studyShelf(ctx, one, tick);
  // The bars that fill.
  const taking = new Map<number, Position[]>(), hands = new Map<string, Hand>();
  for (const hand of [...ctx.db.town_hand.iter()]) {
    const key = hand.identity.toHexString(), one = player.get(key), lock = townLock(law, hand.good), good = townGood(law, hand.good) ?? lock, wild = wildChest(lock), drop = (): void => { ctx.db.town_hand.identity.delete(hand.identity); };
    if (one === undefined || good === null) { drop(); continue; }
    if (shelfLock(hand.good) && stepShelf(ctx, services, registry, one, hand, tick)) continue;
    if (hand.stage === 'asked') { if (askedAnswer(hand.sinceTick, tick) === 'forgotten') drop(); continue; }
    if (hand.stage === 'warned') { if (tick >= hand.dueTick) drop(); continue; }
    if ((!one.low && !wild) || one.moving || one.x !== hand.x || one.y !== hand.y || one.spaceId !== spaceOf(registry, good.space) || services.busyHands(ctx, hand.identity)) { drop(); continue; }
    hands.set(key, hand);
    // Whoever is known already is not looked at for it again. What the hands do meanwhile is written down when it is done.
    if (!wild && hand.good !== CELL_DOOR && !shelfLock(hand.good) && hand.seenBy === 0n) taking.set(one.spaceId, [...(taking.get(one.spaceId) ?? []), one]);
  }
  /** The guards on duty who look for nobody, the nearest to a place first. */
  const nearest = (to: Site): readonly Npc[] => {
    const hour = gameHour(env.calendarTick), onDuty = guards.filter(({ plan }) => onWatch(hour, plan)).flatMap(({ id }) => { const npc = ctx.db.world_npc.id.find(id), state = ctx.db.town_guard.npcId.find(id); return npc === null || npc.health === 0 || npc.wanderDirection === ASLEEP || npc.wanderDirection === 'sleep' || state?.target !== undefined ? [] : [npc]; });
    return onDuty.sort((a, b) => far(registry, a, to) - far(registry, b, to));
  };
  const inside = tickPrivateAreas(ctx, services, law, env,
    (one, area) => { const host = peopleIn(ctx, registry, one.spaceId).find(npc => belongs(registry, area, npc.id)); if (host !== undefined) say(ctx, law, host, 'closing', tick); },
    // They have gone by themselves, and the first time that is the end of it. Whoever is known for something else is another matter.
    identity => {
      const known = deedsOf(ctx, identity);
      if (isFirstStay(known)) waive(ctx, known);
      if (known.every(({ kind }) => kind === 'would_not_leave') && ctx.db.town_sought.identity.find(identity)?.stage !== 'sitting') ctx.db.town_sought.identity.delete(identity);
    }, ({ spaceId }, area) => { const at = threadAt(area); if (at !== null) ringThread(ctx, law, tick, { spaceId, ...at }, nearest); }).filter(({ unseen }) => unseen);
  if (env.watch.newNoises.length > 0) {
    hearTown(ctx, law, env, registry, inside, owned, spaceId => {
      if (spaceId === TOPSIDE_SPACE_ID) return true;
      const street = outOfDoors(registry, site(spaceId, 0, 0));
      return street !== null && insideTown(law, street.to);
    }, nearest);
  }
  watchRooms(ctx, services, law, env, registry, owned, about, taking, hands, inside);
  watchLand(ctx, services, law, env, registry, owned, inside);
  askWitnesses(ctx, services, law, env, registry, owned, player);
  // The few places that know of somebody without a witness. Somebody of the house has to be awake in it: they come, and do what they always do.
  for (const stranger of inside) if (stranger.area.withoutWitness === true && ctx.db.trespass.identity.find(stranger.one.identity)?.stage === 'unseen') {
    const host = peopleIn(ctx, registry, stranger.one.spaceId).filter(npc => belongs(registry, stranger.area, npc.id) && !isChild(registry, npc) && !isPursuing(ctx, npc.id)).sort((a, b) => apart(a, stranger.one) - apart(b, stranger.one))[0];
    if (host !== undefined) speakTo(ctx, services, law, registry, env, stranger, host, false);
  }
  // Whoever was not noticed until now has it.
  for (const [key, hand] of hands) {
    const seenBy = ctx.db.town_hand.identity.find(hand.identity)?.seenBy ?? 0n;
    if (tick < hand.dueTick || ctx.db.town_hand.identity.find(hand.identity)?.stage !== hand.stage) continue;
    // A lock one plays with waits for the player. It is only given up after a long time.
    if (hand.stage === 'picking') { ctx.db.town_hand.identity.delete(hand.identity); continue; }
    if (hand.stage === 'easing') { openLock(ctx, services, law, hand.identity, hand.good, { how: 'picked', seenBy }); continue; }
    finishTaking(ctx, services, law, env, registry, owned, player.get(key)!, { ...hand, seenBy });
  }

  // The watch room lets everybody out in time. It has no door of its own, so nobody may be forgotten in it.
  for (const sought of [...ctx.db.town_sought.iter()]) if (sought.stage === 'sitting') {
    const one = player.get(sought.identity.toHexString());
    if (one === undefined) continue;
    const over = sentenceOver(ctx, sought);
    if (over || one.spaceId !== roomId || (sought.leaveTick > 0n && tick >= sought.leaveTick)) {
      endSentence(ctx, one.identity, !over);
      if (!over && sought.leaveTick > 0n) {
        const witness = awakeNear(ctx, registry, one).find(npc => !isChild(registry, npc)
          && env.watch.notices(npc, owned.has(npc.id) ? law.senses.guards : law.senses.people, [one], undefined, COVER.behindLow).seen !== undefined);
        if (witness !== undefined) knowCrime(ctx, services, one.identity, 'broke_out', witness.id);
      }
      ctx.db.town_sought.identity.delete(one.identity);
      ctx.db.town_hand.identity.delete(one.identity);
    }
  }
  for (const one of env.players) if (one.spaceId === roomId && ctx.db.town_sought.identity.find(one.identity)?.stage !== 'sitting') letOut(ctx, services, registry, law, one);

  stepGuards(ctx, services, law, env, registry, guards, about, player);
  for (const id of stepPursuits(ctx, services, law, env, registry, player)) owned.add(id);
  for (const id of stepWoken(ctx, law, env)) owned.add(id);
  // Nobody is about: a guard who stands still costs nothing.
  return owned;
}
export function sentenceOver(ctx: Context, row: Sought): boolean {
  return row.releaseMicros > 0n ? nowOf(ctx) >= row.releaseMicros : tickOf(ctx) >= row.dueTick;
}
function letOut(ctx: Context, services: TownServices, registry: ContentRegistry, law: TownLawDefinition, one: Position): void {
  const out = placeOf(registry, law.settle.out), now = ctx.db.player_position.identity.find(one.identity);
  if (out !== null && now !== null) services.teleport(ctx, now, out.spaceId, out.x, out.y);
}

/** So long after a blow somebody may still look up and see who stands there. */
const WITNESS_TICKS = 10n;
/** Who saw what was done since the last tick. One who sees it is enough: they call, and it is known. */
function askWitnesses(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, guards: ReadonlySet<bigint>, player: ReadonlyMap<string, Position>): void {
  const { tick } = env;
  for (const deed of [...ctx.db.town_deed.iter()]) {
    const one = player.get(deed.identity.toHexString());
    if (one === undefined || tick > deed.sinceTick + WITNESS_TICKS || (one.spaceId === TOPSIDE_SPACE_ID && !insideTown(law, one))) { ctx.db.town_deed.id.delete(deed.id); continue; }
    const saw = awakeNear(ctx, registry, one).find(npc => npc.id !== deed.except && !isChild(registry, npc)
      && env.watch.notices(npc, guards.has(npc.id) ? law.senses.guards : law.senses.people, [one], undefined, COVER.behindLow).seen !== undefined);
    if (saw === undefined) continue;
    ctx.db.town_deed.id.delete(deed.id);
    knowCrime(ctx, services, deed.identity, deed.kind as CrimeKind, saw.id, deed.what);
    const meal = deed.kind === 'took_food' ? townGood(law, deed.what) : null;
    if (meal !== null) isGone(ctx, deed.identity, meal, honestWorth(registry, meal.item));
    say(ctx, law, saw, meal === null ? 'call' : 'meal', tick);
    // Nobody rings the bell of the town for a piece of bread.
    if (meal === null && (ctx.db.town_sought.identity.find(deed.identity) === null || isLedOut(ctx, deed.identity))) ringTownAlarm(ctx, tick);
    seek(ctx, one, tick, tick + second(guards.has(saw.id) ? 0 : law.chase.callSeconds));
  }
}
/** The people of the rooms in which somebody is: they turn their heads for whoever walks low, and see what is taken. */
function watchRooms(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, owned: ReadonlySet<bigint>, about: readonly Position[], taking: ReadonlyMap<number, readonly Position[]>, hands: ReadonlyMap<string, Hand>, inside: readonly Trespasser[]): void {
  const { tick, watch } = env;
  for (const spaceId of new Set([...about, ...inside.map(({ one }) => one)].filter(({ spaceId }) => spaceId !== TOPSIDE_SPACE_ID).map(({ spaceId }) => spaceId))) {
    const strangers = inside.filter(({ one }) => one.spaceId === spaceId), takers = taking.get(spaceId) ?? [], low = about.some(one => one.spaceId === spaceId && one.low);
    for (const npc of peopleIn(ctx, registry, spaceId)) {
      const doubt = ctx.db.npc_doubt.npcId.find(npc.id), guard = owned.has(npc.id), minded = strangers.filter(({ area }) => minds(registry, area, npc.id, guard));
      if (!low && takers.length === 0 && minded.length === 0 && doubt === null) continue;
      let facing = npc.facing;
      const near = doubt === null ? besideThem(law, env, npc, minded) : undefined;
      if (doubt !== null) facing = facingOf(npc, doubt);
      else if (near !== undefined) facing = facingOf(npc, near);
      else if (npc.wanderDirection === 'working') facing = calmLook(npc.id, tick, ahead(registry, npc)).facing;
      if (facing !== npc.facing && !npc.moving && !guard) env.write({ ...npc, facing, authorityTick: tick });
      // Whoever takes something from a counter has both hands above it: the counter hides nothing then. Somebody who only stands where they should not is hidden by it a little.
      const found = watch.look({ ...npc, facing }, guard ? law.senses.guards : law.senses.people, false, minded.length === 0 ? takers : [...new Set([...takers, ...minded.map(({ one }) => one)])], undefined, takers.length === 0 && minded.length > 0 ? COVER.behindLow : 0);
      // A child is no witness. They look, and that is all: no word, no warning, no guard.
      if (isChild(registry, npc)) {
        const stare = found.mood === 'sure' ? facingOf(npc, found.towards) : facing;
        if (stare !== facing && !npc.moving) env.write({ ...npc, facing: stare, authorityTick: tick });
        continue;
      }
      // Nobody wonders who that is whom they have just spoken to.
      if (found.mood === 'doubt' && doubt === null && !minded.some(({ one }) => ctx.db.trespass.identity.find(one.identity)?.seenBy === npc.id)) say(ctx, law, npc, 'wonder', tick);
      if (found.mood !== 'sure') continue;
      const key = found.towards.identity.toHexString(), hand = hands.get(key), name = nameOf(ctx, found.towards.identity), now = nowOf(ctx);
      if (hand === undefined || ctx.db.town_hand.identity.find(hand.identity)?.stage !== hand.stage) {
        const stranger = minded.find(({ one }) => one === found.towards);
        if (stranger !== undefined) speakTo(ctx, services, law, registry, env, stranger, npc, guard);
        continue;
      }
      if (hand.seenBy !== 0n) continue;
      if (name.warnedUntil <= now) {
        // The first time is no crime. There is time to step back.
        ctx.db.town_hand.identity.update({ ...hand, stage: 'warned', sinceTick: tick, dueTick: tick + second(law.taking.warnSeconds) });
        keepName(ctx, hand.identity, warnedName(law, name, now));
        say(ctx, law, npc, 'notice', tick);
      } else {
        ctx.db.town_hand.identity.update({ ...ctx.db.town_hand.identity.find(hand.identity)!, seenBy: npc.id });
        say(ctx, law, npc, 'call', tick);
        // A theft rings the bell, once for each chase. Somebody who only stands where they should not never does, but may still turn into a thief.
        if (ctx.db.town_sought.identity.find(hand.identity) === null || isLedOut(ctx, hand.identity)) ringTownAlarm(ctx, tick);
        seek(ctx, found.towards, tick, tick + second(guard ? 0 : law.chase.callSeconds));
      }
    }
  }
}
/** Somebody upright so near that one turns round for them, whatever way one looks. Whoever walks low slips by behind, and nobody hears through a deck who is above or below. */
const besideThem = (law: TownLawDefinition, env: TownTick, npc: Npc, strangers: readonly Trespasser[]): Position | undefined => strangers.find(({ one }) => !one.low && apart(npc, one) <= law.trespass.nearTiles && !deckParts(npc, one, env.ground(npc.spaceId, '')))?.one;
function speakTo(ctx: Context, services: TownServices, law: TownLawDefinition, registry: ContentRegistry, env: TownTick, stranger: Trespasser, npc: Npc, guard: boolean): void {
  const { tick } = env;
  // Whoever is after somebody has no words for others.
  if (isPursuing(ctx, npc.id)) return;
  const visit = !guard && stranger.area.answer === 'throw_out' ? HOUSE_VISITS.get(stranger.area.id) : undefined;
  const { identity } = stranger.one;
  // Do not spend a warning or start an ordinary pursuit while travel is
  // unsafe. A later attempt still needs a fresh sighting.
  const previous = visit && ctx.db.trespass.identity.find(identity);
  if (visit && previous && previous.asked > 0 && tick >= previous.dueTick) {
    const door = frontStep(registry, visit.front);
    if (door && services.mayBeLed(ctx, identity)) {
      ctx.db.trespass.identity.delete(identity);
      escort(ctx, services, stranger.one, door, npc.id);
    }
    return;
  }
  const word = seenInside(ctx, law, tick, stranger, npc, guard);
  if (word === null) return;
  if (word === 'leave' && visit) {
    say(ctx, law, npc, 'leave', tick, visit.warning);
    return;
  }
  // Behind a red line nobody says a word.
  if (word === 'strike' || word === 'throwOut') {
    if (word === 'throwOut') {
      say(ctx, law, npc, 'throwOut', tick);
      // A keeper who has to lead somebody out remembers it here. No island warrant.
      if (stranger.area.places.some(place => 'land' in place && place.landSpace !== undefined)) {
        const holder = law.standing?.find(rule => rule.concerns.includes(stranger.area.id))?.holder;
        if (holder) rememberLocal(ctx, registry, stranger.one.identity, { kind: 'crime', crime: 'would_not_leave', what: stranger.area.id }, holder);
      }
    }
    goAfter(ctx, registry, law, env, stranger.area, word === 'strike' ? 'strike' : 'throw_out', stranger.one, npc);
    return;
  }
  // Who comes after closing time hears another word than who goes into a bedroom. A guard calls nobody: they come over themselves.
  if (word === 'leave') say(ctx, law, npc, stranger.area.open.length > 0 ? 'closed' : 'leave', tick);
  else if (!guard) say(ctx, law, npc, word, tick);
  if (word === 'intruder') knowCrime(ctx, services, stranger.one.identity, 'would_not_leave', npc.id, stranger.area.id);
  if (word === 'intruder') seek(ctx, stranger.one, tick, tick + second(guard ? 0 : law.chase.callSeconds));
}
/** Out in the open only those who stand near can see somebody, and nobody turns their head for it. */
function watchLand(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, owned: ReadonlySet<bigint>, inside: readonly Trespasser[]): void {
  const strangers = inside.filter(({ one }) => one.spaceId === TOPSIDE_SPACE_ID), near = new Map<bigint, Npc>(), known = peopleOf(registry);
  for (const { one } of strangers) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const npc of ctx.db.world_npc.by_chunk.filter([TOPSIDE_SPACE_ID, one.chunkX + dx, one.chunkY + dy])) if (awake(known, npc)) near.set(npc.id, npc);
  for (const npc of near.values()) {
    const guard = owned.has(npc.id), minded = strangers.filter(({ area }) => minds(registry, area, npc.id, guard));
    if (minded.length === 0) continue;
    const near = besideThem(law, env, npc, minded), found = env.watch.look(near === undefined ? npc : { ...npc, facing: facingOf(npc, near) }, guard ? law.senses.guards : law.senses.people, false, minded.map(({ one }) => one), undefined, COVER.behindLow);
    const stranger = found.mood === 'sure' ? minded.find(({ one }) => one === found.towards) : undefined;
    if (stranger !== undefined) speakTo(ctx, services, law, registry, env, stranger, npc, guard);
  }
}
const ahead = (registry: ContentRegistry, npc: Npc): 'up' | 'down' | 'left' | 'right' => [...registry.npcs.values()].find(({ runtimeId }) => runtimeId === String(npc.id))?.facing ?? 'down';
/** Everybody awake in a room who belongs to the content. Animals, boats and enemies do not care about goblets. */
export function peopleIn(ctx: Context, registry: ContentRegistry, spaceId: number): readonly Npc[] {
  const known = peopleOf(registry);
  return [...ctx.db.world_npc.by_chunk.filter(spaceId)].filter(npc => awake(known, npc));
}
/** Everybody awake around somebody: in the same room, or in the squares of the land beside them. */
export function awakeNear(ctx: Context, registry: ContentRegistry, one: At): readonly Npc[] {
  const known = peopleOf(registry);
  return around(ctx, one).filter(npc => awake(known, npc));
}
type At = Pick<Position, 'spaceId' | 'x' | 'y'>;
function around(ctx: Context, one: At): readonly Npc[] {
  if (one.spaceId !== TOPSIDE_SPACE_ID) return [...ctx.db.world_npc.by_chunk.filter(one.spaceId)];
  const near = new Map<bigint, Npc>(), chunkX = chunkAt(one.x), chunkY = chunkAt(one.y);
  for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const npc of ctx.db.world_npc.by_chunk.filter([TOPSIDE_SPACE_ID, chunkX + dx, chunkY + dy])) near.set(npc.id, npc);
  return [...near.values()];
}
const awake = (known: ReadonlySet<string>, npc: Npc): boolean => known.has(String(npc.id)) && npc.health > 0 && npc.wanderDirection !== 'sleep' && npc.wanderDirection !== ASLEEP && npc.rider === undefined;
const guardsOf = new WeakMap<ContentRegistry, ReadonlySet<bigint>>();
export function guardIds(registry: ContentRegistry): ReadonlySet<bigint> {
  let known = guardsOf.get(registry);
  if (known === undefined) guardsOf.set(registry, known = new Set((townLawOf(registry)?.guards ?? []).flatMap(({ npc }) => { const id = npcIdOf(registry, npc); return id === null ? [] : [id]; })));
  return known;
}
/** Everybody who sleeps in the same room, or in the squares of the land around. */
export const sleepersNear = (ctx: Context, registry: ContentRegistry, one: At): readonly Npc[] => around(ctx, one).filter(npc => peopleOf(registry).has(String(npc.id)) && npc.health > 0 && npc.wanderDirection === 'sleep' && npc.rider === undefined);
const people = new WeakMap<ContentRegistry, ReadonlySet<string>>();
function peopleOf(registry: ContentRegistry): ReadonlySet<string> {
  let known = people.get(registry);
  if (known === undefined) people.set(registry, known = new Set([...registry.npcs.values()].filter(npc => npc.mount === undefined && npc.wildlifeProfile === undefined && npc.spawnPolicy !== 'dynamic' && npc.retired !== true && npc.id !== townLawOf(registry)?.buyer.npc).map(({ runtimeId }) => runtimeId)));
  return known;
}
/** Rows of other days are only there to say what is gone today. */
export function forgetOldDays(ctx: Context, identity: Identity): void {
  const day = realDay(nowOf(ctx));
  for (const old of [...ctx.db.town_taken.by_identity.filter(identity)]) if (!old.carried && old.day !== day) ctx.db.town_taken.id.delete(old.id);
}
export function putUnderCoat(ctx: Context, identity: Identity, good: string, item: string, carried = true): void {
  const row = { id: takenId(identity, good), identity, good, item, day: realDay(nowOf(ctx)), carried };
  if (ctx.db.town_taken.id.find(row.id) === null) ctx.db.town_taken.insert(row); else ctx.db.town_taken.id.update(row);
}
function finishTaking(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, owned: ReadonlySet<bigint>, one: Position, hand: Hand): void {
  const good: TownGood = townGood(law, hand.good)!;
  ctx.db.town_hand.identity.delete(hand.identity);
  forgetOldDays(ctx, hand.identity);
  if (!paperPresent(good.id, realDay(nowOf(ctx)))) return;
  putUnderCoat(ctx, hand.identity, good.id, good.item);
  // Whoever lets go before has taken nothing.
  knowCrime(ctx, services, hand.identity, `took_${good.size}`, hand.seenBy, good.id);
  // Something heavy scrapes. Whoever hears it turns round, and may still see who it was. Whoever has called the guard does not wonder any more.
  const reach = noiseReach('take', { ground: 'boards' }) * (good.size === 'heavy' ? 3 : good.size === 'large' ? 2 : 1);
  hearHand(ctx, law, registry, new Set([...owned, hand.seenBy]), one, reach, env);
}
/** Whoever hears a hand at work turns round, and wonders for a while. */
function hearHand(ctx: Context, law: TownLawDefinition, registry: ContentRegistry, deaf: ReadonlySet<bigint>, one: Position, reach: number, { tick, watch }: TownTick): void {
  for (const npc of peopleIn(ctx, registry, one.spaceId)) {
    if (deaf.has(npc.id) || ctx.db.npc_doubt.npcId.find(npc.id) !== null || !watch.hears(npc, { spaceId: one.spaceId, x: one.x, y: one.y, reach }, law.senses.people.hearingPermille)) continue;
    ctx.db.npc_doubt.insert({ npcId: npc.id, seen: false, dueTick: tick + second(WONDER_SECONDS), x: one.x, y: one.y });
    if (!isChild(registry, npc)) say(ctx, law, npc, 'wonder', tick);
  }
}
function seek(ctx: Context, one: Position, tick: bigint, dueTick: bigint): void {
  const before = ctx.db.town_sought.identity.find(one.identity), seen = { spaceId: one.spaceId, x: one.x, y: one.y, seenTick: tick };
  if (before === null) ctx.db.town_sought.insert({ identity: one.identity, stage: 'called', sinceTick: tick, dueTick, besideTick: 0n, guard: 0n, releaseMicros: 0n, leaveTick: 0n, ...seen });
  else if (before.stage === 'called' || before.stage === 'chase') ctx.db.town_sought.identity.update({ ...before, ...seen });
}

const searchOver = (law: TownLawDefinition, row: Sought, tick: bigint): boolean => tick - row.sinceTick >= second(3 * law.chase.giveUpSeconds);

function stepGuards(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, guards: readonly { readonly plan: TownGuard; readonly id: bigint }[], about: readonly Position[], player: ReadonlyMap<string, Position>): void {
  const wanted = [...ctx.db.town_sought.iter()].filter(({ stage }) => stage !== 'sitting'), { tick } = env;
  if (about.length === 0 && wanted.length === 0) return;
  const hour = gameHour(env.calendarTick), now = nowOf(ctx), crew: { plan: TownGuard; npc: Npc; state: Guard; duty: boolean }[] = [], asleep: Npc[] = [];
  for (const { plan, id } of guards) {
    const npc = ctx.db.world_npc.id.find(id);
    if (npc === null) continue;
    if (npc.wanderDirection === ASLEEP) { asleep.push(npc); continue; }
    let state = ctx.db.town_guard.npcId.find(id);
    if (state === null) ctx.db.town_guard.insert(state = { npcId: id, leg: 0, via: -1, target: undefined, goal: '', path: [], retryTick: 0n, waitTick: 0n, misses: 0 });
    crew.push({ plan, npc, state, duty: onWatch(hour, plan) });
  }
  // Who goes: the nearest one free, sooner if on duty. Only when everybody on duty is so far away that the way takes a third of the time after which guards
  // give up, somebody off duty is woken, if they are there first: from the far end of a castle nobody would come in time.
  const pace = playerWalkMilliTiles(registry) * law.chase.runPermille / 1_000_000;
  for (const sought of wanted) {
    if (sought.stage !== 'called' || crew.some(({ state }) => state.target?.isEqual(sought.identity))) continue;
    // Time spent waiting for a free guard counts too.
    if (searchOver(law, sought, tick)) { ctx.db.town_sought.identity.delete(sought.identity); continue; }
    const takes = ({ npc, duty }: (typeof crew)[number]): number => { const seconds = far(registry, npc, sought) / pace; return duty ? seconds > law.chase.giveUpSeconds / 3 ? seconds : 0 : seconds + law.chase.wakeSeconds; };
    const first = crew.filter(({ state }) => state.target === undefined).sort((a, b) => takes(a) - takes(b) || far(registry, a.npc, sought) - far(registry, b.npc, sought))[0];
    if (first !== undefined && tick < sought.dueTick + (first.duty ? 0n : second(law.chase.wakeSeconds))) continue;
    if (first !== undefined) first.state = { ...first.state, target: sought.identity, via: -1, path: [], goal: '', waitTick: 0n, misses: 0 };
  }
  const asked = [...ctx.db.trespass.iter()].filter(row => row.asked > 0 && (row.stage === 'asked' || row.stage === 'unseen'));
  for (const member of crew) {
    const before = ctx.db.town_guard.npcId.find(member.npc.id)!, state = { ...member.state };
    if (state.target === undefined) meetsKnownFace(ctx, law, env, member.npc, state, about);
    const target = state.target, sought = target === undefined ? null : ctx.db.town_sought.identity.find(target), one = target === undefined ? undefined : player.get(target.toHexString());
    let npc = member.npc;
    // The same guard goes with them, stands outside the bars and then resumes the round.
    const escorting = sought?.stage === 'sitting' && tick < sought.sinceTick + second(3);
    if (escorting) {
      const room = placeOf(registry, law.settle.room);
      npc = { ...npc, ...room, deck: false, facing: 'up', moving: false, wanderDirection: 'watching' };
    } else if (target !== undefined && (sought === null || sought.stage === 'sitting' || one === undefined)) {
      // The watch room has no street portal. The escort goes back to the watch post.
      if (npc.spaceId === spaceOf(registry, law.settle.room.space)) {
        const out = placeOf(registry, law.settle.out);
        if (out) npc = { ...npc, ...out, deck: false };
      }
      // They went home. What is known stays known, and nothing is lost.
      if (sought !== null && sought.stage !== 'sitting' && one === undefined) ctx.db.town_sought.identity.delete(target);
      Object.assign(state, { target: undefined, via: -1, path: [], goal: '', waitTick: 0n, misses: 0 });
    }
    if (state.target !== undefined) forgetsNoise(ctx, npc.id);
    if (!escorting && state.target !== undefined && sought !== null && one !== undefined) npc = follow(ctx, services, law, env, registry, member.plan, npc, state, sought, one, now);
    else if (!escorting) npc = looksAfter(ctx, law, env, registry, member.plan, npc, state, asleep) ?? waitsFor(npc, state, asked, player, tick)
      ?? attends(ctx, law, tick, npc, to => go(env, registry, member.plan, npc, state, standingOn(to), law.chase.walkPermille, to), () => state.misses >= 3, () => { Object.assign(state, { via: -1, path: [], goal: '', waitTick: 0n, misses: 0 }); })
      ?? patrol(env, law, registry, member.plan, npc, state, member.duty, () => visitTaken(registry, law, member, crew));
    if (npc !== member.npc && (npc.x !== member.npc.x || npc.y !== member.npc.y || npc.spaceId !== member.npc.spaceId || npc.facing !== member.npc.facing || npc.moving !== member.npc.moving || npc.wanderDirection !== member.npc.wanderDirection)) {
      env.write({ ...npc, chunkX: chunkAt(npc.x), chunkY: chunkAt(npc.y), authorityTick: tick });
    }
    if (JSON.stringify([state.leg, state.via, state.target?.toHexString(), state.goal, state.path, String(state.retryTick), String(state.waitTick), state.misses])
      !== JSON.stringify([before.leg, before.via, before.target?.toHexString(), before.goal, before.path, String(before.retryTick), String(before.waitTick), before.misses])) ctx.db.town_guard.npcId.update(state);
  }
}
/** So near a guard notices somebody on the ground whichever way they look, also in the dark. */
const SURE_TILES = 2;
/** How long a guard shakes somebody who sleeps. */
const SHAKE_SECONDS = 3;
/** A guard who finds another on the ground runs there and wakes them, and rings the bell of the town. Afterwards both look round, as does one who woke alone. Null: nothing is wrong. */
function looksAfter(ctx: Context, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, plan: TownGuard, npc: Npc, state: Guard, asleep: readonly Npc[]): Npc | null {
  const { tick } = env, standing = (facing = npc.facing): Npc => ({ ...npc, moving: false, facing, wanderDirection: 'watching' });
  if (npc.wanderDirection !== 'sleep' && looksAtTick(npc.id, tick)) {
    const found = asleep.find(mate => finds(env.watch, npc, law.senses.guards, mate, SURE_TILES)), known = ctx.db.npc_doubt.npcId.find(npc.id);
    if (found !== undefined) {
      if (known === null || known.x !== found.x || known.y !== found.y) {
        if (known === null) { say(ctx, law, npc, 'wonder', tick); if (npc.spaceId === TOPSIDE_SPACE_ID) ringTownAlarm(ctx, tick); }
        Object.assign(state, { path: [], goal: '', via: -1, waitTick: 0n, misses: 0 });
      }
      wondersAt(ctx, npc.id, found, tick + second(20));
    }
  }
  const doubt = ctx.db.npc_doubt.npcId.find(npc.id);
  // Only waking makes a guard look round in place. Leave sightings and noises elsewhere
  // to the patrol, including trespassers on the castle wall.
  const mate = doubt === null ? undefined : asleep.find(one => one.spaceId === npc.spaceId && Math.hypot(one.x - doubt.x, one.y - doubt.y) <= TILE_SIZE_FIXED);
  if (doubt === null || mate === undefined && (doubt.seen || doubt.x !== npc.x || doubt.y !== npc.y)) return null;
  if (mate === undefined) {
    if (tick >= doubt.dueTick) { ctx.db.npc_doubt.npcId.delete(npc.id); return null; }
    return standing((['down', 'left', 'up', 'right'] as const)[Number((tick + npc.id) / second(1.5) % 4n)]!);
  }
  if (apart(npc, mate) > BESIDE_TILES) { state.waitTick = 0n; return go(env, registry, plan, npc, state, site(mate.spaceId, tileOf(mate).tileX, tileOf(mate).tileY), law.chase.runPermille, mate) ?? standing(facingOf(npc, mate)); }
  if (state.waitTick === 0n) state.waitTick = tick + second(SHAKE_SECONDS);
  if (tick >= state.waitTick) { state.waitTick = 0n; wake(ctx, mate, tick, BOTH_LOOK_ROUND, env.write); wondersAt(ctx, npc.id, npc, tick + BOTH_LOOK_ROUND); }
  return standing(facingOf(npc, mate));
}
/** How far it is for a guard, with a guess for a way through doors. */
function far(registry: ContentRegistry, npc: Site, to: Site): number {
  if (npc.spaceId === to.spaceId) return apart(npc, to);
  const [here, there] = [npc, to].map(at => outOfDoors(registry, at) ?? { to: at, tiles: 0 }) as [{ to: Site; tiles: number }, { to: Site; tiles: number }];
  return 10 + here.tiles + there.tiles + Math.hypot(here.to.x - there.to.x, here.to.y - there.to.y) / TILE_SIZE_FIXED;
}
/** Looked for now, or known for something that is not settled. */
export const owesTown = (ctx: Context, identity: Identity): boolean => ctx.db.town_sought.identity.find(identity) !== null
  || owedDeeds(ctx, identity).length > 0;
/** A guard remembers who got away. */
function meetsKnownFace(ctx: Context, law: TownLawDefinition, env: TownTick, npc: Npc, state: Guard, about: readonly Position[]): void {
  if (!looksAtTick(npc.id, env.tick)) return;
  const faces = about.filter(one => one.spaceId === npc.spaceId && ctx.db.town_sought.identity.find(one.identity) === null && owedDeeds(ctx, one.identity).length > 0);
  if (faces.length === 0) return;
  const { seen } = env.watch.notices(npc, law.senses.guards, faces, undefined, COVER.behindLow);
  if (seen === undefined) return;
  seek(ctx, seen, env.tick, env.tick);
  Object.assign(state, { target: seen.identity, via: -1, path: [], goal: '', waitTick: 0n, misses: 0 });
}

function follow(ctx: Context, services: TownServices, law: TownLawDefinition, env: TownTick, registry: ContentRegistry, plan: TownGuard, npc: Npc, state: Guard, row: Sought, one: Position, now: bigint): Npc {
  const { tick, watch } = env, { chase } = law, keep = (next: Partial<Sought>): void => { row = { ...row, ...next }; ctx.db.town_sought.identity.update(row); };
  const free = (): void => { Object.assign(state, { target: undefined, via: -1, path: [], goal: '', waitTick: 0n, misses: 0 }); };
  const standing = (activity: string, facing = npc.facing): Npc => ({ ...npc, moving: false, facing, wanderDirection: activity });
  const lose = (): Npc => {
    ctx.db.town_sought.identity.delete(one.identity);
    say(ctx, law, npc, 'giveUp', tick); free();
    return standing('watching');
  };
  // Whoever is right above or below on another level is not beside them.
  const beside = (tiles: number): boolean => apart(npc, one) <= tiles && !deckParts(npc, one, env.ground(npc.spaceId, plan.npc));
  if (row.stage === 'held') {
    if (apart(npc, one) > RAN_TILES) {
      knowCrime(ctx, services, one.identity, 'ran_away', npc.id);
      keep({ stage: 'chase', spaceId: one.spaceId, x: one.x, y: one.y, seenTick: tick, besideTick: 0n });
    }
    else {
      if (tick >= row.dueTick) {
        // No answer is an answer too: they sit. In a fight, on a ferry, on a horse or in a scene the guard waits beside them until it is over.
        if (services.mayBeLed(ctx, one.identity)) { settle(ctx, services, registry, law, one, row, 'sit'); }
      }
      return standing('watching', facingOf(npc, one));
    }
  }
  const sees = beside(1) || (looksAtTick(npc.id, tick) && one.spaceId === npc.spaceId && watch.notices(npc, alarmedSenses(law.senses.guards), [one], undefined, COVER.behindLow).seen !== undefined);
  const followed = one.spaceId !== row.spaceId && row.stage === 'chase' && tick - row.seenTick <= second(DOOR_SECONDS);
  if (sees || followed) keep({ stage: 'chase', spaceId: one.spaceId, x: one.x, y: one.y, seenTick: followed && !sees ? row.seenTick : tick });
  const lost = tick - row.seenTick, fresh = lost <= second(1);
  if (fresh && beside(BESIDE_TILES)) {
    if (row.besideTick === 0n) keep({ besideTick: tick });
    else if (tick - row.besideTick >= second(chase.holdTenths / 10)) {
      const known = deedsOf(ctx, one.identity), guest = services.areas.guest(ctx, one.identity).newcomer === true;
      if (guest || isFirstStay(known) || owedDeeds(ctx, one.identity).length === 0) {
        // The first time that somebody would not leave they are seen to the door, and that is all. Whoever is new in the game never meets more than that.
        const led = isLedOut(ctx, one.identity) || guest;
        if (led && !services.mayBeLed(ctx, one.identity)) return standing('watching', facingOf(npc, one));
        if (known.length > 0) returnAll(ctx, one.identity);
        if (guest) forgetDeeds(ctx, one.identity); else waive(ctx, known);
        if (!led) keepName(ctx, one.identity, warnedName(law, nameOf(ctx, one.identity), now));
        ctx.db.town_sought.identity.delete(one.identity); ctx.db.town_hand.identity.delete(one.identity); say(ctx, law, npc, led && !guest ? 'leadOut' : 'moveOn', tick); free();
        const door = led ? wayOut(ctx, registry, one) : null;
        if (door !== null) {
          escort(ctx, services, one, door, npc.id);
          return { ...standing('watching'), deck: false, ...door };
        }
      } else {
        // A summons ends whichever shop or conversation was open. The charge itself stays on the private law view.
        ctx.db.active_dialogue.identity.delete(one.identity);
        ctx.db.town_hand.identity.delete(one.identity); keep({ stage: 'held', dueTick: tick + second(chase.chooseSeconds), guard: npc.id }); say(ctx, law, npc, 'hold', tick); state.path = [];
      }
      return standing('watching', facingOf(npc, one));
    }
  } else if (row.besideTick !== 0n) keep({ besideTick: 0n });
  const outside = npc.spaceId === TOPSIDE_SPACE_ID && !insideTown(law, npc);
  // While nobody of the watch has been there or seen them, the time of the search does not run: it is a long way through the town. Only the whole of it has an end.
  if ((row.stage !== 'called' && lost >= second(chase.giveUpSeconds)) || searchOver(law, row, tick) || outside) return lose();
  const last: Site = { spaceId: row.spaceId, x: row.x, y: row.y, ...(fresh && one.deck ? { deck: true } : {}) };
  if (apart(npc, last) <= BESIDE_TILES && !fresh) {
    // Nobody here. They look round, and speak while they do.
    if (state.waitTick === 0n) { state.waitTick = tick; say(ctx, law, npc, 'search', tick); }
    if (tick - state.waitTick >= second(chase.searchSeconds)) return lose();
    const turn = (['down', 'left', 'up', 'right'] as const)[Number((tick - state.waitTick) / second(1.5)) % 4]!;
    return standing('watching', turn);
  }
  if (apart(npc, last) <= 1.1 && (!fresh || beside(1.1))) return standing('watching', facingOf(npc, last));
  state.waitTick = 0n;
  return go(env, registry, plan, npc, state, standingOn(last), chase.runPermille, last) ?? standing('watching');
}

/** Whoever has asked somebody to leave stays until they have gone, and a moment longer to look whether they did. */
function waitsFor(npc: Npc, state: Guard, asked: readonly { readonly identity: Identity; readonly stage: string; readonly seenBy: bigint; readonly dueTick: bigint }[], player: ReadonlyMap<string, Position>, tick: bigint): Npc | null {
  const row = asked.find(({ identity, seenBy }) => seenBy === npc.id && player.get(identity.toHexString())?.spaceId === npc.spaceId);
  if (row?.stage === 'asked') state.waitTick = row.dueTick + second(LOOK_AGAIN_SECONDS);
  else if (row === undefined || tick >= state.waitTick) {
    // They have gone: no more time here than for a look round.
    if (state.waitTick > tick + second(LOOK_ROUND_SECONDS)) state.waitTick = 0n;
    return null;
  }
  return { ...npc, moving: false, facing: row.stage === 'asked' ? facingOf(npc, player.get(row.identity.toHexString())!) : npc.facing, wanderDirection: 'watching' };
}

interface OnWatch { readonly plan: TownGuard; readonly npc: Npc; readonly state: Guard; readonly duty: boolean }
/** Whether somebody else on duty is in the houses that guards visit, or goes there first. Whoever is inside already stays. */
function visitTaken(registry: ContentRegistry, law: TownLawDefinition, me: OnWatch, crew: readonly OnWatch[]): boolean {
  const rooms = visitedRooms(registry, law), long = ({ plan }: OnWatch): number => guardRound(law, plan).length;
  return !rooms.has(me.npc.spaceId) && crew.some(one => one !== me && one.duty
    && (rooms.has(one.npc.spaceId) || (one.npc.id < me.npc.id && one.state.target === undefined && visitEnd(law, one.plan, one.state.leg % long(one)) !== null)));
}
function patrol(env: TownTick, law: TownLawDefinition, registry: ContentRegistry, plan: TownGuard, npc: Npc, state: Guard, duty: boolean, taken: () => boolean): Npc {
  const round = guardRound(law, plan), after = duty ? visitEnd(law, plan, state.leg % round.length) : null;
  // The town keeps one of its guards: whoever finds the other one in the houses leaves the visit out this time.
  if (after !== null && taken()) Object.assign(state, { waitTick: 0n, leg: after % round.length, path: [], goal: '', via: -1, misses: 0 });
  const stop = duty ? round[state.leg % round.length]! : plan.rest, goal = placeOf(registry, stop), standing = (facing = npc.facing): Npc => ({ ...npc, moving: false, facing, wanderDirection: 'watching' });
  if (goal === null) { state.leg = (state.leg + 1) % round.length; return standing(); }
  // On the way nobody looks round, so the next room begins its own time.
  const there = arrived(npc, goal, env.ground(npc.spaceId, plan.npc));
  if (!there) state.waitTick = 0n;
  if (there) {
    // In the room of the guards the place to rest is beside their bed.
    if (!duty) return { ...standing('down'), ...(plan.rest.space === law.settle.room.space ? { wanderDirection: 'sleep' } : {}) };
    if (stop.space !== undefined) {
      if (state.waitTick === 0n) state.waitTick = env.tick + second(LOOK_ROUND_SECONDS);
      if (env.tick < state.waitTick) return standing((['down', 'left', 'right'] as const)[Number((state.waitTick - env.tick) / second(1)) % 3]!);
    }
    Object.assign(state, { waitTick: 0n, leg: (state.leg + 1) % round.length, path: [], goal: '', via: -1, misses: 0 });
    return standing();
  }
  const moved = go(env, registry, plan, npc, state, goal, law.chase.walkPermille);
  // A stop that nobody can reach now, because something stands there, is left out.
  if (moved === null && state.misses >= 3 && duty) Object.assign(state, { leg: (state.leg + 1) % round.length, misses: 0, path: [], goal: '', via: -1 });
  return moved ?? standing();
}

/** A place on the level of somebody: a deck and the ground below it are two places. */
export const levelled = (place: Site, { deck }: Site): Site => deck === true ? { ...place, deck } : place;
/** Free places close enough to speak to somebody, the nearest first. Whoever stands right at a counter stands on a tile whose middle is inside it. */
function placesBeside(map: CollisionMap, one: Site): readonly Site[] {
  const { tileX, tileY } = tileOf(one), found: Site[] = [];
  for (let y = -2; y <= 2; y += 1) for (let x = -2; x <= 2; x += 1) {
    const at = levelled(site(one.spaceId, tileX + x, tileY + y), one);
    if (apart(at, one) <= BESIDE_TILES && !positionCollides(at, map)) found.push(at);
  }
  return found.sort((a, b) => apart(a, one) - apart(b, one));
}
const streetsKnown = new WeakMap<TownLawDefinition, readonly (readonly TownGuard['round'][number][])[]>();
/** The stops out of doors of every guard. */
function streetsOf(law: TownLawDefinition): readonly (readonly TownGuard['round'][number][])[] {
  let known = streetsKnown.get(law);
  if (known === undefined) streetsKnown.set(law, known = law.guards.map(({ round }) => round.filter(({ space }) => space === undefined)));
  return known;
}
const placeKey = ({ spaceId, x, y, deck }: Site): string => `${spaceId}/${x}/${y}${deck === true ? '/up' : ''}`;
/** One tick of the way to a place anywhere in the town, through doors if need be. Null: no way now. */
function go(env: TownTick, registry: ContentRegistry, plan: TownGuard, npc: Npc, state: Guard, goal: Site, permille: number, chased?: Site): Npc | null {
  const rounds = streetsOf(townLawOf(registry)!), streets = rounds.flat(), inside = npc.spaceId !== TOPSIDE_SPACE_ID;
  const door = npc.spaceId === goal.spaceId ? undefined : doorTo(registry, npc, goal, state.goal);
  if (npc.spaceId !== goal.spaceId && door === undefined) return null;
  if (door !== undefined && present(npc, door.from)) {
    Object.assign(state, { path: [], goal: '', via: -1 });
    return { ...npc, ...door.to, deck: false, moving: true, wanderDirection: 'walking' };
  }
  let to: Site = door?.from ?? goal;
  const map = env.ground(npc.spaceId, plan.npc);
  if (map === null) return null;
  if (!inside) {
    // Far ways go along the rounds of all guards, which are known to be open. One of them alone does not reach every door.
    if (state.via >= 0 && state.via < streets.length && arrived(npc, placeOf(registry, streets[state.via]!)!, map)) state.via = -1;
    // The last stretch is walked to its end, though it may lead round a corner that is farther away.
    if (state.via < 0 && (state.path.length === 0 || state.goal !== placeKey(to))) state.via = roundLeg(rounds, { ...tileOf(npc), deck: aboveStreets(npc, map) }, { ...tileOf(to), deck: aboveStreets(to, map) }) ?? -1;
    if (state.via >= 0 && state.via < streets.length) to = placeOf(registry, streets[state.via]!)!;
  }
  const before = state.misses, moved = stepTo(env, registry, plan.npc, npc, state, to, permille, to === goal ? chased : undefined, chased !== undefined);
  if (moved === null && state.misses > before) state.via = -1;
  return moved;
}
/** The tile somebody stands on, on their own level. */
export const standingOn = (at: Site): Site => { const { tileX, tileY } = tileOf(at); return levelled(site(at.spaceId, tileX, tileY), at); };
/** One step to a place in the same room or on the same land. `beside`: it will do to come beside this one. `runs`: whoever is there may have another place in a moment. */
export function stepTo(env: TownTick, registry: ContentRegistry, definition: string, npc: Npc, state: Pick<Guard, 'path' | 'goal' | 'retryTick' | 'misses'>, to: Site, permille: number, beside?: Site, runs = beside !== undefined): Npc | null {
  const { tick } = env, map = env.ground(npc.spaceId, definition);
  if (map === null) return null;
  const key = placeKey(to);
  // Somebody who runs has a new place all the time. A new way every third of a second is enough.
  if (state.path.length === 0 || (state.goal !== key && (!runs || tick % 6n === 0n))) {
    if (tick < state.retryTick) return null;
    let way = route(map, npc, to);
    if (way.length === 0 && beside !== undefined && !same(npc, to)) for (const place of placesBeside(map, beside)) {
      if (same(npc, place)) return null;
      way = route(map, npc, place); if (way.length > 0) break;
    }
    if (way.length === 0 && !same(npc, to)) { Object.assign(state, { retryTick: tick + second(1), misses: Math.min(250, state.misses + 1), path: [] }); return null; }
    state.path = way.flatMap(({ x, y }) => [x, y]); state.goal = key;
  }
  let at: Point = npc, left = paceSteps(playerWalkMilliTiles(registry) * permille / 1_000, Number(tick % 1_000_000n));
  while (left > 0 && state.path.length >= 2) {
    const corner = { x: state.path[0]!, y: state.path[1]! }, next = advance(map, at, corner, left);
    if (next === null) { Object.assign(state, { path: [], retryTick: tick + second(.5), misses: Math.min(250, state.misses + 1) }); break; }
    left -= Math.round((Math.abs(next.x - at.x) + Math.abs(next.y - at.y)) * 16 / TILE_SIZE_FIXED);
    at = next;
    if (same(next, corner)) state.path = state.path.slice(2); else break;
  }
  if (at === npc) return state.path.length === 0 ? null : { ...npc, moving: true, wanderDirection: 'walking' };
  return { ...npc, x: at.x, y: at.y, deck: at.deck === true, facing: facingOf(npc, at), moving: true, wanderDirection: 'walking' };
}
