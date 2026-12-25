import type { FarmVisitsFields } from './content/balance-definition.js';
import type { ContentRegistry } from './content/registry.js';

/** Who may come onto a farm (wiki Roadmap/Opening a Farm). The owner chooses one of three ways at the door of the house or
 * at a farm sign. Coming in is all this decides: what somebody may do there follows from their role alone. */

/** `mine`: only those who work here. `friends`: guests as well. `everybody`: whoever passes. */
export const FARM_WAYS = ['mine', 'friends', 'everybody'] as const;
export type FarmWay = typeof FARM_WAYS[number];
export const isFarmWay = (way: string): way is FarmWay => (FARM_WAYS as readonly string[]).includes(way);
export const nextFarmWay = (way: FarmWay): FarmWay => FARM_WAYS[(FARM_WAYS.indexOf(way) + 1) % FARM_WAYS.length]!;

/** A farm from before this rule has an open or a closed gate, and a closed one has always let its guests in: that is `friends`. */
export interface FarmDoorState { readonly gateOpen: boolean; readonly friendsWelcome: boolean }
export const farmWay = ({ gateOpen, friendsWelcome }: FarmDoorState): FarmWay => gateOpen ? 'everybody' : friendsWelcome ? 'friends' : 'mine';
export const farmDoorState = (way: FarmWay): FarmDoorState => ({ gateOpen: way === 'everybody', friendsWelcome: way !== 'mine' });

export function farmVisitRules(registry: Pick<ContentRegistry, 'balances'>): FarmVisitsFields | null {
  for (const row of registry.balances.values()) if (row.retired !== true && 'profile' in row && row.profile === 'farm_visits') return row.fields;
  return null;
}

/** One stranger at the gate. `asked` until the owner answers, `visit` once they are let in, `refused` when it is not the day for it. */
export type FarmVisitState = 'asked' | 'visit' | 'refused';
export interface FarmVisit { readonly state: string; readonly untilTick: bigint }
export const visitNow = (visit: FarmVisit | null | undefined, tick: bigint): FarmVisitState | null =>
  visit === null || visit === undefined || tick >= visit.untilTick ? null : visit.state as FarmVisitState;

/** `belongs` is what the land rules say of somebody's role on a closed farm. */
export function mayComeIn(way: FarmWay, role: string | null, belongs: boolean, visit: FarmVisit | null | undefined, tick: bigint): boolean {
  return way === 'everybody' || (belongs && (way === 'friends' || role !== 'guest')) || visitNow(visit, tick) === 'visit';
}

/** Why a knock is of no use now, as the code of the refusal, or null when it is heard. */
export function knockRefusal(rules: FarmVisitsFields | null, visit: FarmVisit | null | undefined, ownerHears: boolean, tick: bigint): string | null {
  if (rules === null || !rules.knocking) return 'homestead_private';
  const now = visitNow(visit, tick);
  if (now === 'asked') return 'farm_already_knocked';
  if (now === 'refused') return 'farm_not_today';
  return ownerHears ? null : 'farm_nobody_home';
}

export const FARM_ANSWERS = ['visit', 'friend', 'no'] as const;
export type FarmAnswer = typeof FARM_ANSWERS[number];
export const isFarmAnswer = (answer: string): answer is FarmAnswer => (FARM_ANSWERS as readonly string[]).includes(answer);
/** What is written down of a knock and of its answer. A friend gets the role of a guest besides, and comes in at once. */
export const knocked = (rules: FarmVisitsFields, tick: bigint): FarmVisit => ({ state: 'asked', untilTick: tick + BigInt(rules.heardTicks) });
export const answered = (rules: FarmVisitsFields, answer: FarmAnswer, tick: bigint): FarmVisit => answer === 'no'
  ? { state: 'refused', untilTick: tick + BigInt(rules.refusedTicks) } : { state: 'visit', untilTick: tick + BigInt(rules.visitTicks) };
