/** The law of a town: what a thing costs that is not one's own, and what people remember. Pure rules, all numbers from content. */
import type { ContentRegistry } from './content/registry.js';
import type { TownGood, TownGuard, TownLawDefinition, TownPlace, TownTrade } from './content/town-law-definition.js';
import type { ItemContentDefinition } from './content/definitions.js';
import { AUTHORITY_HZ } from './net-timing.js';
import { TOPSIDE_SPACE_ID } from './spaces.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type Vec2Fixed } from './state.js';
import { streetlampState } from './streetlamp.js';
import { authorityDayProgress, clockMinutesAtDayProgress } from './time.js';
import { tilesPerSecond, travelPace } from './travel-pace.js';

export const townLawOf = (registry: Pick<ContentRegistry, 'townLaws'>): TownLawDefinition | null => [...registry.townLaws.values()].find(({ retired }) => retired !== true) ?? null;
export const townGood = (law: TownLawDefinition, id: string): TownGood | null => law.goods.find(good => good.id === id) ?? null;

/** What an honest maker gets for it. */
export const honestWorth = (registry: Pick<ContentRegistry, 'items'>, item: string): number => registry.items.get(item as `item:${string}`)?.economy.sell ?? 0;

/** How near one has to stand to the foot of the furniture. */
export const TAKING_REACH_FIXED = Math.round(1.6 * TILE_SIZE_FIXED);
/** Where a thing stands, as somebody who reaches for it feels it. */
export const goodPoint = (good: Pick<TownGood, 'x' | 'y'>): Vec2Fixed => ({ x: good.x * FIXED_UNITS_PER_PIXEL, y: good.y * FIXED_UNITS_PER_PIXEL });
export const reachesGood = (from: Vec2Fixed, good: Pick<TownGood, 'x' | 'y'>): boolean => {
  const at = goodPoint(good);
  return (from.x - at.x) ** 2 + (from.y - at.y) ** 2 <= TAKING_REACH_FIXED ** 2;
};
/** After the first press one has time to think and time to read; only then the second one counts, and not for ever. */
export const ASKED_FROM_TICKS = Math.round(.4 * AUTHORITY_HZ), ASKED_UNTIL_TICKS = 12 * AUTHORITY_HZ;
export const askedAnswer = (asked: bigint, tick: bigint): 'early' | 'counts' | 'forgotten' =>
  tick < asked + BigInt(ASKED_FROM_TICKS) ? 'early' : tick > asked + BigInt(ASKED_UNTIL_TICKS) ? 'forgotten' : 'counts';

export const takingTicks = (law: TownLawDefinition, good: Pick<TownGood, 'size'>, worth: number): number =>
  Math.round((law.taking.tenths[good.size] + (worth > law.taking.dearFromBronze ? law.taking.dearTenths : 0)) * AUTHORITY_HZ / 10);

/** Whether an hour lies in a watch that may run past midnight. */
export const onWatch = (hour: number, { fromHour, untilHour }: { readonly fromHour: number; readonly untilHour: number }): boolean =>
  fromHour === untilHour || (fromHour < untilHour ? hour >= fromHour && hour < untilHour : hour >= fromHour || hour < untilHour);

/** What a guard carries is the lantern players can carry. */
export const GUARD_LANTERN = 'lantern';
export interface GuardLanterns {
  readonly light: NonNullable<ItemContentDefinition['light']>;
  /** The guards, by the number of their row in the world. */
  readonly guards: ReadonlyMap<bigint, TownGuard>;
  /** Whether the lantern of this row burns in this place. Undefined: nobody who carries one. */
  readonly lit: (npc: bigint, spaceId: number) => boolean | undefined;
}
const guardsByContent = new WeakMap<object, ReadonlyMap<bigint, TownGuard>>();
/** The lanterns of the guards at this time of the world: lit from dusk until dawn, by the clock of the street lamps. In the open they always are, in a room
 * only on duty. The world, for what others see, and every screen, for the picture, ask this one rule, so the light is the same for everybody. */
export function guardLanterns(registry: Pick<ContentRegistry, 'townLaws' | 'items' | 'npcs'>, calendarTick: bigint): GuardLanterns | null {
  const light = registry.items.get(`item:${GUARD_LANTERN}`)?.light;
  if (light === undefined) return null;
  let guards = guardsByContent.get(registry.townLaws);
  if (guards === undefined) guardsByContent.set(registry.townLaws, guards = new Map((townLawOf(registry)?.guards ?? []).flatMap(plan => {
    const id = registry.npcs.get(plan.npc)?.runtimeId; return id === undefined ? [] : [[BigInt(id), plan] as const];
  })));
  const dark = guards.size > 0 && streetlampState('{}', calendarTick).lit, hour = Math.floor(clockMinutesAtDayProgress(authorityDayProgress(calendarTick)) / 60), all = guards;
  return { light, guards, lit: (npc, spaceId) => { const plan = all.get(npc); return plan === undefined ? undefined : dark && (spaceId === TOPSIDE_SPACE_ID || onWatch(hour, plan)); } };
}
export const insideTown = (law: TownLawDefinition, at: Vec2Fixed): boolean => {
  const x = at.x / TILE_SIZE_FIXED, y = at.y / TILE_SIZE_FIXED;
  return x >= law.edge.left && x <= law.edge.right + 1 && y >= law.edge.top && y <= law.edge.bottom + 1;
};

/** The three ways to settle with a guard. In each of them the things go back. */
export const SETTLE_WAYS = ['give_back', 'pay', 'sit'] as const;
export type SettleWay = (typeof SETTLE_WAYS)[number];
export const isSettleWay = (value: string): value is SettleWay => (SETTLE_WAYS as readonly string[]).includes(value);
/** What it costs in bronze. Whoever has little pays little: never more than a share of what they carry. */
export function settleBill(law: TownLawDefinition, way: SettleWay, worth: number, purse: number): number {
  if (way === 'sit') return 0;
  const { backPermille, payPermille, pursePermille } = law.settle;
  return Math.min(Math.ceil(worth * (way === 'pay' ? payPermille : backPermille) / 1_000), Math.floor(purse * pursePermille / 1_000));
}

export interface TownName {
  /** All in microseconds of real time; 0 means not at all. */
  readonly warnedUntil: bigint; readonly settledUntil: bigint; readonly soughtUntil: bigint; readonly dearerUntil: bigint;
  /** Whose shop remembers. */ readonly keeper: string;
  /** The real day the counters belong to. */ readonly day: number;
  readonly timesToday: number; readonly clearedToday: number;
}
export const GOOD_NAME: TownName = { warnedUntil: 0n, settledUntil: 0n, soughtUntil: 0n, dearerUntil: 0n, keeper: '', day: 0, timesToday: 0, clearedToday: 0 };
const MINUTE = 60_000_000n, DAY = 86_400_000_000n;
export const realDay = (micros: bigint): number => Number(micros / DAY);
/** The counters of today. */
export const nameToday = (name: TownName, micros: bigint): TownName => name.day === realDay(micros) ? name : { ...name, day: realDay(micros), timesToday: 0, clearedToday: 0 };
export const warnedName = (law: TownLawDefinition, name: TownName, micros: bigint): TownName => ({ ...nameToday(name, micros), warnedUntil: micros + BigInt(law.memory.warnedMinutes) * MINUTE });
/** Nobody got the things back, but they know the face. */
export const soughtName = (law: TownLawDefinition, name: TownName, micros: bigint): TownName => ({ ...nameToday(name, micros), soughtUntil: micros + BigInt(law.memory.soughtMinutes) * MINUTE });
/** Held and settled. Only who neither paid nor sat is remembered by the keeper. */
export function settledName(law: TownLawDefinition, name: TownName, way: SettleWay, keeper: string, micros: bigint): TownName {
  const today = nameToday(name, micros), timesToday = today.timesToday + 1;
  return { ...today, timesToday, soughtUntil: 0n,
    ...(way === 'give_back' ? { keeper, settledUntil: micros + BigInt(law.memory.settledMinutes) * MINUTE } : {}),
    ...(timesToday >= law.memory.manyADay ? { dearerUntil: BigInt(realDay(micros) + 1) * DAY } : {}) };
}
/** What this shop asks more and pays less, in thousandths. No door is ever shut. */
export const dearerPermille = (law: TownLawDefinition | null, name: TownName | null, npc: string, micros: bigint): number =>
  law !== null && name !== null && (name.dearerUntil > micros || (name.settledUntil > micros && name.keeper === npc)) ? law.memory.dearerPermille : 0;
export const askedPrice = (bronze: number, dearer: number): number => dearer === 0 ? bronze : Math.ceil(bronze * (1_000 + dearer) / 1_000);
export const paidPrice = (bronze: number, dearer: number): number => dearer === 0 ? bronze : Math.floor(bronze * (1_000 - dearer) / 1_000);

/** The prices of a shop that remembers. */
export const townPrices = <E extends { readonly buyPriceBronze: number | null; readonly sellPriceBronze: number } | null>(economy: E, dearer: number): E =>
  economy === null || dearer === 0 ? economy : { ...economy, buyPriceBronze: economy.buyPriceBronze === null ? null : askedPrice(economy.buyPriceBronze, dearer), sellPriceBronze: paidPrice(economy.sellPriceBronze, dearer) };

/** What somebody pays who does not ask: a share of the honest price, up to so much on one real day, and after that a share of that share. */
export interface BuyerTerms { readonly payPermille: number; readonly fullBronzeADay: number; readonly afterPermille: number }
/** The one who buys from everybody. */
export const ANYBODYS_BUYER = 'fence:anybody';
export interface TownBuyer { readonly id: string; readonly npc: `npc:${string}`; readonly fromHour: number; readonly untilHour: number; /** What they know about, or null for a little of everything. */ readonly trade: TownTrade | null }
/** Everybody who buys and is there, and who does so for somebody trusted so far. Whoever is not trusted learns nothing about the others. */
export const buyersFor = (law: TownLawDefinition, trust: number): readonly TownBuyer[] => [{ id: ANYBODYS_BUYER, npc: law.buyer.npc, fromHour: law.buyer.fromHour, untilHour: law.buyer.untilHour, trade: null },
  ...law.fences.flatMap(({ id, npc, fromHour, untilHour, trade, steps }) => npc === undefined || trust < steps[0]!.trust ? [] : [{ id, npc, fromHour, untilHour, trade }])];
/** What this buyer pays for this kind of goods. Null: they do not deal with somebody trusted so little. */
export function buyerTerms(law: TownLawDefinition, buyer: string, trade: TownTrade | undefined, trust: number): BuyerTerms | null {
  if (buyer === ANYBODYS_BUYER) return law.buyer;
  const fence = law.fences.find(({ id }) => id === buyer), step = fence?.steps.filter(one => one.trust <= trust).at(-1);
  return fence === undefined || step === undefined ? null : { payPermille: fence.trade === trade ? step.kindPermille : fence.restPermille, fullBronzeADay: step.fullBronzeADay, afterPermille: fence.afterPermille };
}
/** The price before the limit of the day. It is what counts towards that limit. */
export const fullPrice = ({ payPermille }: BuyerTerms, worth: number): number => Math.floor(worth * payPermille / 1_000);
/** What they give for a thing, after what they bought from the same person today already. */
export function buyerGives(terms: BuyerTerms, worth: number, soldToday: number): number {
  const price = fullPrice(terms, worth), full = Math.min(price, Math.max(0, terms.fullBronzeADay - soldToday));
  return full + Math.floor((price - full) * terms.afterPermille / 1_000);
}
export const clearingCosts = (law: TownLawDefinition, worth: number): number => Math.ceil(worth * law.buyer.clearPermille / 1_000);

/** What a player walks in a second, in thousandths of a tile. */
export const playerWalkMilliTiles = (registry: Pick<ContentRegistry, 'balances'>): number => Math.round(tilesPerSecond(travelPace(registry).walk) * 1_000);
/** Whole pixels somebody walks in this tick who makes so many thousandths of a tile a second. */
export const paceSteps = (milliTiles: number, tick: number): number => {
  const at = (when: number): number => Math.floor(when * milliTiles * 16 / 1_000 / AUTHORITY_HZ);
  return at(tick + 1) - at(tick);
};
const wholeRounds = new WeakMap<TownGuard, readonly TownPlace[]>();
/** The round of a guard with the houses they visit: as many times round as there are visits, with another one each time. */
export function guardRound({ visits }: Pick<TownLawDefinition, 'visits'>, guard: TownGuard): readonly TownPlace[] {
  const { round, visits: goes } = guard;
  if (goes === undefined || visits === undefined) return round;
  let whole = wholeRounds.get(guard);
  if (whole === undefined) wholeRounds.set(guard, whole = visits.flatMap((_, lap) => [...round.slice(0, goes.after + 1), ...visits[(goes.first + lap) % visits.length]!, ...round.slice(goes.after + 1)]));
  return whole;
}
/** The stop of the whole round that comes after the visit this one belongs to, or null for a stop that is no part of a visit. */
export function visitEnd({ visits }: Pick<TownLawDefinition, 'visits'>, { round, visits: goes }: TownGuard, leg: number): number | null {
  if (goes === undefined || visits === undefined) return null;
  for (let lap = 0, start = 0; lap < visits.length; lap += 1) {
    const from = start + goes.after + 1, stops = visits[(goes.first + lap) % visits.length]!.length;
    if (leg >= from && leg < from + stops) return from + stops;
    start += round.length + stops;
  }
  return null;
}
interface Stop { readonly tileX: number; readonly tileY: number; /** Up on a deck. */ readonly deck?: boolean }
/** The next stop on the way to `goal`, as its place in all rounds one after the other, or null when the rest is walked straight. The rounds of all
 * guards together are the streets of the town: each is a circle, and from one to another it goes where they come near. Onto a deck and down again it
 * goes only between two stops of one round that follow each other, which stand at the two ends of a stair.
 * A round may come by the same place twice. */
export function roundLeg(rounds: readonly (readonly Stop[])[], from: Stop, goal: Stop, straight = 14): number | null {
  const far = (a: Stop, b: Stop): number => Math.abs(a.tileX - b.tileX) + Math.abs(a.tileY - b.tileY), stops = rounds.flat(), level = (a: Stop, b: Stop): boolean => (a.deck === true) === (b.deck === true);
  if (level(from, goal) && far(from, goal) <= straight) return null;
  const nearest = (to: Stop): number => stops.reduce((best, stop, at) => level(stop, to) && (best < 0 || far(stop, to) < far(stops[best]!, to)) ? at : best, -1);
  const here = nearest(from), there = nearest(goal);
  if (here < 0 || there < 0) return null;
  // The last stretch may begin with a way round a house. It is not left again for the stop it began at.
  if (here === there) return far(from, goal) <= far(stops[there]!, goal) + straight ? null : here;
  const off = far(from, stops[here]!) > 1;
  if (off && level(from, goal) && far(from, goal) <= far(from, stops[here]!)) return null;
  if (off && from.deck !== true) return here;
  // From the goal back to here, so that the first step is known at the end.
  const cost = stops.map((_, at) => at === there ? 0 : Infinity), next = stops.map(() => there), open = new Set(stops.keys()), circle = rounds.flatMap((round, number) => round.map((_, at) => ({ number, at, long: round.length })));
  while (open.has(here)) {
    const at = [...open].reduce((best, one) => cost[one]! < cost[best]! ? one : best);
    if (cost[at] === Infinity) return null;
    open.delete(at);
    for (const one of open) {
      const a = circle[at]!, b = circle[one]!, step = Math.abs(a.at - b.at), way = far(stops[at]!, stops[one]!);
      if (way > 0 && a.number === b.number ? step !== 1 && step !== a.long - 1 : way > straight || !level(stops[at]!, stops[one]!)) continue;
      if (cost[at]! + way < cost[one]!) { cost[one] = cost[at]! + way; next[one] = way === 0 ? next[at]! : at; }
    }
  }
  const on = next[here]!;
  // On a deck nothing is in the way: whoever is called turns to the stair at once, and not first to a stop behind them.
  return off && !(level(stops[on]!, from) && far(from, stops[on]!) < far(stops[here]!, stops[on]!)) ? here : on;
}
