import type { GuildContentDefinition } from './content/guild-definition.js';
import { placeAreas, placeContains } from './content/place-definition.js';
import type { Modifier } from './modifiers.js';
import type { AttributeId } from './stats.js';

/** Real-time day in microseconds (24 hours). Used for guild cooldowns and daily duty limits. */
export const GUILD_REAL_DAY_MICROS = 86_400_000_000n;

/** Maximum number of guild duties in one UTC real day that award standing. */
export const GUILD_DAILY_DUTY_STANDING_LIMIT = 10;

export type ContractGrade = 'white' | 'yellow';
export const ashguardContracts: ReadonlyMap<string, ContractGrade> = new Map<string, ContractGrade>([
  ['ashguard_shore', 'white'], ['ashguard_roost', 'white'],
  ['ashguard_road', 'yellow'], ['ashguard_twice', 'yellow'], ['ashguard_caldera', 'yellow'],
]);

// The two built-in beds have no placed object id. The two seats of object zero belong to these rooms.
export function ashguardBedAt(registry: Parameters<typeof placeAreas>[0], position: { spaceId: number; x: number; y: number }) {
  if (position.spaceId === 0) return;
  const area = placeAreas(registry);
  const beds = ['place:ashguard_bed', 'place:ashguard_bunk'];
  for (const [place, id] of beds.entries()) {
    const foot = area(id);
    if (foot && placeContains(foot, position)) return { place, x: foot.x, y: foot.y };
  }
}

export const GUILD_MEMBERSHIP_STATES = ['none', 'member', 'finished', 'left', 'expelled'] as const;
export type GuildMembershipState = typeof GUILD_MEMBERSHIP_STATES[number];

export interface GuildMembershipRecord {
  readonly guildId: string;
  readonly state: GuildMembershipState;
  readonly rank: number;
  readonly standing: number;
  readonly timesJoined: number;
  readonly timesLeft: number;
  readonly joinedAtMicros?: bigint | undefined;
  readonly leftAtMicros?: bigint | undefined;
  readonly finishedAtMicros?: bigint | undefined;
  readonly dutyDay: number;
  readonly dutyStandingCount: number;
  /** Until when its dues are paid, for a guild that has dues. */
  readonly paidUntilMicros?: bigint | undefined;
}

export type GuildRefusalCode =
  | 'guild_not_found'
  | 'guild_already_member'
  | 'guild_not_member'
  | 'guild_expelled'
  | 'guild_join_cooldown'
  | 'guild_rank_not_found'
  | 'guild_rank_order_required'
  | 'guild_rank_required'
  | 'guild_level_required'
  | 'guild_standing_required'
  | 'guild_trial_required'
  | 'guild_invalid_standing';

export type GuildDecision<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: GuildRefusalCode };

export type GuildStandingDecision =
  | {
    readonly ok: true;
    readonly value: GuildMembershipRecord;
    readonly deltaApplied: number;
    readonly capped: boolean;
  }
  | { readonly ok: false; readonly code: GuildRefusalCode };

const accept = <T>(value: T): GuildDecision<T> => ({ ok: true, value });
const refuse = (code: GuildRefusalCode): { readonly ok: false; readonly code: GuildRefusalCode } => ({ ok: false, code });

/** Effective real-time timestamp in microseconds, clamping below zero to zero. */
export function guildNowMicros(wallMicros: bigint, offsetMicros = 0n): bigint {
  const sum = wallMicros + offsetMicros;
  return sum > 0n ? sum : 0n;
}

/** UTC real-day number from microseconds since epoch. */
export function guildRealDayFromMicros(nowMicros: bigint): number {
  return nowMicros <= 0n ? 0 : Number(nowMicros / GUILD_REAL_DAY_MICROS);
}

/** 1-based index of a rank id inside a guild, or 0 if not present. */
export function guildRankNumber(guild: GuildContentDefinition, rankId: string): number {
  const index = guild.ranks.findIndex((rank) => rank.id === rankId);
  return index < 0 ? 0 : index + 1;
}

/** Whether a membership record counts as currently holding a guild rank at or above `rankId`. */
export function guildRecordHasRankAtLeast(
  guild: GuildContentDefinition,
  record: GuildMembershipRecord | undefined,
  rankId: string,
): boolean {
  if (record === undefined || (record.state !== 'member' && record.state !== 'finished')) return false;
  const needed = guildRankNumber(guild, rankId);
  return needed > 0 && record.rank >= needed;
}

/** Whether a character is currently an active member of any guild. */
export function activeGuildRecord(records: readonly GuildMembershipRecord[]): GuildMembershipRecord | undefined {
  return records.find((record) => record.state === 'member');
}

/** Whether a guild is listed to characters who are not members (defaults to false). */
export function guildIsListedToNonMembers(guild: GuildContentDefinition): boolean {
  return guild.listedToNonMembers === true;
}

/**
 * Attribute bonuses granted by one guild membership record:
 * - While `member`: +1 per rank, alternating between the guild's 1 or 2 attributes.
 * - Once `finished`: +2 permanently (+2 to single attribute, or +1 to each of two attributes).
 * - Otherwise (`none`, `left`, `expelled`): none.
 */
export function guildAttributeBonuses(
  guild: GuildContentDefinition,
  record: Pick<GuildMembershipRecord, 'state' | 'rank'>,
): Readonly<Partial<Record<AttributeId, number>>> {
  if (guild.retired === true) return {};
  const counts: Partial<Record<AttributeId, number>> = {};
  const attrs = guild.attributes;
  if (attrs.length === 0) return counts;

  if (record.state === 'member') {
    const rank = Math.max(0, Math.min(Math.floor(record.rank), guild.ranks.length));
    for (let step = 0; step < rank; step += 1) {
      const attr = attrs[step % attrs.length]!;
      counts[attr] = (counts[attr] ?? 0) + 1;
    }
    return counts;
  }

  if (record.state === 'finished') {
    if (attrs.length === 1) {
      counts[attrs[0]!] = 2;
    } else {
      counts[attrs[0]!] = 1;
      counts[attrs[1]!] = 1;
    }
  }
  return counts;
}

/**
 * Converts a character's guild memberships into flat stat modifiers routed through the shared
 * attribute resolution pipeline. Modifiers targeting the same attribute share one exclusive family
 * so multiple guilds sharing an attribute count only the strongest bonus.
 */
export function guildAttributeModifiers(
  guilds: ReadonlyMap<string, GuildContentDefinition>,
  records: readonly Pick<GuildMembershipRecord, 'guildId' | 'state' | 'rank'>[],
): readonly Modifier[] {
  const modifiers: Modifier[] = [];
  for (const record of records) {
    const guild = guilds.get(record.guildId);
    if (guild === undefined || guild.retired === true) continue;
    const bonuses = guildAttributeBonuses(guild, record);
    for (const [attr, value] of Object.entries(bonuses) as [AttributeId, number | undefined][]) {
      if (value === undefined || value <= 0) continue;
      modifiers.push({
        id: `guild:${record.guildId}:${attr}`,
        target: attr,
        layer: 'flat',
        value,
        family: `guild_attribute:${attr}`,
        source: 'guild',
      });
    }
  }
  return modifiers;
}

function hasActiveLeaveCooldown(
  records: readonly GuildMembershipRecord[],
  nowMicros: bigint,
  ignoreGuildId?: string,
): boolean {
  return records.some((record) => (
    record.state === 'left'
    && record.guildId !== ignoreGuildId
    && record.leftAtMicros !== undefined
    && nowMicros < record.leftAtMicros + GUILD_REAL_DAY_MICROS
  ));
}

/**
 * Plans joining (or rejoining) `guild`.
 * - At most one active (`member`) guild at a time.
 * - Cannot join a guild from which the character is `expelled`.
 * - After leaving a guild early, joining another guild requires waiting one real day.
 * - Leaving at rank 1 allows returning freely to the same guild when `reentry.rankOneFree !== false`.
 * - Returning to a previously `finished` guild restores full rank immediately.
 * - Returning to a `left` guild keeps rank and standing on the books (unless `resetsRankOnReentry` is true).
 */
export function planGuildJoin(
  guild: GuildContentDefinition,
  allRecords: readonly GuildMembershipRecord[],
  nowMicros: bigint,
): GuildDecision<GuildMembershipRecord> {
  if (guild.retired === true) return refuse('guild_not_found');
  if (activeGuildRecord(allRecords) !== undefined) return refuse('guild_already_member');

  const existing = allRecords.find((record) => record.guildId === guild.id);
  if (existing?.state === 'expelled') return refuse('guild_expelled');

  const freeSameGuildReturn = existing?.state === 'left'
    && existing.rank <= 1
    && guild.reentry.rankOneFree !== false;
  const ignoreOwnCooldown = freeSameGuildReturn || existing?.state === 'finished';

  if (hasActiveLeaveCooldown(allRecords, nowMicros, ignoreOwnCooldown ? guild.id : undefined)) {
    return refuse('guild_join_cooldown');
  }

  if (existing === undefined || existing.state === 'none') {
    return accept({
      guildId: guild.id,
      state: 'member',
      rank: 1,
      standing: 0,
      timesJoined: (existing?.timesJoined ?? 0) + 1,
      timesLeft: existing?.timesLeft ?? 0,
      joinedAtMicros: nowMicros,
      leftAtMicros: existing?.leftAtMicros,
      finishedAtMicros: existing?.finishedAtMicros,
      dutyDay: existing?.dutyDay ?? 0,
      dutyStandingCount: existing?.dutyStandingCount ?? 0,
    });
  }

  if (existing.state === 'finished') {
    return accept({
      ...existing,
      state: 'member',
      rank: Math.max(existing.rank, guild.ranks.length),
      timesJoined: existing.timesJoined + 1,
      joinedAtMicros: nowMicros,
    });
  }

  const restoredRank = guild.reentry.resetsRankOnReentry === true ? 1 : Math.max(1, existing.rank);
  return accept({
    ...existing,
    state: 'member',
    rank: restoredRank,
    standing: restoredRank < existing.rank ? 0 : existing.standing,
    timesJoined: existing.timesJoined + 1,
    joinedAtMicros: nowMicros,
  });
}

/**
 * Plans leaving `guild`. Anyone who is currently a member may leave at any moment.
 * - Rank and standing stay on the books.
 * - Leaving a guild that was already finished leaves in peace (returns to `finished` with no cooldown or departure count).
 */
export function planGuildLeave(
  existing: GuildMembershipRecord | undefined,
  nowMicros: bigint,
): GuildDecision<GuildMembershipRecord> {
  if (existing === undefined || existing.state !== 'member') return refuse('guild_not_member');
  if (existing.finishedAtMicros !== undefined) {
    return accept({ ...existing, state: 'finished' });
  }
  return accept({
    ...existing,
    state: 'left',
    timesLeft: existing.timesLeft + 1,
    leftAtMicros: nowMicros,
  });
}

/** The rank that a quest is the trial for. */
export function rankOfTrial(guilds: Iterable<GuildContentDefinition>, questId: string): { readonly guild: GuildContentDefinition; readonly rank: GuildContentDefinition['ranks'][number] } | null {
  for (const guild of guilds) {
    const rank = guild.retired === true ? undefined : guild.ranks.find(({ trialQuest }) => trialQuest === questId);
    if (rank !== undefined) return { guild, rank };
  }
  return null;
}

export interface GuildRankCheckInput {
  readonly skillLevel: number;
  readonly trialQuestDone: (questId: string) => boolean;
}

/**
 * Plans advancing to `rankId` in `guild`.
 * Requires active membership, sequential rank order, skill track level, standing, and completed trial quest.
 */
export function planGuildRankAdvance(
  guild: GuildContentDefinition,
  existing: GuildMembershipRecord | undefined,
  rankId: string,
  check: GuildRankCheckInput,
): GuildDecision<GuildMembershipRecord> {
  if (guild.retired === true) return refuse('guild_not_found');
  if (existing === undefined || existing.state !== 'member') return refuse('guild_not_member');
  const targetRank = guildRankNumber(guild, rankId);
  if (targetRank === 0 || guild.ranks[targetRank - 1]?.closed) return refuse('guild_rank_not_found');
  if (targetRank !== existing.rank + 1) return refuse('guild_rank_order_required');

  const rankDef = guild.ranks[targetRank - 1]!;
  if (check.skillLevel < rankDef.requiredLevel) return refuse('guild_level_required');
  if (existing.standing < rankDef.requiredStanding) return refuse('guild_standing_required');
  if (rankDef.trialQuest !== undefined && !check.trialQuestDone(rankDef.trialQuest)) {
    return refuse('guild_trial_required');
  }
  return accept({ ...existing, rank: targetRank });
}

/** Plans finishing a guild's progression line at its final rank. */
export function planGuildFinish(
  guild: GuildContentDefinition,
  existing: GuildMembershipRecord | undefined,
  nowMicros: bigint,
): GuildDecision<GuildMembershipRecord> {
  if (guild.retired === true) return refuse('guild_not_found');
  if (existing === undefined || existing.state !== 'member') return refuse('guild_not_member');
  if (existing.rank < guild.ranks.length) return refuse('guild_rank_required');
  return accept({
    ...existing,
    state: 'finished',
    finishedAtMicros: existing.finishedAtMicros ?? nowMicros,
  });
}

/**
 * Plans changing standing with a guild.
 * - Standing never goes negative and never decays on its own.
 * - When `duty` is true, only the first `GUILD_DAILY_DUTY_STANDING_LIMIT` (10) duties of a UTC real day award standing.
 */
export function planGuildStandingChange(
  existing: GuildMembershipRecord | undefined,
  amount: number,
  nowMicros: bigint,
  options: { readonly duty?: boolean } = {},
): GuildStandingDecision {
  const duty = options.duty === true;
  if (existing === undefined || (duty ? existing.state !== 'member' : existing.state !== 'member' && existing.state !== 'finished')) {
    return refuse('guild_not_member');
  }
  if (!Number.isSafeInteger(amount)) return refuse('guild_invalid_standing');

  if (duty) {
    const today = guildRealDayFromMicros(nowMicros);
    const usedToday = existing.dutyDay === today ? existing.dutyStandingCount : 0;
    if (usedToday >= GUILD_DAILY_DUTY_STANDING_LIMIT) {
      return {
        ok: true,
        value: { ...existing, dutyDay: today, dutyStandingCount: usedToday },
        deltaApplied: 0,
        capped: true,
      };
    }
    const nextStanding = Math.max(0, existing.standing + amount);
    return {
      ok: true,
      value: {
        ...existing,
        standing: nextStanding,
        dutyDay: today,
        dutyStandingCount: usedToday + 1,
      },
      deltaApplied: nextStanding - existing.standing,
      capped: false,
    };
  }

  const nextStanding = Math.max(0, existing.standing + amount);
  return {
    ok: true,
    value: { ...existing, standing: nextStanding },
    deltaApplied: nextStanding - existing.standing,
    capped: false,
  };
}
