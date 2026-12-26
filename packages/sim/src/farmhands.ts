import { DAY_MINUTES } from './calendar-pace.js';
import type { FarmhandsFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { movementPositionAllowed } from './movement.js';
import { stepNpcTowardPoint, type NpcFacing } from './npc.js';
import { TILE_SIZE_FIXED, type CollisionMap, type Vec2Fixed } from './state.js';
import { clockHoursAtCalendarTick } from './time.js';

/** Hired hands (wiki Roadmap/Farm Helpers and Vineyards). One lives in each hut, does the one job that hangs beside the
 * door, in its hours, for a wage out of the box on the wall. A hand uses the same crops, chests and racks as the farmer,
 * is slower, and never brings in the finest goods: those stay the farmer's own. */

export const FARMHAND_JOBS = ['rest', 'water', 'pick', 'carry', 'feed'] as const;
export type FarmhandJob = typeof FARMHAND_JOBS[number];
export const isFarmhandJob = (job: string): job is FarmhandJob => (FARMHAND_JOBS as readonly string[]).includes(job);
export const nextFarmhandJob = (job: string): FarmhandJob => FARMHAND_JOBS[(FARMHAND_JOBS.indexOf(job as FarmhandJob) + 1) % FARMHAND_JOBS.length]!;

/** Why a hand stands still, in words the farm can show. Empty while there is work. */
export type FarmhandWhy = '' | 'no_job' | 'night' | 'no_pay' | 'no_chest' | 'chest_full' | 'no_hay' | 'nothing_to_do';
export interface FarmhandState {
  readonly job: string;
  /** Bronze in the box. */
  readonly purse: number;
  /** The hour that is paid. The wage goes by hours of a day of 46 minutes, so work costs the same on a longer one. */
  readonly paidHour: number;
  readonly why: string;
  /** One sort of goods at a time, as it lay on the field. */
  readonly carryKind: string; readonly carryCount: number; readonly carryLabel: string;
  /** Where the hand is going: a sort of place and its number, or empty. */
  readonly errand: string; readonly errandX: number; readonly errandY: number;
  /** When the way began, and until when the hand is busy there (0 = on the way). */
  readonly sinceTick: number; readonly busyUntil: number;
}
export const newFarmhand = (): FarmhandState => ({ job: 'rest', purse: 0, paidHour: -1, why: 'no_job', carryKind: '', carryCount: 0, carryLabel: '', errand: '', errandX: 0, errandY: 0, sinceTick: 0, busyUntil: 0 });

export function farmhandRules(registry: Pick<ContentRegistry, 'balances'>): FarmhandsFields | null {
  for (const row of registry.balances.values()) if (row.retired !== true && 'profile' in row && row.profile === 'farmhands') return row.fields;
  return null;
}

export type ErrandKind = 'crop' | 'tree' | 'drop' | 'chest' | 'hay' | 'rack' | 'nest';
export interface Errand { readonly kind: ErrandKind; readonly id: string; readonly x: number; readonly y: number }
export const errandOf = (hand: FarmhandState): Errand | null => {
  const cut = hand.errand.indexOf(':');
  return cut < 0 ? null : { kind: hand.errand.slice(0, cut) as ErrandKind, id: hand.errand.slice(cut + 1), x: hand.errandX, y: hand.errandY };
};

/** Everything on the farm a hand could go to now. Goods say what they are, so that one basket never mixes two sorts. */
export interface FarmWork {
  readonly dry: readonly Errand[];
  readonly ripe: readonly (Errand & { readonly item: string; readonly label: string })[];
  readonly dropped: readonly (Errand & { readonly item: string; readonly label: string })[];
  readonly nests: readonly (Errand & { readonly item: string; readonly label: string })[];
  /** Racks with room. */
  readonly racks: readonly Errand[];
  readonly hay: readonly Errand[];
  /** A chest near the hut that takes what is carried. */
  readonly chests: readonly Errand[];
  readonly anyChest: boolean;
}
const nearest = <Place extends Errand>(places: readonly Place[], from: Vec2Fixed): Place | null => {
  let best: Place | null = null, least = Infinity;
  for (const place of places) { const far = Math.abs(place.x - from.x) + Math.abs(place.y - from.y); if (far < least) { best = place; least = far; } }
  return best;
};

/** The next way of a hand, or why there is none. */
export function nextErrand(rules: FarmhandsFields, hand: FarmhandState, from: Vec2Fixed, work: FarmWork): { readonly errand: Errand | null; readonly why: FarmhandWhy } {
  const go = (errand: Errand | null): { readonly errand: Errand | null; readonly why: FarmhandWhy } => ({ errand, why: errand === null ? 'nothing_to_do' : '' });
  const away = () => { const chest = nearest(work.chests, from); return chest === null ? { errand: null, why: work.anyChest ? 'chest_full' as const : 'no_chest' as const } : go(chest); };
  const holds = hand.carryCount > 0;
  if (hand.job === 'water') return holds ? away() : go(nearest(work.dry, from));
  if (hand.job === 'feed') {
    if (holds && hand.carryKind === 'hay') { const rack = nearest(work.racks, from); return rack === null ? away() : go(rack); }
    if (!holds && work.racks.length > 0 && work.hay.length > 0) return go(nearest(work.hay, from));
    const goods = gather(work.nests);
    if (goods !== null) return goods;
    return !holds && work.racks.length > 0 ? { errand: null, why: 'no_hay' } : holds ? away() : go(null);
  }
  if (hand.job === 'pick' || hand.job === 'carry') return gather(hand.job === 'pick' ? work.ripe : work.dropped) ?? (holds ? away() : go(null));
  return { errand: null, why: 'no_job' };

  /** Goods of the sort in the basket while there is room; a hand without a chest never empties the field into its arms. */
  function gather(places: FarmWork['ripe']): ReturnType<typeof nextErrand> | null {
    if (holds && hand.carryCount >= rules.basket) return away();
    const like = holds ? places.filter(({ item, label }) => item === hand.carryKind && label === hand.carryLabel) : places;
    if (like.length === 0) return null;
    return !holds && !work.anyChest ? { errand: null, why: 'no_chest' } : go(nearest(like, from));
  }
}

/** The hour on the clock, counted on over the days. */
export const farmHour = (calendarTick: bigint): number => Math.floor(clockHoursAtCalendarTick(calendarTick));
export const farmhandHours = (rules: FarmhandsFields, hour: number): boolean => hour % 24 >= rules.fromHour && hour % 24 < rules.untilHour;
/** What one press at the box pays: a whole working day. */
export const farmhandDayWage = (rules: FarmhandsFields): number => rules.wagePerHour * (rules.untilHour - rules.fromHour);
export const paidDays = (rules: FarmhandsFields, purse: number): number => Math.floor(purse / farmhandDayWage(rules) * 10) / 10;
/** A long day costs more than one press. The box holds the pay of three such days, if that is more than it held before. */
export const pursePaid = (rules: FarmhandsFields, purse: number, dayMinutes = DAY_MINUTES): number | null => {
  const next = purse + farmhandDayWage(rules);
  return next > farmhandDayWage(rules) * Math.max(rules.mostDays, Math.floor(3 * dayMinutes / DAY_MINUTES)) ? null : next;
};

export const INSIDE_HUT = 'inside_hut';
export interface FarmhandWalker {
  readonly id: bigint; readonly position: Vec2Fixed; readonly facing: NpcFacing; readonly moving: boolean; readonly activity: string;
  readonly nextDecisionTick: number;
}
export interface FarmhandStepInput {
  readonly authorityTick: number; readonly calendarTick: bigint; /** The calendar the wage goes by, where a day is longer. */ readonly wageTick?: bigint; readonly door: Vec2Fixed; readonly collision: CollisionMap;
  /** Looked at only when a hand needs a new way. */
  readonly work: () => FarmWork;
}
export interface FarmhandStep {
  readonly hand: FarmhandState; readonly walker: FarmhandWalker;
  /** What the hand has just finished: the world makes it happen. */
  readonly done: Errand | null;
}
const AT_WORK_FIXED = Math.floor(TILE_SIZE_FIXED * 1.1), AT_DOOR_FIXED = Math.floor(TILE_SIZE_FIXED * .5);
const noErrand = { errand: '', errandX: 0, errandY: 0, busyUntil: 0 } as const;

/** One tick of a hired hand. The same object comes back for whatever did not change. */
export function stepFarmhand(rules: FarmhandsFields, before: FarmhandState, walker: FarmhandWalker, input: FarmhandStepInput): FarmhandStep {
  const { authorityTick: tick, door } = input, hour = farmHour(input.calendarTick), wageHour = farmHour(input.wageTick ?? input.calendarTick);
  const say = (hand: FarmhandState, why: FarmhandWhy): FarmhandState => hand.why === why ? hand : { ...hand, why };
  let hand = before;
  // The wage is taken hour by hour, and only for hours in which somebody works.
  const works = isFarmhandJob(hand.job) && hand.job !== 'rest', inHours = farmhandHours(rules, hour);
  if (works && inHours && hand.paidHour !== wageHour && hand.purse >= rules.wagePerHour) hand = { ...hand, purse: hand.purse - rules.wagePerHour, paidHour: wageHour };
  const why: FarmhandWhy | null = !works ? 'no_job' : !inHours ? 'night' : hand.paidHour !== wageHour ? 'no_pay' : null;
  const walk = (target: Vec2Fixed, reach: number): FarmhandWalker => {
    const next = stepNpcTowardPoint({ id: walker.id, position: walker.position, home: door, facing: walker.facing, moving: walker.moving, wanderDirection: null, nextDecisionTick: walker.nextDecisionTick },
      target, tick, input.collision, reach, { speedFixed: rules.speedFixed, blockedRetryTicks: 12 });
    return { id: walker.id, position: next.position, facing: next.facing, moving: next.moving, activity: next.moving ? 'walk' : 'stand', nextDecisionTick: next.nextDecisionTick };
  };
  if (why !== null) {
    if (walker.activity === INSIDE_HUT) return { hand: say(hand, why), walker, done: null };
    // Home: what is in the hands stays there until the next day.
    if (hand.errand !== 'home:') hand = { ...hand, ...noErrand, errand: 'home:', sinceTick: tick };
    hand = say(hand, why);
    const near = Math.hypot(door.x - walker.position.x, door.y - walker.position.y) <= AT_DOOR_FIXED;
    if (near || tick - hand.sinceTick >= rules.lostTicks) return { hand: { ...hand, ...noErrand }, done: null,
      walker: { ...walker, position: door, facing: 'down', moving: false, activity: INSIDE_HUT, nextDecisionTick: tick } };
    return { hand, walker: walk(door, AT_DOOR_FIXED), done: null };
  }
  if (hand.errand === 'home:') hand = { ...hand, ...noErrand };
  if (walker.activity === INSIDE_HUT) return { hand: say(hand, ''), done: null, walker: { ...walker, position: door, facing: 'down', moving: false, activity: 'stand', nextDecisionTick: tick + rules.lookTicks } };
  const errand = errandOf(hand);
  if (errand === null) {
    if (tick < walker.nextDecisionTick) return { hand, walker, done: null };
    const next = nextErrand(rules, hand, walker.position, input.work());
    hand = say(hand, next.why);
    if (next.errand === null) return { hand, done: null, walker: { ...walker, moving: false, activity: 'stand', nextDecisionTick: tick + rules.lookTicks * 2 } };
    return { hand: { ...hand, errand: `${next.errand.kind}:${next.errand.id}`, errandX: next.errand.x, errandY: next.errand.y, sinceTick: tick, busyUntil: 0 }, walker, done: null };
  }
  if (hand.busyUntil > 0) {
    if (tick < hand.busyUntil) return { hand, walker, done: null };
    return { hand: { ...hand, ...noErrand }, done: errand, walker: { ...walker, moving: false, activity: 'stand', nextDecisionTick: tick + 6 } };
  }
  const dx = errand.x - walker.position.x, dy = errand.y - walker.position.y;
  if (Math.hypot(dx, dy) <= AT_WORK_FIXED) return {
    hand: { ...hand, busyUntil: tick + rules.workTicks }, done: null,
    walker: { ...walker, moving: false, activity: `work_${errand.kind === 'crop' ? hand.job : errand.kind}`, nextDecisionTick: tick,
      facing: Math.abs(dx) > Math.abs(dy) ? dx < 0 ? 'left' : 'right' : dy < 0 ? 'up' : 'down' },
  };
  // A house or a pond lies in between: after a while the hand has found a way round and stands beside the place.
  if (tick - hand.sinceTick >= rules.lostTicks) {
    const beside = [[0, 1], [-1, 0], [1, 0], [0, -1]].map(([x, y]) => ({ x: errand.x + x! * TILE_SIZE_FIXED, y: errand.y + y! * TILE_SIZE_FIXED }))
      .find((place) => movementPositionAllowed(place, place, input.collision));
    return { hand: beside === undefined ? { ...hand, ...noErrand } : hand, done: null,
      walker: { ...walker, position: beside ?? door, facing: 'down', moving: false, activity: 'stand', nextDecisionTick: tick + rules.lookTicks * 4 } };
  }
  return { hand, walker: walk(errand, AT_WORK_FIXED), done: null };
}

/** Into the basket: only one sort fits. */
export function basketWith(hand: FarmhandState, item: string, count: number, label: string): FarmhandState | null {
  if (count < 1) return hand;
  if (hand.carryCount > 0 && (hand.carryKind !== item || hand.carryLabel !== label)) return null;
  return { ...hand, carryKind: item, carryLabel: label, carryCount: hand.carryCount + count };
}
export const basketWithout = (hand: FarmhandState, count: number): FarmhandState => count >= hand.carryCount
  ? { ...hand, carryKind: '', carryLabel: '', carryCount: 0 } : { ...hand, carryCount: hand.carryCount - count };
