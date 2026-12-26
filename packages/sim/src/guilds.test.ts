import { describe, expect, it } from 'vitest';
import {
  GUILD_DAILY_DUTY_STANDING_LIMIT,
  GUILD_REAL_DAY_MICROS,
  guildAttributeBonuses,
  guildAttributeModifiers,
  guildRecordHasRankAtLeast,
  planGuildFinish,
  planGuildJoin,
  planGuildLeave,
  planGuildRankAdvance,
  planGuildStandingChange,
  type GuildMembershipRecord,
} from './guilds.js';
import { BASE_ATTRIBUTES, resolveStats } from './stats.js';
import { parseGuildDefinition, type GuildContentDefinition } from './content/definitions.js';

function makeGuild(id: `guild:${string}`, attributes: readonly ('str' | 'dex' | 'con' | 'int' | 'wis' | 'cha')[], extra: Partial<GuildContentDefinition> = {}): GuildContentDefinition {
  const slug = id.slice('guild:'.length);
  return parseGuildDefinition({
    id,
    kind: 'guild',
    schemaVersion: 1,
    displayName: `Test ${slug}`,
    attributes,
    skillTrack: 'farming',
    ranks: [
      { id: 'rank_1', name: 'First', requiredLevel: 0, requiredStanding: 0 },
      { id: 'rank_2', name: 'Second', requiredLevel: 8, requiredStanding: 100, trialQuest: `quest:${slug}_trial_2` },
      { id: 'rank_3', name: 'Third', requiredLevel: 18, requiredStanding: 400, trialQuest: `quest:${slug}_trial_3` },
      { id: 'rank_4', name: 'Fourth', requiredLevel: 28, requiredStanding: 900, trialQuest: `quest:${slug}_trial_4` },
      { id: 'rank_5', name: 'Fifth', requiredLevel: 40, requiredStanding: 1600, trialQuest: `quest:${slug}_trial_5` },
    ],
    reentry: {
      rankOneFree: true,
      priceKind: 'bronze',
      amountsByRank: [0, 100, 500, 2000, 0],
    },
    ...extra,
  });
}

describe('guild membership rules', () => {
  const gardeners = makeGuild('guild:test_gardeners', ['con']);
  const bakers = makeGuild('guild:test_bakers', ['dex', 'con']);
  const potters = makeGuild('guild:test_potters', ['int', 'wis'], {
    reentry: { rankOneFree: false, priceKind: 'items', amountsByRank: [1, 2, 4, 8, 0] },
  });
  const guilds = new Map<string, GuildContentDefinition>([
    [gardeners.id, gardeners],
    [bakers.id, bakers],
    [potters.id, potters],
  ]);

  const DAY_1 = 10n * GUILD_REAL_DAY_MICROS;

  it('enforces one active guild at a time', () => {
    const joined = planGuildJoin(gardeners, [], DAY_1);
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    expect(joined.value).toMatchObject({ guildId: gardeners.id, state: 'member', rank: 1, standing: 0, timesJoined: 1 });

    // Cannot join a second guild while already a member.
    expect(planGuildJoin(bakers, [joined.value], DAY_1)).toEqual({ ok: false, code: 'guild_already_member' });
    // Cannot double-join the same guild.
    expect(planGuildJoin(gardeners, [joined.value], DAY_1)).toEqual({ ok: false, code: 'guild_already_member' });
  });

  it('lets anyone leave at any moment, preserves rank and standing, and enforces the one-real-day wait for the next guild', () => {
    const joined = planGuildJoin(gardeners, [], DAY_1);
    if (!joined.ok) throw new Error('expected join');
    const stood = planGuildStandingChange(joined.value, 150, DAY_1);
    if (!stood.ok) throw new Error('expected standing');
    const ranked = planGuildRankAdvance(gardeners, stood.value, 'rank_2', { skillLevel: 10, trialQuestDone: () => true });
    if (!ranked.ok) throw new Error('expected rank 2');

    const left = planGuildLeave(ranked.value, DAY_1 + 1_000n);
    expect(left.ok).toBe(true);
    if (!left.ok) return;
    // Rank and standing stay on the books when leaving.
    expect(left.value).toMatchObject({ state: 'left', rank: 2, standing: 150, timesLeft: 1, leftAtMicros: DAY_1 + 1_000n });
    expect(guildRecordHasRankAtLeast(gardeners, left.value, 'rank_2')).toBe(false);

    // Trying to join another guild before 1 full real day is refused.
    expect(planGuildJoin(bakers, [left.value], DAY_1 + 1_000n + GUILD_REAL_DAY_MICROS - 1n))
      .toEqual({ ok: false, code: 'guild_join_cooldown' });

    // Exactly 1 real day later, the next guild accepts them at rank 1 with 0 standing.
    const nextGuild = planGuildJoin(bakers, [left.value], DAY_1 + 1_000n + GUILD_REAL_DAY_MICROS);
    expect(nextGuild.ok).toBe(true);
    if (!nextGuild.ok) return;
    expect(nextGuild.value).toMatchObject({ guildId: bakers.id, state: 'member', rank: 1, standing: 0 });
  });

  it('lets rank 1 leave and come back to the same guild freely unless rankOneFree is false', () => {
    const joined = planGuildJoin(gardeners, [], DAY_1);
    if (!joined.ok) throw new Error('expected join');
    const left = planGuildLeave(joined.value, DAY_1 + 500n);
    if (!left.ok) throw new Error('expected leave');

    // Immediately returning to the same guild at rank 1 succeeds when rankOneFree is true.
    const back = planGuildJoin(gardeners, [left.value], DAY_1 + 501n);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(back.value).toMatchObject({ state: 'member', rank: 1, timesJoined: 2, timesLeft: 1 });

    // A guild with rankOneFree: false still enforces cooldown on rank 1 departure.
    const joinedStrict = planGuildJoin(potters, [], DAY_1);
    if (!joinedStrict.ok) throw new Error('expected join');
    const leftStrict = planGuildLeave(joinedStrict.value, DAY_1 + 500n);
    if (!leftStrict.ok) throw new Error('expected leave');
    expect(planGuildJoin(potters, [leftStrict.value], DAY_1 + 501n)).toEqual({ ok: false, code: 'guild_join_cooldown' });
  });

  it('awards standing only for the first ten duties of a real day and resets on the next real day', () => {
    const joined = planGuildJoin(gardeners, [], DAY_1);
    if (!joined.ok) throw new Error('expected join');
    let record: GuildMembershipRecord = joined.value;

    for (let duty = 1; duty <= GUILD_DAILY_DUTY_STANDING_LIMIT; duty += 1) {
      const result = planGuildStandingChange(record, 10, DAY_1 + BigInt(duty) * 1_000n, { duty: true });
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.deltaApplied).toBe(10);
      expect(result.capped).toBe(false);
      record = result.value;
    }
    expect(record.standing).toBe(100);
    expect(record.dutyStandingCount).toBe(10);

    // Eleventh duty on the same real day awards 0 standing.
    const eleventh = planGuildStandingChange(record, 10, DAY_1 + 50_000n, { duty: true });
    expect(eleventh.ok).toBe(true);
    if (!eleventh.ok) return;
    expect(eleventh.deltaApplied).toBe(0);
    expect(eleventh.capped).toBe(true);
    expect(eleventh.value.standing).toBe(100);

    // Non-duty quest standing still applies on the same day.
    const chapter = planGuildStandingChange(eleventh.value, 50, DAY_1 + 60_000n, { duty: false });
    expect(chapter.ok).toBe(true);
    if (!chapter.ok) return;
    expect(chapter.value.standing).toBe(150);

    // On the next UTC real day, duties give standing again.
    const nextDay = planGuildStandingChange(chapter.value, 10, DAY_1 + GUILD_REAL_DAY_MICROS, { duty: true });
    expect(nextDay.ok).toBe(true);
    if (!nextDay.ok) return;
    expect(nextDay.deltaApplied).toBe(10);
    expect(nextDay.capped).toBe(false);
    expect(nextDay.value.standing).toBe(160);
    expect(nextDay.value.dutyStandingCount).toBe(1);
  });

  it('requires level, standing, sequential order, and trial quest finished to advance rank', () => {
    const joined = planGuildJoin(gardeners, [], DAY_1);
    if (!joined.ok) throw new Error('expected join');
    const withStanding = planGuildStandingChange(joined.value, 100, DAY_1);
    if (!withStanding.ok) throw new Error('expected standing');

    // Missing level.
    expect(planGuildRankAdvance(gardeners, withStanding.value, 'rank_2', { skillLevel: 7, trialQuestDone: () => true }))
      .toEqual({ ok: false, code: 'guild_level_required' });
    // Missing standing.
    expect(planGuildRankAdvance(gardeners, joined.value, 'rank_2', { skillLevel: 8, trialQuestDone: () => true }))
      .toEqual({ ok: false, code: 'guild_standing_required' });
    // Missing trial quest.
    expect(planGuildRankAdvance(gardeners, withStanding.value, 'rank_2', { skillLevel: 8, trialQuestDone: () => false }))
      .toEqual({ ok: false, code: 'guild_trial_required' });
    // Cannot skip rank 2 to rank 3.
    expect(planGuildRankAdvance(gardeners, withStanding.value, 'rank_3', { skillLevel: 50, trialQuestDone: () => true }))
      .toEqual({ ok: false, code: 'guild_rank_order_required' });

    // Succeeds once level, standing, and trial quest are all satisfied.
    const promoted = planGuildRankAdvance(gardeners, withStanding.value, 'rank_2', {
      skillLevel: 8,
      trialQuestDone: (questId) => questId === 'quest:test_gardeners_trial_2',
    });
    expect(promoted.ok).toBe(true);
    if (!promoted.ok) return;
    expect(promoted.value.rank).toBe(2);
  });

  it('computes alternating attribute bonuses while a member, drops on leave, and keeps +2 once finished via resolveStats', () => {
    // Single-attribute guild: +1 per rank up to +5, +2 once finished.
    expect(guildAttributeBonuses(gardeners, { state: 'member', rank: 1 })).toEqual({ con: 1 });
    expect(guildAttributeBonuses(gardeners, { state: 'member', rank: 5 })).toEqual({ con: 5 });
    expect(guildAttributeBonuses(gardeners, { state: 'left', rank: 4 })).toEqual({});
    expect(guildAttributeBonuses(gardeners, { state: 'finished', rank: 5 })).toEqual({ con: 2 });

    // Two-attribute guild: attributes take turns per rank, +1/+1 once finished.
    expect(guildAttributeBonuses(bakers, { state: 'member', rank: 1 })).toEqual({ dex: 1 });
    expect(guildAttributeBonuses(bakers, { state: 'member', rank: 2 })).toEqual({ dex: 1, con: 1 });
    expect(guildAttributeBonuses(bakers, { state: 'member', rank: 3 })).toEqual({ dex: 2, con: 1 });
    expect(guildAttributeBonuses(bakers, { state: 'member', rank: 4 })).toEqual({ dex: 2, con: 2 });
    expect(guildAttributeBonuses(bakers, { state: 'member', rank: 5 })).toEqual({ dex: 3, con: 2 });
    expect(guildAttributeBonuses(bakers, { state: 'finished', rank: 5 })).toEqual({ dex: 1, con: 1 });

    // Routed through resolveStats: attribute comes and goes, and shared attributes take the strongest guild bonus.
    const memberStats = resolveStats(BASE_ATTRIBUTES, guildAttributeModifiers(guilds, [
      { guildId: bakers.id, state: 'member', rank: 3 },
    ]));
    expect(memberStats.attributes.dex).toBe(BASE_ATTRIBUTES.dex + 2);
    expect(memberStats.attributes.con).toBe(BASE_ATTRIBUTES.con + 1);

    const leftStats = resolveStats(BASE_ATTRIBUTES, guildAttributeModifiers(guilds, [
      { guildId: bakers.id, state: 'left', rank: 3 },
    ]));
    expect(leftStats.attributes.dex).toBe(BASE_ATTRIBUTES.dex);
    expect(leftStats.attributes.con).toBe(BASE_ATTRIBUTES.con);

    // Two finished guilds both touching CON: max(2, 1) = 2 for CON, +1 for DEX.
    const finishedBothStats = resolveStats(BASE_ATTRIBUTES, guildAttributeModifiers(guilds, [
      { guildId: gardeners.id, state: 'finished', rank: 5 },
      { guildId: bakers.id, state: 'finished', rank: 5 },
    ]));
    expect(finishedBothStats.attributes.con).toBe(BASE_ATTRIBUTES.con + 2);
    expect(finishedBothStats.attributes.dex).toBe(BASE_ATTRIBUTES.dex + 1);
  });

  it('requires rank 5 to finish, keeps +2 for good, and allows leaving in peace without cooldown', () => {
    const joined = planGuildJoin(gardeners, [], DAY_1);
    if (!joined.ok) throw new Error('expected join');
    expect(planGuildFinish(gardeners, joined.value, DAY_1)).toEqual({ ok: false, code: 'guild_rank_required' });

    const atRank5: GuildMembershipRecord = { ...joined.value, rank: 5, standing: 1600 };
    const finished = planGuildFinish(gardeners, atRank5, DAY_1 + 100n);
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;
    expect(finished.value).toMatchObject({ state: 'finished', rank: 5, finishedAtMicros: DAY_1 + 100n });

    // After finishing, can join another guild right away (no cooldown).
    const second = planGuildJoin(bakers, [finished.value], DAY_1 + 200n);
    expect(second.ok).toBe(true);

    // Returning to a finished guild restores rank 5 immediately and leaving it later leaves in peace.
    const returned = planGuildJoin(gardeners, [finished.value], DAY_1 + 300n);
    expect(returned.ok).toBe(true);
    if (!returned.ok) return;
    expect(returned.value).toMatchObject({ state: 'member', rank: 5 });
    const leftInPeace = planGuildLeave(returned.value, DAY_1 + 400n);
    expect(leftInPeace.ok).toBe(true);
    if (!leftInPeace.ok) return;
    expect(leftInPeace.value).toMatchObject({ state: 'finished', timesLeft: 0 });
  });
});
