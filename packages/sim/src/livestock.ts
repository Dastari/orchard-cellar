import { calendarAtSteady, type CalendarLead } from './calendar-pace.js';
import type { FarmLivestockFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { CreatureContentDefinition, CreatureLivestock } from './content/world-definition.js';
import { runtimeResourceDefinition } from './content/runtime.js';
import { placeableObjectDefinition } from './crafting.js';
import { stepNpcTowardPoint, stepWanderingNpc, type WanderingNpcState } from './npc.js';
import { seasonAtCalendarTick } from './season-ticks.js';
import { farmStars, starsForPoints } from './stars.js';
import { TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';
import { AUTHORITY_TICKS_PER_DAY, clockHoursAtCalendarTick } from './time.js';

/** The animals of a farm (wiki Roadmap/Farm Helpers and Vineyards): bought young, at home in a barn or a coop, grown in a
 * few days. They graze by themselves, need hay in winter and like a hand on the neck. Nothing ever kills them or drives
 * them away: a neglected animal only gives less and plainer goods. */

export interface FarmAnimalState {
  /** The day it was born (days of the animals: 46 real minutes, however long the day of the world is), was last looked after by the clock, was last stroked. */
  readonly bornDay: number; readonly settledDay: number; readonly strokedDay: number;
  /** The day of its last wool, milk or eggs. A young one has none before it is grown. */
  readonly givenDay: number;
  /** From 0 to 100. */
  readonly care: number;
  /** It found nothing to eat the last winter night. */
  readonly hungry: boolean;
}

export function farmLivestock(registry: Pick<ContentRegistry, 'balances'>): FarmLivestockFields | null {
  for (const row of registry.balances.values()) if (row.retired !== true && 'profile' in row && row.profile === 'farm_livestock') return row.fields;
  return null;
}
export const calendarDay = (calendarTick: bigint): number => Number((calendarTick > 0n ? calendarTick : 0n) / BigInt(AUTHORITY_TICKS_PER_DAY));
/** The winter date when this animal day began, or null while the herd can graze. */
export const winterOnFarmDay = (lead: CalendarLead) => (day: number): number | null => {
  const tick = calendarAtSteady(lead, BigInt(day) * BigInt(AUTHORITY_TICKS_PER_DAY));
  return seasonAtCalendarTick(tick) === 'winter' ? calendarDay(tick) : null;
};

export const newFarmAnimal = (rules: FarmLivestockFields, day: number): FarmAnimalState =>
  ({ bornDay: day, settledDay: day, strokedDay: day - 1, givenDay: day, care: rules.startCare, hungry: false });
export const farmAnimalGrown = (livestock: CreatureLivestock, state: Pick<FarmAnimalState, 'bornDay'>, day: number): boolean =>
  day >= state.bornDay + livestock.growDays;

const kept = (rules: FarmLivestockFields, care: number): number => Math.max(rules.leastCare, Math.min(100, care));

/**
 * The days that have gone by since somebody last looked, for all animals of one farm together, in the order of the days.
 * In winter each eats one hay a day from the racks. Only the last days count, so a long absence costs no more than a short one.
 */
export function settleFarmAnimals<Row extends FarmAnimalState>(
  rules: FarmLivestockFields, animals: readonly Row[], hay: number, today: number, winterDate = winterOnFarmDay(0n),
): { readonly animals: readonly Row[]; readonly hayEaten: number } {
  let left = hay;
  const rows = animals.map((row) => ({ ...row }));
  const first = Math.max(Math.min(today, ...rows.map(({ settledDay }) => settledDay)), today - rules.catchUpDays);
  let previous = winterDate(first - 1);
  for (let day = first; day < today; day += 1) {
    const winter = winterDate(day);
    for (const row of rows) {
      if (row.settledDay > day) continue;
      // settledDay and hungry already record the last meal. A newborn or a
      // herd beyond the catch-up limit still needs its first ration.
      const alreadyFed = winter === previous && !row.hungry && day > row.bornDay && (day > first || row.settledDay >= first);
      const fed = winter === null || alreadyFed || left > 0;
      if (winter !== null && !alreadyFed && fed) left -= 1;
      const change = (fed ? rules.careFed : -rules.careHungry) + (row.strokedDay >= day ? rules.careStroked : -rules.careForgotten);
      // Grass and hay alone keep an animal content, no more. The rest of the way is the farmer's.
      const next = kept(rules, row.care + change);
      Object.assign(row, { care: change > 0 && row.strokedDay < day ? Math.max(row.care, Math.min(next, rules.contentCare)) : next, hungry: !fed });
    }
    previous = winter;
  }
  return { animals: rows.map((row) => ({ ...row, settledDay: Math.max(row.settledDay, today) })), hayEaten: hay - left };
}

export const mayStroke = (state: FarmAnimalState, day: number): boolean => state.strokedDay < day;
export const strokedAnimal = <Row extends FarmAnimalState>(state: Row, day: number): Row => ({ ...state, strokedDay: day });

export interface AnimalGoods { readonly itemKind: string; readonly quantity: number; readonly stars: number }
/** How many gifts of this animal wait: wool one after its days, eggs up to the room in the nest. */
export function animalGiftsReady(livestock: CreatureLivestock, state: FarmAnimalState, day: number): number {
  if (!farmAnimalGrown(livestock, state, day)) return 0;
  const since = Math.max(state.givenDay, state.bornDay + livestock.growDays - livestock.gives.everyDays);
  return Math.min(livestock.gives.keeps, Math.floor(Math.max(0, day - since) / livestock.gives.everyDays));
}
/** What it gives now. Care decides how much and, with the farmer's skill, how good. */
export function animalGoods(
  registry: Pick<ContentRegistry, 'balances'>, livestock: CreatureLivestock, state: FarmAnimalState, day: number,
  farmer: { readonly farmingLevel: number; readonly herdKeeper: number },
): AnimalGoods | null {
  const gifts = animalGiftsReady(livestock, state, day), rules = farmLivestock(registry), stars = farmStars(registry);
  if (gifts < 1 || rules === null) return null;
  const each = livestock.gives.count + (state.care >= rules.plentyCare ? livestock.gives.extra : 0);
  const skill = stars === null ? 0 : Math.min(1, farmer.farmingLevel / stars.fullSkillLevel);
  const points = Math.floor(state.care * (100 - rules.skillPoints) / 100 + rules.skillPoints * skill + 1e-9);
  return { itemKind: livestock.gives.item.slice('item:'.length), quantity: gifts * each + Math.max(0, Math.min(2, farmer.herdKeeper)),
    stars: stars === null ? 0 : starsForPoints(stars, points) };
}
export const givenAnimal = <Row extends FarmAnimalState>(state: Row, day: number): Row => ({ ...state, givenDay: day });

/** What one sees from afar: the young one, a coat that grows back, a full udder. */
export type FarmAnimalLook = 'young' | 'plain' | 'shorn' | 'half';
export function farmAnimalLook(livestock: CreatureLivestock, state: FarmAnimalState, day: number): FarmAnimalLook {
  if (!farmAnimalGrown(livestock, state, day)) return 'young';
  if (livestock.coat !== true || animalGiftsReady(livestock, state, day) > 0) return 'plain';
  return day - state.givenDay < livestock.gives.everyDays / 2 ? 'shorn' : 'half';
}

export type AnimalHand = 'gather' | 'needs_tool' | 'stroke' | 'content';
/** What E does to an animal of the farm. Goods come first; what lies in a nest is taken there. */
export function farmAnimalHand(
  livestock: CreatureLivestock, state: FarmAnimalState, day: number, holds: (itemKind: string) => boolean,
): AnimalHand {
  const { tool, nest } = livestock.gives;
  if (nest !== true && animalGiftsReady(livestock, state, day) > 0) {
    if (tool === undefined || holds(tool.slice('item:'.length))) return 'gather';
    if (!mayStroke(state, day)) return 'needs_tool';
  }
  return mayStroke(state, day) ? 'stroke' : 'content';
}

/** The creature that a young one from a shop grows into. */
export function livestockOfYoung(registry: Pick<ContentRegistry, 'creatures'>, itemKind: string): (CreatureContentDefinition & { readonly livestock: CreatureLivestock }) | null {
  for (const creature of registry.creatures.values()) {
    if (creature.retired !== true && creature.livestock?.young === `item:${itemKind}`) return creature as CreatureContentDefinition & { readonly livestock: CreatureLivestock };
  }
  return null;
}

/** The homes on a farm that still have a place, in the order they were built. */
export function homeWithRoom<Home extends { readonly id: bigint; readonly room: number }>(
  homes: readonly Home[], livesIn: readonly { readonly homeId: bigint }[],
): Home | null {
  return [...homes].sort((one, two) => one.id < two.id ? -1 : one.id > two.id ? 1 : 0)
    .find((home) => livesIn.filter(({ homeId }) => homeId === home.id).length < home.room) ?? null;
}

/** Before the middle of the front wall, where the animals go in and out. */
export const barnDoor = (home: { readonly tileX: number; readonly tileY: number }, size: { readonly width: number; readonly height: number }): Vec2Fixed => ({
  x: Math.floor((home.tileX + size.width / 2) * TILE_SIZE_FIXED), y: Math.floor((home.tileY + size.height + .5) * TILE_SIZE_FIXED),
});

export const INSIDE_BARN = 'inside_barn';
/** The hours in which the animals are in: from evening until the sun is up. */
export function barnHours(rules: FarmLivestockFields, calendarTick: bigint): boolean {
  const hour = clockHoursAtCalendarTick(calendarTick) % 24;
  return hour >= rules.inAtHour || hour < rules.outAtHour;
}

export interface FarmAnimalStep {
  readonly authorityTick: number; readonly calendarTick: bigint; readonly collision: CollisionMap;
  readonly door: Vec2Fixed;
  /** A rack with hay in it, in winter. */
  readonly rack?: Vec2Fixed | null;
}
export interface MovingFarmAnimal {
  readonly id: bigint; readonly position: Vec2Fixed; readonly facing: WanderingNpcState['facing']; readonly moving: boolean;
  readonly activity: string; readonly nextDecisionTick: number;
}
const WALK_DOOR_FIXED = Math.floor(TILE_SIZE_FIXED * .6), AT_RACK_FIXED = Math.floor(TILE_SIZE_FIXED * 1.4);
/** How long an animal may look for its door before it is simply home: a fence must never keep it out all night. */
const LOST_TICKS = 1200;

/** One step of an animal on its farm: out in the morning, about the yard by day, to the hay in winter, home in the evening. */
export function stepFarmAnimal(rules: FarmLivestockFields, state: MovingFarmAnimal, step: FarmAnimalStep): MovingFarmAnimal {
  const { authorityTick, door } = step, inside = state.activity === INSIDE_BARN;
  const walker: WanderingNpcState = { id: state.id, position: state.position, home: door, facing: state.facing, moving: state.moving,
    wanderDirection: state.moving ? state.facing : null, nextDecisionTick: state.nextDecisionTick };
  const tuning = { radiusFixed: rules.roamTiles * TILE_SIZE_FIXED, speedFixed: rules.speedFixed, decisionMinimumTicks: 50, decisionJitterTicks: 90, blockedRetryTicks: 12 };
  if (barnHours(rules, step.calendarTick)) {
    if (inside) return state;
    const lost = state.activity.startsWith('home:') ? authorityTick - Number(state.activity.slice(5)) >= LOST_TICKS : false;
    const near = Math.hypot(door.x - state.position.x, door.y - state.position.y) <= WALK_DOOR_FIXED;
    if (near || lost) return { ...state, position: door, facing: 'down', moving: false, activity: INSIDE_BARN, nextDecisionTick: authorityTick };
    const next = stepNpcTowardPoint(walker, door, authorityTick, step.collision, WALK_DOOR_FIXED, { ...tuning, speedFixed: rules.speedFixed * 2 });
    return { id: state.id, position: next.position, facing: next.facing, moving: next.moving, nextDecisionTick: next.nextDecisionTick,
      activity: state.activity.startsWith('home:') ? state.activity : `home:${authorityTick}` };
  }
  if (inside) {
    // One after the other, not all through the door at once.
    if (authorityTick < state.nextDecisionTick + Number(state.id % 12n) * 30) return state;
    return { ...state, position: door, facing: 'down', moving: false, activity: 'rest', nextDecisionTick: authorityTick };
  }
  const rack = step.rack ?? null;
  if (rack !== null && Math.floor(authorityTick / 1500 + Number(state.id % 7n) / 7) % 2 === 0) {
    if (Math.hypot(rack.x - state.position.x, rack.y - state.position.y) <= AT_RACK_FIXED) {
      return state.activity === 'graze' && !state.moving ? state : { ...state, moving: false, activity: 'graze', nextDecisionTick: authorityTick + 60,
        facing: Math.abs(rack.x - state.position.x) > Math.abs(rack.y - state.position.y) ? (rack.x < state.position.x ? 'left' : 'right') : rack.y < state.position.y ? 'up' : 'down' };
    }
    const next = stepNpcTowardPoint(walker, rack, authorityTick, step.collision, AT_RACK_FIXED, tuning);
    return { id: state.id, position: next.position, facing: next.facing, moving: next.moving, activity: next.moving ? 'walk' : 'rest', nextDecisionTick: next.nextDecisionTick };
  }
  if (!state.moving && authorityTick < state.nextDecisionTick) return state;
  const next = stepWanderingNpc(walker, authorityTick, step.collision, tuning);
  // Head down for most of the day, now and then a look round, and longer still than on the way.
  const pause = next.moving ? 0 : 60 + (authorityTick * 7 + Number(state.id) * 31) % 140;
  return { id: state.id, position: next.position, facing: next.facing, moving: next.moving, nextDecisionTick: next.nextDecisionTick + pause,
    activity: next.moving ? 'walk' : (authorityTick + Number(state.id)) % 4 === 0 ? 'rest' : 'graze' };
}

export interface Flower { readonly kind: string; readonly tileX: number; readonly tileY: number }
/** What blooms on a farm: fruit trees in spring, flowers of the field, and garden flowers of the house. */
export function farmFlowers(
  registry: ContentRegistry, calendarTick: bigint,
  rows: {
    readonly trees: Iterable<{ readonly kind: string; readonly definitionId?: string; readonly tileX: number; readonly tileY: number; readonly growthStage: number; readonly depleted: boolean }>;
    readonly crops: Iterable<{ readonly cropKind: string; readonly tileX: number; readonly tileY: number }>;
    readonly placeables: Iterable<{ readonly kind: string; readonly definitionId: string; readonly tileX: number; readonly tileY: number; readonly carriedBy?: unknown }>;
  },
): readonly Flower[] {
  const spring = seasonAtCalendarTick(calendarTick) === 'spring';
  const harvest = (kind: string) => registry.crops.get(`crop:${kind}`)?.harvestItem;
  return [
    ...[...rows.trees].filter((tree) => {
      const definition = spring && !tree.depleted && tree.growthStage >= 3 ? runtimeResourceDefinition(registry, tree) : null;
      return definition?.fruitHarvest !== undefined && definition.vine === undefined;
    }).map(({ kind, tileX, tileY }) => ({ kind, tileX, tileY })),
    ...[...rows.crops].filter(({ cropKind }) => { const item = harvest(cropKind); return item !== undefined && registry.items.get(item)?.tags.includes('crop.flower') === true; })
      .map(({ cropKind, tileX, tileY }) => ({ kind: cropKind, tileX, tileY })),
    ...[...rows.placeables].filter((row) => row.carriedBy === undefined && placeableObjectDefinition(registry, row)?.components.identity?.tags.includes('garden.flower') === true)
      .map(({ kind, tileX, tileY }) => ({ kind, tileX, tileY })),
  ];
}
/** How much quicker a hive is, in percent: each flower in reach counts, and each sort of flower counts again. */
export function beePace(registry: Pick<ContentRegistry, 'balances'>, flowers: readonly Flower[], hive: { readonly tileX: number; readonly tileY: number }): number {
  const bees = farmLivestock(registry)?.bees;
  if (bees === undefined) return 0;
  const near = flowers.filter(({ tileX, tileY }) => Math.max(Math.abs(tileX - hive.tileX), Math.abs(tileY - hive.tileY)) <= bees.reachTiles);
  return Math.min(bees.mostPercent, near.length * bees.percentEach + new Set(near.map(({ kind }) => kind)).size * bees.percentSort);
}
