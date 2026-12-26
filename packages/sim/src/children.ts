import type { NpcContentDefinition } from './content/npc-definition.js';
import { CHILDREN_OUT, type PersonAct, type PersonRound, type PersonStop } from './content/people-life-definition.js';
import type { ContentRegistry } from './content/registry.js';
import { roundAt } from './people-days.js';
import { authorityDayIndex } from './time.js';

/**
 * The children of the town (`child: true` of `npc:`). One rule stands before every other: nothing ever happens to a child. Nobody can hurt, rob or
 * fight one, no enemy ever sees one, and a child never calls the guard. Whoever writes a fight, a theft or a look of an enemy asks here.
 */
type Row = { readonly id: bigint | string };
const NOBODY: ReadonlyMap<string, NpcContentDefinition> = new Map();
const known = new WeakMap<ContentRegistry, ReadonlyMap<string, NpcContentDefinition>>();
/** All children by their runtime id. */
export function childrenOf(registry: ContentRegistry | null | undefined): ReadonlyMap<string, NpcContentDefinition> {
  if (registry === null || registry === undefined) return NOBODY;
  let all = known.get(registry);
  if (all === undefined) known.set(registry, all = new Map([...registry.npcs.values()].filter(({ child }) => child === true).map(child => [child.runtimeId, child])));
  return all;
}
export const isChild = (registry: ContentRegistry | null | undefined, npc: Row): boolean => childrenOf(registry).has(String(npc.id));
/** Nobody wakes a sleeping child, not even to say something nice. */
export const childAsleep = (registry: ContentRegistry | null | undefined, npc: Row & { readonly wanderDirection: string }): boolean => npc.wanderDirection === 'sleep' && isChild(registry, npc);

/** What the world keeps about anybody that could say that they were hurt, chased, ridden or slain. */
interface Whole { readonly health: number; readonly lastHitCritical: boolean; readonly rider?: unknown; readonly panicUntilTick?: unknown; readonly panicSource?: unknown }
/** The row of a child as it may be written: whole and unafraid, whatever somebody wanted to write. The same row if there was nothing to mend. */
export function keptWhole<R extends Row & Whole>(registry: ContentRegistry, row: R): R {
  const health = childrenOf(registry).get(String(row.id))?.health;
  return health === undefined || row.health >= health && !row.lastHitCritical && row.rider === undefined && row.panicUntilTick === undefined && row.panicSource === undefined ? row
    : { ...row, health, lastHitCritical: false, rider: undefined, panicUntilTick: undefined, panicSource: undefined };
}

/** On bread day they are out all day. */
const BREAD_DAY_FROM = 8;
/** Every fifth day, counted from the first day of the world (Pace-D2; the seventh before days were long). A day begins at six in the morning. */
export const BREAD_DAY_EVERY = 5n;
export const isBreadDay = (calendarTick: bigint): boolean => (authorityDayIndex(calendarTick) + 1n) % BREAD_DAY_EVERY === 0n;
const BEDTIME = 21, WAKING = 7;

/** Where a child is at an hour: on their way outside, at home, or asleep there. */
export function childRound(child: NpcContentDefinition, hour: number, breadDay = false): PersonRound & { readonly home: boolean } {
  const out = hour >= (breadDay ? BREAD_DAY_FROM : CHILDREN_OUT.from) && hour < CHILDREN_OUT.to;
  const round = child.rounds === undefined || !out ? undefined : roundAt(child.rounds, child.home, Math.max(hour, CHILDREN_OUT.from));
  if (round !== undefined && !round.stops.includes(child.home)) return { ...round, home: false };
  if (hour >= BEDTIME || hour < WAKING) return { from: BEDTIME, to: WAKING, act: 'sleep', stops: [pillowSide(child)], stayTicks: 400, home: true };
  const { tileX, tileY } = child.home, here = { tileX, tileY, facing: 'down' } as const;
  return { from: WAKING, to: BEDTIME, act: 'stand', stops: [here, { ...here, act: 'sit' }, { ...here, act: 'talk' }], stayTicks: 700, home: true };
}
/** People sleep from the floor below their bed. A child without a bed has a bedroll where they stay. */
const pillowSide = ({ day, home }: NpcContentDefinition): PersonStop => day?.bed === undefined ? { tileX: home.tileX, tileY: home.tileY, facing: 'down' } : { tileX: day.bed.tileX, tileY: day.bed.tileY + 1, facing: 'down' };
/** The room a child goes home to. */
export const childHome = (child: NpcContentDefinition, asleep: boolean): number => asleep && child.day?.bed !== undefined ? child.day.bed.spaceId : child.home.spaceId;

/** Where somebody with a round of their own is about now. It follows from the clock alone, so the world and every screen know the same. */
export interface PersonNow { readonly stop: PersonStop; readonly act: PersonAct; readonly spaceId: number }
export function personStopAt(definition: NpcContentDefinition, id: bigint, tick: bigint, hour: number, breadDay = false): PersonNow | null {
  if (definition.rounds === undefined || definition.retired === true) return null;
  const child = definition.child === true ? childRound(definition, hour, breadDay) : undefined, round = child ?? roundAt(definition.rounds, definition.home, hour), turn = (tick + id * 137n) / BigInt(round.stayTicks);
  const stop = round.stops[Number(turn % BigInt(round.stops.length))]!;
  return { stop, act: stop.act ?? round.act, spaceId: child?.home === true ? childHome(definition, round.act === 'sleep') : child === undefined ? round.spaceId ?? definition.home.spaceId : 0 };
}
