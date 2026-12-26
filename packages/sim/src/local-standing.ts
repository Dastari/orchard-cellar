import type { ContentRegistry } from './content/registry.js';
import type { CrimeKind, StandingRule } from './content/town-law-definition.js';
import { townLawOf } from './town-law.js';

export const STANDING_WORDS = ['Unwelcome', 'Stranger', 'Known', 'Friend', 'One of ours'] as const;
export type StandingWord = typeof STANDING_WORDS[number];
export interface LocalStanding { readonly holder: string; readonly score: number; readonly day: number; readonly earned: number; readonly last?: string | undefined }

export function standingRules(registry: ContentRegistry): readonly StandingRule[] {
  return (townLawOf(registry)?.standing ?? []).filter(rule =>
    !rule.holder.startsWith('guild:') || registry.guilds.get(rule.holder)?.listedToNonMembers === true);
}

export function standingWord(rule: StandingRule, score: number): StandingWord {
  if (score < 0) return 'Unwelcome';
  if (score < rule.known) return 'Stranger';
  if (score < rule.friend) return 'Known';
  return score < rule.ours ? 'Friend' : 'One of ours';
}

export type LocalDeed =
  | { kind: 'quest'; id: string }
  | { kind: 'order'; npc: string }
  | { kind: 'work'; town: string }
  | { kind: 'help'; board: string; bronze: bigint }
  | { kind: 'crime'; crime: CrimeKind; what: string };

function points(rule: StandingRule, deed: LocalDeed): number {
  switch (deed.kind) {
    case 'quest': return rule.quests.includes(deed.id) ? rule.quest : 0;
    case 'order': return rule.orders.includes(deed.npc) ? rule.order : 0;
    case 'work': return rule.workTown === deed.town ? rule.work : 0;
    case 'help': return rule.board === deed.board && deed.bronze >= BigInt(rule.giftBronze) ? rule.help : 0;
    case 'crime': {
      const loss = rule.losses[deed.crime] ?? 0;
      return deed.crime !== 'would_not_leave' || rule.concerns.length === 0 || rule.concerns.includes(deed.what) ? -loss : 0;
    }
  }
}

/** The allowance is for gross gains. Neither a loss nor a night's forgiveness buys another day's work. */
export function localStanding(rule: StandingRule, day: number, previous?: LocalStanding, deed?: LocalDeed): LocalStanding {
  const elapsed = Math.max(0, day - (previous?.day ?? day));
  let score = previous?.score ?? 0;
  if (score < 0) score = Math.min(0, score + elapsed * rule.recovery);
  const earned = elapsed ? 0 : previous?.earned ?? 0;
  const delta = deed ? points(rule, deed) : 0;
  const gain = Math.min(Math.max(0, rule.daily - earned), Math.max(0, delta));
  return { holder: rule.holder, day: Math.max(day, previous?.day ?? day), earned: earned + gain,
    score: Math.max(-rule.floorDepth, score + gain + Math.min(0, delta)),
    last: deed && (gain > 0 || (delta < 0 && score > -rule.floorDepth)) ? (deed.kind === 'crime' ? deed.crime : deed.kind) : previous?.last };
}

export function standingDiscount(rule: StandingRule, word: string): number {
  return word === 'One of ours' ? rule.oursDiscount : word === 'Friend' ? rule.friendDiscount : 0;
}

/** A shop honours the best single offer even if two groups trade there. */
export function localDiscount(registry: ContentRegistry, npc: string, rows: readonly { holder: string; word: string }[]): number {
  let discount = 0;
  for (const rule of standingRules(registry)) if (rule.shops.includes(npc)) {
    const word = rows.find(entry => entry.holder === rule.holder)?.word;
    if (word) discount = Math.max(discount, standingDiscount(rule, word));
  }
  return discount;
}
