import { ATTRIBUTE_IDS, type AttributeId } from '../stats.js';
import { writtenLength } from './name-references.js';
import { ContentParseError } from './parse-contract.js';
import type { QuestDefinitionId } from './quest-definition.js';

/**
 * Authored guild definitions. All guild mechanics are driven by data fields here so rules that vary
 * between guilds are expressed cleanly without guild-specific code branches.
 */
export type GuildDefinitionId = `guild:${string}`;

export const GUILD_SKILL_TRACKS = ['combat', 'explorer', 'farming', 'magic', 'industry'] as const;
export type GuildSkillTrack = typeof GUILD_SKILL_TRACKS[number];

export const GUILD_RANK_COUNT = 5;
export const GUILD_MAX_LEVEL = 50;
export const GUILD_MAX_STANDING = 100_000;
export const GUILD_MAX_REENTRY_AMOUNT = 1_000_000;
export const GUILD_MAX_ESCALATION_MULTIPLIER = 16;
export const GUILD_MAX_RECOVERY_STANDING_MULTIPLIER = 10;

export const GUILD_REENTRY_PRICE_KINDS = [
  'none', 'bronze', 'items', 'crops', 'service_days', 'bouts', 'tasks',
] as const;
export type GuildReentryPriceKind = typeof GUILD_REENTRY_PRICE_KINDS[number];

/** One rank in a guild's five-rank progression ladder. */
export interface GuildRankDefinition {
  /** Stable slug unique within this guild. */
  readonly id: string;
  /** Display name shown for this rank. */
  readonly name: string;
  /** Minimum level in the guild's skill track needed for this rank. */
  readonly requiredLevel: number;
  /** Minimum standing with this guild needed for this rank. */
  readonly requiredStanding: number;
  /** Trial quest that must be completed before this rank can be granted. Required for open ranks 2 to 5. */
  readonly trialQuest?: QuestDefinitionId;
  /** The rank is on the ladder but its trial is not open yet. */
  readonly closed?: boolean;
}

/** Rule describing what returning to a guild after leaving early requires, per rank left at. */
export interface GuildReentryRule {
  /** Whether a character who left at rank 1 may return freely without paying a reentry price. Defaults to true. */
  readonly rankOneFree?: boolean;
  /** Kind of cost or service required to return after leaving early. */
  readonly priceKind: GuildReentryPriceKind;
  /** Reentry amount for each rank (five entries for ranks 1 to 5; rank 5 is 0). */
  readonly amountsByRank: readonly number[];
  /** Optional secondary count per rank (five entries for ranks 1 to 5; rank 5 is 0). */
  readonly secondaryAmountsByRank?: readonly number[];
  /** Whether the reentry price doubles on repeated departures up to `maxEscalationMultiplier`. */
  readonly escalatesOnRepeat?: boolean;
  /** Upper multiplier cap when `escalatesOnRepeat` is true. */
  readonly maxEscalationMultiplier?: number;
  /** Whether returning resets rank to 1 instead of restoring the previous rank. */
  readonly resetsRankOnReentry?: boolean;
  /** Standing gain multiplier while climbing back to a prior rank when `resetsRankOnReentry` is true. */
  readonly recoveryStandingMultiplier?: number;
}

export interface ContractBoard {
  readonly npc: `npc:${string}`;
  readonly standing: number;
  readonly grades: readonly { readonly id: string; readonly level: number }[];
  readonly bands: readonly { readonly after: number; readonly divisor: number; readonly label: string }[];
}

export interface GuildContentDefinition {
  readonly desk?: `npc:${string}`;
  readonly board?: ContractBoard;
  readonly id: GuildDefinitionId;
  readonly kind: 'guild';
  readonly schemaVersion: 1;
  readonly retired?: boolean;
  readonly replacement?: GuildDefinitionId;
  /** Display name read by players. */
  readonly displayName: string;
  /** One or two character attributes that receive +1 in turn for each rank while a member. */
  readonly attributes: readonly AttributeId[];
  /** Skill track whose level gates rank advancement in this guild. */
  readonly skillTrack: GuildSkillTrack;
  /** Ordered list of exactly five ranks from entry rank (1) to final rank (5). */
  readonly ranks: readonly GuildRankDefinition[];
  /** Data-driven rule for returning to this guild after leaving early. */
  readonly reentry: GuildReentryRule;
  /** Whether this guild is listed to characters who are not members. Defaults to false. */
  readonly listedToNonMembers?: boolean;
}

const SLUG = /^[a-z0-9]+(?:_[a-z0-9]+)*$/u;
const QUEST_ID = /^quest:[a-z0-9]+(?:_[a-z0-9]+)*$/u;

const fail = (path: string, message: string): never => {
  throw new ContentParseError('invalid_type', path, message);
};

function record(value: unknown, path: string, keys: readonly string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return fail(path, 'expected object');
  const extra = Object.keys(value).find((key) => !keys.includes(key));
  return extra === undefined ? value as Record<string, unknown> : fail(`${path}.${extra}`, 'unknown field');
}

const text = (value: unknown, path: string, most: number): string => (
  typeof value === 'string' && value.trim() !== '' && writtenLength(value) <= most
    ? value
    : fail(path, `expected 1 to ${most} characters`)
);

const slug = (value: unknown, path: string): string => (
  typeof value === 'string' && value.length >= 1 && value.length <= 32 && SLUG.test(value)
    ? value
    : fail(path, 'expected lowercase snake_case slug (1 to 32 characters)')
);

const whole = (value: unknown, path: string, least: number, most: number): number => (
  typeof value === 'number' && Number.isInteger(value) && value >= least && value <= most
    ? value
    : fail(path, `expected a whole number from ${least} to ${most}`)
);

const bool = (value: unknown, path: string): boolean => (
  typeof value === 'boolean' ? value : fail(path, 'expected boolean')
);

function parseAttributes(value: unknown, path: string): readonly AttributeId[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2) {
    return fail(path, 'expected 1 or 2 attributes');
  }
  const parsed = value.map((entry, index) => (
    ATTRIBUTE_IDS.find((candidate) => candidate === entry)
      ?? fail(`${path}[${index}]`, `expected one of ${ATTRIBUTE_IDS.join(', ')}`)
  ));
  if (new Set(parsed).size !== parsed.length) return fail(path, 'attributes must be distinct');
  return Object.freeze(parsed);
}

function parseRank(value: unknown, path: string, index: number): GuildRankDefinition {
  const source = record(value, path, ['id', 'name', 'requiredLevel', 'requiredStanding', 'trialQuest', 'closed']);
  const trial = source['trialQuest'];
  const closed = source['closed'] === undefined ? undefined : bool(source['closed'], `${path}.closed`);
  if (closed && (index === 0 || trial !== undefined)) return fail(`${path}.closed`, 'only later ranks without trials may be closed');
  if (index > 0 && trial === undefined && !closed) {
    return fail(`${path}.trialQuest`, 'ranks 2 to 5 require a trialQuest');
  }
  const trialQuest = trial === undefined
    ? undefined
    : typeof trial === 'string' && QUEST_ID.test(trial)
      ? trial as QuestDefinitionId
      : fail(`${path}.trialQuest`, 'expected quest: slug');
  return Object.freeze({
    id: slug(source['id'], `${path}.id`),
    name: text(source['name'], `${path}.name`, 48),
    requiredLevel: whole(source['requiredLevel'], `${path}.requiredLevel`, 0, GUILD_MAX_LEVEL),
    requiredStanding: whole(source['requiredStanding'], `${path}.requiredStanding`, 0, GUILD_MAX_STANDING),
    ...(closed === undefined ? {} : { closed }),
    ...(trialQuest === undefined ? {} : { trialQuest }),
  });
}

function parseAmountTuple(value: unknown, path: string): readonly number[] {
  if (!Array.isArray(value) || value.length !== GUILD_RANK_COUNT) {
    return fail(path, `expected ${GUILD_RANK_COUNT} amounts (one per rank)`);
  }
  return Object.freeze(value.map((entry, index) => whole(entry, `${path}[${index}]`, 0, GUILD_MAX_REENTRY_AMOUNT)));
}

function parseReentry(value: unknown, path: string): GuildReentryRule {
  const source = record(value, path, [
    'rankOneFree', 'priceKind', 'amountsByRank', 'secondaryAmountsByRank',
    'escalatesOnRepeat', 'maxEscalationMultiplier', 'resetsRankOnReentry', 'recoveryStandingMultiplier',
  ]);
  const priceKind = GUILD_REENTRY_PRICE_KINDS.find((candidate) => candidate === source['priceKind'])
    ?? fail(`${path}.priceKind`, `expected one of ${GUILD_REENTRY_PRICE_KINDS.join(', ')}`);
  const amountsByRank = parseAmountTuple(source['amountsByRank'], `${path}.amountsByRank`);
  const secondaryAmountsByRank = source['secondaryAmountsByRank'] === undefined
    ? undefined
    : parseAmountTuple(source['secondaryAmountsByRank'], `${path}.secondaryAmountsByRank`);
  const rankOneFree = source['rankOneFree'] === undefined ? undefined : bool(source['rankOneFree'], `${path}.rankOneFree`);
  const escalatesOnRepeat = source['escalatesOnRepeat'] === undefined
    ? undefined
    : bool(source['escalatesOnRepeat'], `${path}.escalatesOnRepeat`);
  const maxEscalationMultiplier = source['maxEscalationMultiplier'] === undefined
    ? undefined
    : whole(source['maxEscalationMultiplier'], `${path}.maxEscalationMultiplier`, 1, GUILD_MAX_ESCALATION_MULTIPLIER);
  const resetsRankOnReentry = source['resetsRankOnReentry'] === undefined
    ? undefined
    : bool(source['resetsRankOnReentry'], `${path}.resetsRankOnReentry`);
  const recoveryStandingMultiplier = source['recoveryStandingMultiplier'] === undefined
    ? undefined
    : whole(source['recoveryStandingMultiplier'], `${path}.recoveryStandingMultiplier`, 1, GUILD_MAX_RECOVERY_STANDING_MULTIPLIER);
  return Object.freeze({
    ...(rankOneFree === undefined ? {} : { rankOneFree }),
    priceKind,
    amountsByRank,
    ...(secondaryAmountsByRank === undefined ? {} : { secondaryAmountsByRank }),
    ...(escalatesOnRepeat === undefined ? {} : { escalatesOnRepeat }),
    ...(maxEscalationMultiplier === undefined ? {} : { maxEscalationMultiplier }),
    ...(resetsRankOnReentry === undefined ? {} : { resetsRankOnReentry }),
    ...(recoveryStandingMultiplier === undefined ? {} : { recoveryStandingMultiplier }),
  });
}

function person(value: unknown, path: string): `npc:${string}` {
  return typeof value === 'string' && value.startsWith('npc:') ? `npc:${slug(value.slice(4), path)}` : fail(path, 'expected npc: slug');
}

function parseBoard(value: unknown): ContractBoard {
  const source = record(value, '$.board', ['npc', 'standing', 'grades', 'bands']);
  if (!Array.isArray(source.grades) || !source.grades.length || !Array.isArray(source.bands) || !source.bands.length) {
    return fail('$.board', 'expected grades and pay bands');
  }
  const grades = source.grades.map((raw, i) => {
    const path = `$.board.grades[${i}]`, row = record(raw, path, ['id', 'level']);
    return { id: slug(row.id, path + '.id'), level: whole(row.level, path + '.level', 0, GUILD_MAX_LEVEL) };
  });
  if (new Set(grades.map(g => g.id)).size !== grades.length) fail('$.board.grades', 'duplicate grade');
  const bands = source.bands.map((raw, i) => {
    const path = `$.board.bands[${i}]`, row = record(raw, path, ['after', 'divisor', 'label']);
    return { after: whole(row.after, path + '.after', 0, 10000), divisor: whole(row.divisor, path + '.divisor', 1, 10000), label: text(row.label, path + '.label', 24) };
  });
  if (bands.some((b, i) => i === 0 ? b.after !== 0 || b.divisor !== 1 : b.after <= bands[i - 1]!.after || b.divisor < bands[i - 1]!.divisor)) {
    fail('$.board.bands', 'begin at full pay and reduce it after increasing numbers of jobs');
  }
  return { npc: person(source.npc, '$.board.npc'), standing: whole(source.standing, '$.board.standing', 0, GUILD_MAX_STANDING), grades, bands };
}

export function parseGuildFields(
  source: Record<string, unknown>,
): Omit<GuildContentDefinition, 'id' | 'kind' | 'schemaVersion' | 'retired' | 'replacement'> {
  record(source, '$', [
    'id', 'kind', 'schemaVersion', 'retired', 'replacement',
    'displayName', 'attributes', 'skillTrack', 'ranks', 'reentry', 'listedToNonMembers', 'desk', 'board',
  ]);
  const skillTrack = GUILD_SKILL_TRACKS.find((candidate) => candidate === source['skillTrack'])
    ?? fail('$.skillTrack', `expected one of ${GUILD_SKILL_TRACKS.join(', ')}`);
  const rawRanks = source['ranks'];
  if (!Array.isArray(rawRanks) || rawRanks.length !== GUILD_RANK_COUNT) {
    return fail('$.ranks', `expected exactly ${GUILD_RANK_COUNT} ranks`);
  }
  const ranks = Object.freeze(rawRanks.map((entry, index) => parseRank(entry, `$.ranks[${index}]`, index)));
  const listedToNonMembers = source['listedToNonMembers'] === undefined
    ? undefined
    : bool(source['listedToNonMembers'], '$.listedToNonMembers');
  return {
    displayName: text(source['displayName'], '$.displayName', 48),
    attributes: parseAttributes(source['attributes'], '$.attributes'),
    skillTrack,
    ranks,
    reentry: parseReentry(source['reentry'], '$.reentry'),
    ...(source.desk === undefined ? {} : { desk: person(source.desk, '$.desk') }),
    ...(source.board === undefined ? {} : { board: parseBoard(source.board) }),
    ...(listedToNonMembers === undefined ? {} : { listedToNonMembers }),
  };
}

export interface GuildIssue {
  readonly path: string;
  readonly message: string;
}

/** Semantic checks for a guild definition beyond single-field parsing. */
export function guildDefinitionIssues(guild: GuildContentDefinition): readonly GuildIssue[] {
  const issues: GuildIssue[] = [];
  const seenIds = new Set<string>();
  const seenTrials = new Set<string>();

  for (let index = 0; index < guild.ranks.length; index += 1) {
    const rank = guild.ranks[index]!;
    const path = `ranks[${index}]`;
    if (seenIds.has(rank.id)) issues.push({ path: `${path}.id`, message: `duplicate rank id ${rank.id}` });
    seenIds.add(rank.id);
    if (index > 0) {
      const previous = guild.ranks[index - 1]!;
      if (rank.requiredLevel < previous.requiredLevel) {
        issues.push({ path: `${path}.requiredLevel`, message: 'required level must not decrease across ranks' });
      }
      if (rank.requiredStanding < previous.requiredStanding) {
        issues.push({ path: `${path}.requiredStanding`, message: 'required standing must not decrease across ranks' });
      }
      if (previous.closed && !rank.closed) issues.push({ path, message: 'a rank after a closed rank must be closed' });
      if (!rank.closed && rank.trialQuest === undefined) {
        issues.push({ path: `${path}.trialQuest`, message: 'ranks 2 to 5 require a trial quest' });
      }
    }
    if (rank.trialQuest !== undefined) {
      if (seenTrials.has(rank.trialQuest)) {
        issues.push({ path: `${path}.trialQuest`, message: `duplicate trial quest ${rank.trialQuest}` });
      }
      seenTrials.add(rank.trialQuest);
    }
  }

  const { reentry } = guild;
  if (reentry.amountsByRank[GUILD_RANK_COUNT - 1] !== 0) {
    issues.push({ path: 'reentry.amountsByRank[4]', message: 'rank 5 reentry amount must be 0' });
  }
  if (reentry.secondaryAmountsByRank !== undefined && reentry.secondaryAmountsByRank[GUILD_RANK_COUNT - 1] !== 0) {
    issues.push({ path: 'reentry.secondaryAmountsByRank[4]', message: 'rank 5 secondary reentry amount must be 0' });
  }
  if (reentry.rankOneFree !== false && reentry.amountsByRank[0] !== 0) {
    issues.push({ path: 'reentry.amountsByRank[0]', message: 'rank 1 reentry amount must be 0 when rankOneFree is enabled' });
  }
  if (reentry.priceKind === 'none') {
    if (reentry.amountsByRank.some((amount) => amount !== 0)) {
      issues.push({ path: 'reentry.amountsByRank', message: 'amounts must all be 0 when priceKind is none' });
    }
  } else {
    const r2 = reentry.amountsByRank[1]!;
    const r3 = reentry.amountsByRank[2]!;
    const r4 = reentry.amountsByRank[3]!;
    if (r2 <= 0 || r3 <= r2 || r4 <= r3) {
      issues.push({
        path: 'reentry.amountsByRank',
        message: 'reentry amounts for ranks 2 to 4 must be positive and strictly increasing',
      });
    }
  }
  if (reentry.escalatesOnRepeat === true && reentry.maxEscalationMultiplier !== undefined && reentry.maxEscalationMultiplier < 2) {
    issues.push({ path: 'reentry.maxEscalationMultiplier', message: 'escalation multiplier must be at least 2' });
  }
  if (reentry.resetsRankOnReentry !== true && reentry.recoveryStandingMultiplier !== undefined && reentry.recoveryStandingMultiplier > 1) {
    issues.push({ path: 'reentry.recoveryStandingMultiplier', message: 'recovery standing multiplier requires resetsRankOnReentry' });
  }
  return issues;
}
