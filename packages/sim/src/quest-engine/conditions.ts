import type { StateValue } from '../behaviour/effects.js';
import type { QuestProgressSource } from '../quests.js';
import type { QuestCondition, QuestGuildMembership } from './model.js';

/** What the authority can tell about one player. Every part beyond the counters is optional: an answer that is missing is unknown, not "no". */
export interface QuestFacts extends QuestProgressSource {
  readonly memory?: (key: string) => StateValue | undefined;
  readonly questState?: (questId: string) => 'available' | 'active' | 'complete' | 'turned_in';
  readonly questEnding?: (questId: string) => string | undefined;
  readonly guildMembership?: (guildId: string) => QuestGuildMembership;
  /** Whether the player is currently an active member of any guild. */
  readonly inAnyGuild?: boolean;
  /** Whether the player's rank is `rank` or above it. */
  readonly guildRankAtLeast?: (guildId: string, rank: string) => boolean;
  readonly guildRankWhenLeft?: (guildId: string) => string | undefined;
  readonly guildTimesLeft?: (guildId: string) => number;
  readonly standing?: (holder: string) => number;
  readonly knowsSpell?: (spellId: string) => boolean;
  readonly knowsRecipe?: (recipeId: string) => boolean;
  readonly wears?: (itemKind: string) => boolean;
  readonly bronze?: bigint;
  readonly skillRank?: (skillId: string) => number;
  readonly minuteOfDay?: number;
  /** The real day, counted by the authority. */
  readonly day?: number;
  readonly season?: string;
  readonly weather?: string;
  readonly moon?: string;
  readonly partySize?: number;
  readonly inPlace?: (placeId: string) => boolean;
  readonly storeHolds?: (store: string, itemKind: string) => number;
}

/** Undefined means the authority cannot tell. */
function truth(condition: QuestCondition, facts: QuestFacts): boolean | undefined {
  if ('allOf' in condition) {
    const parts = condition.allOf.map((part) => truth(part, facts));
    return parts.includes(false) ? false : parts.includes(undefined) ? undefined : true;
  }
  if ('anyOf' in condition) {
    const parts = condition.anyOf.map((part) => truth(part, facts));
    return parts.includes(true) ? true : parts.includes(undefined) ? undefined : false;
  }
  if ('not' in condition) {
    const inner = truth(condition.not, facts);
    return inner === undefined ? undefined : !inner;
  }
  if ('memory' in condition) {
    if (facts.memory === undefined) return undefined;
    const value = facts.memory(condition.memory.key);
    return condition.memory.equals === undefined ? value !== undefined : value === condition.memory.equals;
  }
  if ('questState' in condition) return facts.questState && facts.questState(condition.questState.questId) === condition.questState.state;
  if ('questEnding' in condition) return facts.questEnding && facts.questEnding(condition.questEnding.questId) === condition.questEnding.endingId;
  if ('guild' in condition) {
    const { id, membership, rankAtLeast, rankWhenLeft, timesLeftAtLeast, timesLeftAtMost } = condition.guild, asksTimes = timesLeftAtLeast !== undefined || timesLeftAtMost !== undefined;
    const parts: (boolean | undefined)[] = [], current = facts.guildMembership?.(id), left = facts.guildTimesLeft?.(id);
    // Asking only how often someone left does not also ask for a member.
    if (membership !== undefined) parts.push(current === undefined ? undefined : current === membership);
    else if ((!asksTimes && rankWhenLeft === undefined) || rankAtLeast !== undefined) parts.push(current === undefined ? undefined : current === 'member' || current === 'finished');
    if (rankAtLeast !== undefined) parts.push(facts.guildRankAtLeast?.(id, rankAtLeast));
    if (rankWhenLeft !== undefined) parts.push(facts.guildRankWhenLeft && facts.guildRankWhenLeft(id) === rankWhenLeft);
    if (asksTimes) parts.push(left === undefined ? undefined : left >= (timesLeftAtLeast ?? 0) && left <= (timesLeftAtMost ?? Infinity));
    return parts.includes(false) ? false : parts.includes(undefined) ? undefined : true;
  }
  if ('noGuild' in condition) return facts.inAnyGuild === undefined ? undefined : !facts.inAnyGuild;
  if ('standing' in condition) {
    if (facts.standing === undefined) return undefined;
    const value = facts.standing(condition.standing.with);
    return value >= (condition.standing.atLeast ?? -Infinity) && value <= (condition.standing.atMost ?? Infinity);
  }
  if ('knowsSpell' in condition) return facts.knowsSpell?.(condition.knowsSpell);
  if ('knowsRecipe' in condition) return facts.knowsRecipe?.(condition.knowsRecipe);
  if ('wears' in condition) return facts.wears?.(condition.wears);
  if ('hasItem' in condition) return facts.itemCount(condition.hasItem.itemKind) >= condition.hasItem.count;
  if ('bronzeAtLeast' in condition) return facts.bronze === undefined ? undefined : facts.bronze >= BigInt(condition.bronzeAtLeast);
  if ('skillRank' in condition) return facts.skillRank && facts.skillRank(condition.skillRank.skillId) >= condition.skillRank.atLeast;
  if ('statisticAtLeast' in condition) {
    const { kind, subject, value } = condition.statisticAtLeast;
    return facts.statistic(kind, subject ?? '') >= BigInt(value);
  }
  if ('timeOfDay' in condition) {
    if (facts.minuteOfDay === undefined) return undefined;
    const { fromMinute, toMinute } = condition.timeOfDay, now = facts.minuteOfDay;
    return fromMinute <= toMinute ? now >= fromMinute && now <= toMinute : now >= fromMinute || now <= toMinute;
  }
  if ('season' in condition) return facts.season === undefined ? undefined : facts.season === condition.season;
  if ('weather' in condition) return facts.weather === undefined ? undefined : facts.weather === condition.weather;
  if ('moon' in condition) return facts.moon === undefined ? undefined : facts.moon === condition.moon;
  if ('partySizeAtLeast' in condition) return facts.partySize === undefined ? undefined : facts.partySize >= condition.partySizeAtLeast;
  if ('storeHolds' in condition) { const { store, itemKind, atLeast } = condition.storeHolds, holds = facts.storeHolds?.(store, itemKind); return holds === undefined ? undefined : holds >= atLeast; }
  return facts.inPlace?.(condition.inPlace);
}

export const questConditionMet = (condition: QuestCondition, facts: QuestFacts): boolean => truth(condition, facts) === true;
export const questConditionsMet = (conditions: readonly QuestCondition[] | undefined, facts: QuestFacts): boolean =>
  conditions === undefined || conditions.every((condition) => questConditionMet(condition, facts));
