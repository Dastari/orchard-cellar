import type { CombatStatusKind } from './content/combat-ability-definition.js';
import type { ContentRegistry } from './content/registry.js';
import type { Direction } from './state.js';
export { COMBAT_STATUS_KINDS } from './content/combat-ability-definition.js';

/**
 * Statuses of a fight (wiki: Systems/Enemy Abilities#Statuses), the same words for players and enemies. The world keeps one
 * row for each who has one and each kind; world and client ask here what it does to a step, so nobody is pulled back.
 */
export interface StatusBalance {
  /** Of the blow that brought it, each second, in permille. */
  readonly burning: number; readonly poisoned: number;
  /** Percent slower. */
  readonly chilled: number; readonly slowed: number;
  /** After roots or fear nobody is held again for so many ticks. */
  readonly steady: number;
  /** So many ticks nobody notices somebody who has just woken after a knockout, unless they strike. */
  readonly unseen: number;
}
const USUAL: StatusBalance = { burning: 150, poisoned: 100, chilled: 25, slowed: 40, steady: 200, unseen: 400 };
/** The rows `balance:status_*`, by the field they fill. */
export const STATUS_BALANCE_ROWS: Readonly<Record<keyof StatusBalance, string>> = {
  burning: 'status_burning_damage', poisoned: 'status_poisoned_damage', chilled: 'status_chilled_slow', slowed: 'status_slowed_slow', steady: 'status_steady_ticks', unseen: 'status_unseen_ticks',
};
export function statusBalance(registry: Pick<ContentRegistry, 'balances'>): StatusBalance {
  const read = (field: keyof StatusBalance): number => {
    const row = registry.balances.get(`balance:${STATUS_BALANCE_ROWS[field]}`), value = row !== undefined && row.retired !== true && 'value' in row ? row.value : undefined;
    return typeof value === 'number' && value >= 0 ? value : USUAL[field];
  };
  return { burning: read('burning'), poisoned: read('poisoned'), chilled: read('chilled'), slowed: read('slowed'), steady: read('steady'), unseen: read('unseen') };
}
/** Both take the feet from somebody, so one does not follow the other. */
export const holdsFeet = (kind: CombatStatusKind): boolean => kind === 'rooted' || kind === 'afraid';
/** What a status hurts each second. It never fells anybody: that is left to a blow one can see. */
export const STATUS_LEAST_HEALTH_CENTI = 100;

/** Clockwise from the north, so that a number can stand for a direction. */
const ROUND: readonly Direction[] = ['up', 'upRight', 'right', 'downRight', 'down', 'downLeft', 'left', 'upLeft'];
/** The number of the way that leads from what frightens. */
export function flightNumber(from: { readonly x: number; readonly y: number }, at: { readonly x: number; readonly y: number }): number {
  return (Math.round(Math.atan2(at.x - from.x, from.y - at.y) / (Math.PI / 4)) + 8) % 8;
}
export const flightDirection = (amount: number): Direction => ROUND[amount % 8]!;

export interface StatusRow { readonly kind: string; readonly amount: number }
export interface StatusStep { readonly direction: Direction | null; readonly permille: number }
/** One step of somebody on foot: roots hold it, fear turns it round, and of all that slows only the worst counts. Dragging a sleeper slows as well. */
export function stepWithStatus(statuses: readonly StatusRow[], direction: Direction | null, permille: number): StatusStep {
  if (direction === null || statuses.length === 0) return { direction, permille };
  if (statuses.some(({ kind }) => kind === 'rooted')) return { direction: null, permille };
  const fear = statuses.find(({ kind }) => kind === 'afraid'), slow = Math.max(0, ...statuses.filter(({ kind }) => kind === 'slowed' || kind === 'chilled' || kind === 'dragging').map(({ amount }) => amount));
  return { direction: fear === undefined ? direction : flightDirection(fear.amount), permille: Math.round(permille * (100 - Math.min(90, slow)) / 100) };
}
