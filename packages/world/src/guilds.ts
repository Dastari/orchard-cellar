import { SenderError, table, t } from 'spacetimedb/server';
import {
  guildAttributeModifiers,
  guildNowMicros,
  guildRecordHasRankAtLeast,
  planGuildFinish,
  planGuildJoin,
  planGuildLeave,
  planGuildRankAdvance,
  planGuildStandingChange,
  type ContentRegistry,
  type GuildMembershipRecord,
  type GuildMembershipState,
  type GuildRankCheckInput,
  type Modifier,
} from '@orchard/sim';
import type { QuestFacts, QuestGuildMembership } from '@orchard/sim/quest-engine';
import type { WorldReducerContext as Context } from './index.js';
import { changeSideStanding, sideStanding } from './standing.js';

/**
 * Private per-character guild membership state.
 * Never exposed publicly; each character reads only its own rows via `own_guilds`.
 */
export const player_guild = table(
  {
    name: 'player_guild',
    indexes: [{ accessor: 'by_identity', algorithm: 'btree', columns: ['identity'] }],
  },
  {
    id: t.string().primaryKey(),
    identity: t.identity(),
    guildId: t.string(),
    state: t.string(),
    rank: t.u8().default(0),
    standing: t.i32().default(0),
    timesJoined: t.u32().default(0),
    timesLeft: t.u32().default(0),
    joinedAtMicros: t.option(t.u64()),
    leftAtMicros: t.option(t.u64()),
    finishedAtMicros: t.option(t.u64()),
    dutyDay: t.u32().default(0),
    dutyStandingCount: t.u16().default(0),
    paidUntilMicros: t.u64().default(0n),
  },
);

/**
 * Private real-clock offset used by authorized world administrators when testing real-day timers.
 * Absent in live worlds (defaults to 0).
 */
export const guild_clock = table(
  { name: 'guild_clock' },
  {
    id: t.u8().primaryKey(),
    offsetMicros: t.i64().default(0n),
  },
);

export const ownGuildRow = t.object('OwnGuildRecord', {
  identity: t.identity(),
  guildId: t.string(),
  state: t.string(),
  rank: t.u8(),
  standing: t.i32(),
  timesJoined: t.u32(),
  timesLeft: t.u32(),
  joinedAtMicros: t.option(t.u64()),
  leftAtMicros: t.option(t.u64()),
  finishedAtMicros: t.option(t.u64()),
  dutyDay: t.u32(),
  dutyStandingCount: t.u16(),
  paidUntilMicros: t.u64(),
});

type Identity = Context['sender'];
type GuildRow = NonNullable<ReturnType<Context['db']['player_guild']['id']['find']>>;

export const guildRowId = (identity: Identity, guildId: string): string => JSON.stringify([identity.toHexString(), guildId]);

function recordFromRow(row: GuildRow): GuildMembershipRecord {
  return {
    guildId: row.guildId,
    state: row.state as GuildMembershipState,
    rank: row.rank,
    standing: row.standing,
    timesJoined: row.timesJoined,
    timesLeft: row.timesLeft,
    joinedAtMicros: row.joinedAtMicros,
    leftAtMicros: row.leftAtMicros,
    finishedAtMicros: row.finishedAtMicros,
    dutyDay: row.dutyDay,
    dutyStandingCount: row.dutyStandingCount,
    paidUntilMicros: row.paidUntilMicros,
  };
}

function rowFromRecord(identity: Identity, record: GuildMembershipRecord): GuildRow {
  return {
    id: guildRowId(identity, record.guildId),
    identity,
    guildId: record.guildId,
    state: record.state,
    rank: record.rank,
    standing: record.standing,
    timesJoined: record.timesJoined,
    timesLeft: record.timesLeft,
    joinedAtMicros: record.joinedAtMicros,
    leftAtMicros: record.leftAtMicros,
    finishedAtMicros: record.finishedAtMicros,
    dutyDay: record.dutyDay,
    dutyStandingCount: record.dutyStandingCount,
    paidUntilMicros: record.paidUntilMicros ?? 0n,
  };
}

function writeRow(ctx: Pick<Context, 'db'>, identity: Identity, record: GuildMembershipRecord): void {
  const row = rowFromRecord(identity, record);
  if (ctx.db.player_guild.id.find(row.id) === null) ctx.db.player_guild.insert(row);
  else ctx.db.player_guild.id.update(row);
}

/** Real-time timestamp for guild rules, applying any admin test offset if present. */
export function effectiveGuildNowMicros(ctx: Pick<Context, 'db' | 'timestamp'>): bigint {
  const offset = ctx.db.guild_clock?.id.find(0)?.offsetMicros ?? 0n;
  return guildNowMicros(ctx.timestamp.microsSinceUnixEpoch, offset);
}

export function setGuildClockOffset(ctx: Pick<Context, 'db'>, offsetMicros: bigint): void {
  const row = { id: 0, offsetMicros };
  if (ctx.db.guild_clock.id.find(0) === null) ctx.db.guild_clock.insert(row);
  else ctx.db.guild_clock.id.update(row);
}

export function playerGuildRecords(ctx: Pick<Context, 'db'>, identity: Identity): readonly GuildMembershipRecord[] {
  if (ctx.db.player_guild === undefined) return [];
  return [...ctx.db.player_guild.by_identity.filter(identity)].map(recordFromRow);
}

/** Own-client private view rows: only guilds this character already has a record for. */
export function ownGuildRows(ctx: Pick<Context, 'db' | 'sender'>) {
  if (ctx.db.account_character?.identity.find(ctx.sender)?.deletedAt !== undefined) return [];
  return [...ctx.db.player_guild.by_identity.filter(ctx.sender)]
    .filter(({ state }) => state !== 'none')
    .map(({
      identity, guildId, state, rank, standing, timesJoined, timesLeft,
      joinedAtMicros, leftAtMicros, finishedAtMicros, dutyDay, dutyStandingCount, paidUntilMicros,
    }) => ({
      identity, guildId, state, rank, standing, timesJoined, timesLeft,
      joinedAtMicros, leftAtMicros, finishedAtMicros, dutyDay, dutyStandingCount, paidUntilMicros,
    }));
}

/** Attribute modifiers contributed by a character's guild memberships. */
export function playerGuildModifiers(
  ctx: Pick<Context, 'db'>,
  registry: Pick<ContentRegistry, 'guilds'>,
  identity: Identity,
): readonly Modifier[] {
  if (ctx.db.player_guild === undefined || registry.guilds.size === 0) return [];
  return guildAttributeModifiers(registry.guilds, playerGuildRecords(ctx, identity));
}

/** Quest engine facts sourced from a character's private guild rows. */
export function playerGuildFacts(
  ctx: Pick<Context, 'db'>,
  registry: Pick<ContentRegistry, 'guilds'>,
  identity: Identity,
): Pick<QuestFacts, 'guildMembership' | 'guildRankAtLeast' | 'guildRankWhenLeft' | 'guildTimesLeft' | 'inAnyGuild' | 'standing'> {
  return {
    guildMembership: (guildId: string): QuestGuildMembership => {
      const state = ctx.db.player_guild?.id.find(guildRowId(identity, guildId))?.state;
      return state === 'member' || state === 'finished' || state === 'left' || state === 'expelled' ? state : 'none';
    },
    guildRankAtLeast: (guildId: string, rankId: string): boolean => {
      const guild = registry.guilds.get(guildId);
      if (guild === undefined) return false;
      const row = ctx.db.player_guild?.id.find(guildRowId(identity, guildId)) ?? null;
      return guildRecordHasRankAtLeast(guild, row === null ? undefined : recordFromRow(row), rankId);
    },
    guildRankWhenLeft: (guildId: string) => {
      const row = ctx.db.player_guild?.id.find(guildRowId(identity, guildId));
      return row?.state === 'left' ? registry.guilds.get(guildId)?.ranks[row.rank - 1]?.id : undefined;
    },
    guildTimesLeft: (guildId: string): number => (
      ctx.db.player_guild?.id.find(guildRowId(identity, guildId))?.timesLeft ?? 0
    ),
    inAnyGuild: playerGuildRecords(ctx, identity).some(({ state }) => state === 'member'),
    standing: (holder: string): number => (
      holder.startsWith('guild:')
        ? ctx.db.player_guild?.id.find(guildRowId(identity, holder))?.standing ?? 0
        : sideStanding(ctx, identity, holder)
    ),
  };
}

export function joinPlayerGuild(
  ctx: Pick<Context, 'db' | 'timestamp'>,
  registry: Pick<ContentRegistry, 'guilds'>,
  identity: Identity,
  guildId: string,
  throwOnRefusal: boolean,
): boolean {
  const guild = registry.guilds.get(guildId);
  if (guild === undefined || guild.retired === true) {
    if (throwOnRefusal) throw new SenderError('guild_not_found');
    return false;
  }
  const decision = planGuildJoin(guild, playerGuildRecords(ctx, identity), effectiveGuildNowMicros(ctx));
  if (!decision.ok) {
    if (throwOnRefusal) throw new SenderError(decision.code);
    return false;
  }
  writeRow(ctx, identity, decision.value);
  return true;
}

/** Until when the dues of a guild are paid. Only for somebody who has a record with it. */
export function setPlayerGuildPaidUntil(ctx: Pick<Context, 'db'>, identity: Identity, guildId: string, paidUntilMicros: bigint): void {
  const existing = ctx.db.player_guild.id.find(guildRowId(identity, guildId));
  if (existing === null) throw new SenderError('guild_not_member');
  ctx.db.player_guild.id.update({ ...existing, paidUntilMicros });
}

export function leavePlayerGuild(
  ctx: Pick<Context, 'db' | 'timestamp'>,
  identity: Identity,
  guildId: string,
  throwOnRefusal: boolean,
): boolean {
  const existing = ctx.db.player_guild.id.find(guildRowId(identity, guildId));
  const decision = planGuildLeave(existing === null ? undefined : recordFromRow(existing), effectiveGuildNowMicros(ctx));
  if (!decision.ok) {
    if (throwOnRefusal) throw new SenderError(decision.code);
    return false;
  }
  writeRow(ctx, identity, decision.value);
  return true;
}

export function advancePlayerGuildRank(
  ctx: Pick<Context, 'db'>,
  registry: Pick<ContentRegistry, 'guilds'>,
  identity: Identity,
  guildId: string,
  rankId: string,
  check: GuildRankCheckInput,
  throwOnRefusal: boolean,
): boolean {
  const guild = registry.guilds.get(guildId);
  if (guild === undefined || guild.retired === true) {
    if (throwOnRefusal) throw new SenderError('guild_not_found');
    return false;
  }
  const existing = ctx.db.player_guild.id.find(guildRowId(identity, guildId));
  const decision = planGuildRankAdvance(guild, existing === null ? undefined : recordFromRow(existing), rankId, check);
  if (!decision.ok) {
    if (throwOnRefusal) throw new SenderError(decision.code);
    return false;
  }
  writeRow(ctx, identity, decision.value);
  return true;
}

export function finishPlayerGuild(
  ctx: Pick<Context, 'db' | 'timestamp'>,
  registry: Pick<ContentRegistry, 'guilds'>,
  identity: Identity,
  guildId: string,
  throwOnRefusal: boolean,
): boolean {
  const guild = registry.guilds.get(guildId);
  if (guild === undefined || guild.retired === true) {
    if (throwOnRefusal) throw new SenderError('guild_not_found');
    return false;
  }
  const existing = ctx.db.player_guild.id.find(guildRowId(identity, guildId));
  const decision = planGuildFinish(guild, existing === null ? undefined : recordFromRow(existing), effectiveGuildNowMicros(ctx));
  if (!decision.ok) {
    if (throwOnRefusal) throw new SenderError(decision.code);
    return false;
  }
  writeRow(ctx, identity, decision.value);
  return true;
}

export function changePlayerGuildStanding(
  ctx: Pick<Context, 'db' | 'timestamp'>,
  registry: Pick<ContentRegistry, 'guilds'>,
  identity: Identity,
  holder: string,
  amount: number,
  options: { readonly duty?: boolean; readonly throwOnRefusal: boolean },
): boolean {
  if (!holder.startsWith('guild:')) return changeSideStanding(ctx, identity, holder, amount);
  const guild = registry.guilds.get(holder);
  if (guild === undefined || guild.retired === true) {
    if (options.throwOnRefusal) throw new SenderError('guild_not_found');
    return false;
  }
  const existing = ctx.db.player_guild.id.find(guildRowId(identity, holder));
  const next = existing?.state === 'member' ? guild.ranks[existing.rank] : undefined;
  const priorTrial = next?.trialQuest;
  const recovering = guild.reentry.resetsRankOnReentry && existing && existing.timesLeft > 0 && priorTrial !== undefined
    && ctx.db.player_quest.id.find(JSON.stringify([identity.toHexString(), priorTrial.slice(6)]))?.state === 'turned_in';
  const decision = planGuildStandingChange(
    existing === null ? undefined : recordFromRow(existing),
    recovering && amount > 0 ? amount * (guild.reentry.recoveryStandingMultiplier ?? 1) : amount,
    effectiveGuildNowMicros(ctx),
    { ...(options.duty === undefined ? {} : { duty: options.duty }) },
  );
  if (!decision.ok) {
    if (options.throwOnRefusal) throw new SenderError(decision.code);
    return false;
  }
  writeRow(ctx, identity, decision.value);
  return true;
}
