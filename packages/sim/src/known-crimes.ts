/** What a place with guards knows that somebody did, and what it costs when they are held. Pure rules, all prices from content. */
import type { TownLawDefinition } from './content/town-law-definition.js';

export interface KnownDeed {
  /** A name in `crimes` of the law. */ readonly kind: string;
  /** The thing, the lock or the private area it was about, or nothing. */ readonly what: string;
  /** What was taken and is gone since, in bronze. */ readonly owedBronze: number;
  /** Real time, in microseconds. After it nobody remembers. */ readonly untilMicros: bigint;
  /** The first time somebody would not leave. They were shown the door, and it costs nothing. */ readonly waived: boolean;
}
export const remembered = <D extends KnownDeed>(deeds: readonly D[], micros: bigint): readonly D[] => deeds.filter(({ untilMicros }) => untilMicros > micros);
/** What has to be settled. */
export const openDeeds = <D extends KnownDeed>(deeds: readonly D[], micros: bigint): readonly D[] => remembered(deeds, micros).filter(({ waived }) => !waived);
/** Nothing but one time of not leaving, so there is only a way out. `deeds` are all that are remembered. */
export const isFirstStay = (deeds: readonly KnownDeed[]): boolean => deeds.length === 1 && deeds[0]!.kind === 'would_not_leave' && !deeds[0]!.waived;

/** The two answers to a guard. In both the things under the coat go back. */
export const SETTLE_WAYS = ['pay', 'sit'] as const;
export type SettleWay = (typeof SETTLE_WAYS)[number];
export const isSettleWay = (value: string): value is SettleWay => (SETTLE_WAYS as readonly string[]).includes(value);
export interface Settlement { readonly bronze: number; readonly seconds: number }
/**
 * The whole list at once. What is gone is made good in money either way. Whoever has too little pays what they have and sits for the rest,
 * so nobody is ever in debt, and nobody sits longer than the longest time.
 */
export function settlement(law: Pick<TownLawDefinition, 'crimes' | 'settle'>, deeds: readonly KnownDeed[], way: SettleWay, purse: number): Settlement {
  const sum = (of: (deed: KnownDeed) => number): number => deeds.reduce((all, deed) => all + of(deed), 0);
  const due = sum(({ owedBronze }) => owedBronze) + (way === 'pay' ? sum(({ kind }) => law.crimes[kind]?.bronze ?? 0) : 0), bronze = Math.min(due, Math.max(0, Math.floor(purse)));
  const seconds = (way === 'sit' ? sum(({ kind }) => law.crimes[kind]?.seconds ?? 0) : 0) + Math.ceil((due - bronze) * 60 / law.settle.bronzeAMinute);
  return { bronze, seconds: Math.min(seconds, law.settle.mostSeconds) };
}
