vi.mock('spacetimedb/server', () => import('spacetimedb'));
import { readFileSync } from 'node:fs';
import { Identity } from 'spacetimedb';
import { describe, expect, it, vi } from 'vitest';
import {
  BASE_ATTRIBUTES,
  GUILD_DAILY_DUTY_STANDING_LIMIT,
  GUILD_REAL_DAY_MICROS,
  bootstrapContentDefinitions,
  buildContentRegistry,
  parseGuildDefinition,
  parseQuestDefinition,
  resolveStats,
  skillExperienceForLevel,
  type ContentDefinitionRow,
  type GuildContentDefinition,
} from '@orchard/sim';
import { acceptQuest, questFacts, questRowId, turnInQuest } from './quest-runs.js';
import { QuestWorld } from './quest-runs.fixture.js';
import {
  advancePlayerGuildRank,
  changePlayerGuildStanding,
  finishPlayerGuild,
  guildRowId,
  joinPlayerGuild,
  leavePlayerGuild,
  ownGuildRows,
  playerGuildModifiers,
  setGuildClockOffset,
} from './guilds.js';
import { characterOf } from './account-characters.js';
import { IDENTITY_SCOPE } from './identity-scope.js';

const worldSource = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
const clientMainSource = readFileSync(new URL('../../client/src/overworld-main.ts', import.meta.url), 'utf8');

function fixtureGuild(id: `guild:${string}`, attributes: readonly ('str' | 'dex' | 'con' | 'int' | 'wis' | 'cha')[]): GuildContentDefinition {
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
  });
}

function simpleQuest(
  id: `quest:${string}`,
  options: {
    readonly offerWhen?: unknown[];
    readonly effects?: unknown[];
    readonly prerequisites?: readonly `quest:${string}`[];
  } = {},
) {
  return parseQuestDefinition({
    id,
    kind: 'quest',
    schemaVersion: 1,
    title: `Quest ${id.slice('quest:'.length)}`,
    summary: 'Fixture quest for guild testing.',
    giver: 'npc:marlow',
    ...(options.prerequisites === undefined ? {} : { prerequisites: options.prerequisites }),
    ...(options.offerWhen === undefined ? {} : { offerWhen: options.offerWhen }),
    start: 'step',
    stages: [{
      id: 'step',
      title: 'Step',
      goals: [{ id: 'do', kind: 'action', label: 'Act once', actionKind: 'test_act', count: 1 }],
      lines: [{ id: 'hand_in', to: 'done', trigger: { kind: 'handIn' } }],
    }],
    endings: [{
      id: 'done',
      title: 'Done',
      outcome: 'success',
      ...(options.effects === undefined ? {} : { effects: options.effects }),
    }],
  });
}

function fixtureRegistry() {
  const gardeners = fixtureGuild('guild:test_gardeners', ['dex', 'con']);
  const bakers = fixtureGuild('guild:test_bakers', ['int']);
  const quests = [
    simpleQuest('quest:test_join_gardeners', {
      offerWhen: [{ noGuild: true }],
      effects: [{ kind: 'joinGuild', guild: gardeners.id }],
    }),
    simpleQuest('quest:test_join_bakers', {
      offerWhen: [{ noGuild: true }],
      effects: [{ kind: 'joinGuild', guild: bakers.id }],
    }),
    simpleQuest('quest:test_gardeners_duty', {
      offerWhen: [{ guild: { id: gardeners.id, membership: 'member' } }],
      effects: [{ kind: 'changeStanding', with: gardeners.id, amount: 10, duty: true }],
    }),
    simpleQuest('quest:test_gardeners_trial_2', {
      offerWhen: [{ guild: { id: gardeners.id, membership: 'member' } }, { standing: { with: gardeners.id, atLeast: 100 } }],
      effects: [{ kind: 'setGuildRank', guild: gardeners.id, rank: 'rank_2' }],
    }),
    simpleQuest('quest:test_gardeners_trial_3', { effects: [{ kind: 'setGuildRank', guild: gardeners.id, rank: 'rank_3' }] }),
    simpleQuest('quest:test_gardeners_trial_4', { effects: [{ kind: 'setGuildRank', guild: gardeners.id, rank: 'rank_4' }] }),
    simpleQuest('quest:test_gardeners_trial_5', { effects: [{ kind: 'setGuildRank', guild: gardeners.id, rank: 'rank_5' }, { kind: 'finishGuild', guild: gardeners.id }] }),
    simpleQuest('quest:test_bakers_trial_2', { effects: [{ kind: 'setGuildRank', guild: bakers.id, rank: 'rank_2' }] }),
    simpleQuest('quest:test_bakers_trial_3', { effects: [{ kind: 'setGuildRank', guild: bakers.id, rank: 'rank_3' }] }),
    simpleQuest('quest:test_bakers_trial_4', { effects: [{ kind: 'setGuildRank', guild: bakers.id, rank: 'rank_4' }] }),
    simpleQuest('quest:test_bakers_trial_5', { effects: [{ kind: 'setGuildRank', guild: bakers.id, rank: 'rank_5' }] }),
  ];
  const rows: ContentDefinitionRow[] = [...bootstrapContentDefinitions(), gardeners, bakers, ...quests]
    .map((definition) => ({ id: definition.id, kind: definition.kind, json: definition }));
  const built = buildContentRegistry(rows);
  return { registry: built.registry, gardeners, bakers };
}

function completeQuest(w: QuestWorld, questId: string): string | null {
  return w.attempt(() => {
    acceptQuest(w.ctx, w.services, questId, w.tick);
    w.count('quest_actions', 'test_act');
    turnInQuest(w.ctx, w.services, questId, w.tick += 1n);
  });
}

describe('world guild membership authority', () => {
  it('enforces one guild at a time, real-day cooldown across restart, and rank-1 free return', () => {
    const { registry, gardeners, bakers } = fixtureRegistry();
    const w = new QuestWorld(registry);

    // Join guild A via quest.
    expect(completeQuest(w, 'test_join_gardeners')).toBeNull();
    expect(ownGuildRows(w.ctx)).toHaveLength(1);
    expect(ownGuildRows(w.ctx)[0]).toMatchObject({ guildId: gardeners.id, state: 'member', rank: 1, standing: 0 });

    // Cannot accept guild B join quest while a member (`noGuild` condition fails), and direct join is refused.
    expect(w.attempt(() => acceptQuest(w.ctx, w.services, 'test_join_bakers', w.tick))).toBe('quest_not_available');
    expect(w.attempt(() => joinPlayerGuild(w.ctx, registry, w.identity, bakers.id, true))).toBe('guild_already_member');

    // Rank 1 can leave and come back freely to the same guild.
    expect(w.attempt(() => leavePlayerGuild(w.ctx, w.identity, gardeners.id, true))).toBeNull();
    expect(ownGuildRows(w.ctx)[0]).toMatchObject({ guildId: gardeners.id, state: 'left', rank: 1, timesLeft: 1 });
    expect(w.attempt(() => joinPlayerGuild(w.ctx, registry, w.identity, gardeners.id, true))).toBeNull();
    expect(ownGuildRows(w.ctx)[0]).toMatchObject({ guildId: gardeners.id, state: 'member', rank: 1, timesJoined: 2 });

    // Leave again, then simulate a server restart (fresh ctx reading the same persisted table rows).
    expect(w.attempt(() => leavePlayerGuild(w.ctx, w.identity, gardeners.id, true))).toBeNull();
    const afterRestartCtx = { sender: w.me, db: w.db, timestamp: { microsSinceUnixEpoch: w.nowMicros + GUILD_REAL_DAY_MICROS - 1n } } as unknown as typeof w.ctx;
    expect(() => joinPlayerGuild(afterRestartCtx, registry, w.identity, bakers.id, true)).toThrow('guild_join_cooldown');

    // Move clock forward one full real day (via persisted guild_clock offset) -> next guild accepts at rank 1.
    setGuildClockOffset(w.ctx, GUILD_REAL_DAY_MICROS);
    expect(completeQuest(w, 'test_join_bakers')).toBeNull();
    const rows = ownGuildRows(w.ctx);
    expect(rows.find(({ guildId }) => guildId === bakers.id)).toMatchObject({ state: 'member', rank: 1, standing: 0 });
    expect(rows.find(({ guildId }) => guildId === gardeners.id)).toMatchObject({ state: 'left', rank: 1, timesLeft: 2 });
  });

  it('caps daily duty standing at ten duties per real day and preserves standing across leave', () => {
    const { registry, gardeners } = fixtureRegistry();
    const w = new QuestWorld(registry);
    expect(completeQuest(w, 'test_join_gardeners')).toBeNull();

    for (let i = 0; i < GUILD_DAILY_DUTY_STANDING_LIMIT; i += 1) {
      changePlayerGuildStanding(w.ctx, registry, w.identity, gardeners.id, 10, { duty: true, throwOnRefusal: true });
    }
    expect(ownGuildRows(w.ctx)[0]?.standing).toBe(100);

    // Eleventh duty on the same real day gives 0 standing.
    changePlayerGuildStanding(w.ctx, registry, w.identity, gardeners.id, 10, { duty: true, throwOnRefusal: true });
    expect(ownGuildRows(w.ctx)[0]?.standing).toBe(100);
    expect(ownGuildRows(w.ctx)[0]?.dutyStandingCount).toBe(10);

    // Leaving preserves rank and standing on the books.
    leavePlayerGuild(w.ctx, w.identity, gardeners.id, true);
    expect(ownGuildRows(w.ctx)[0]).toMatchObject({ state: 'left', rank: 1, standing: 100 });
  });

  it('blocks rank promotion without trial quest, level, or standing, and applies alternating attributes via resolveStats', () => {
    const { registry, gardeners } = fixtureRegistry();
    const w = new QuestWorld(registry);
    expect(completeQuest(w, 'test_join_gardeners')).toBeNull();

    // Rank 1 gives +1 to the first attribute (dex).
    const atRank1 = resolveStats(BASE_ATTRIBUTES, playerGuildModifiers(w.ctx, registry, w.identity)).attributes;
    expect(atRank1.dex).toBe(BASE_ATTRIBUTES.dex + 1);
    expect(atRank1.con).toBe(BASE_ATTRIBUTES.con);

    // Give enough standing and level, but trial quest is NOT done -> refused.
    changePlayerGuildStanding(w.ctx, registry, w.identity, gardeners.id, 100, { duty: false, throwOnRefusal: true });
    w.experience.set('farming', skillExperienceForLevel(8));
    expect(() => advancePlayerGuildRank(w.ctx, registry, w.identity, gardeners.id, 'rank_2', {
      skillLevel: 8,
      trialQuestDone: () => false,
    }, true)).toThrow('guild_trial_required');

    // Without enough level, handing in the trial quest is refused and rolls back.
    w.experience.set('farming', skillExperienceForLevel(7));
    expect(completeQuest(w, 'test_gardeners_trial_2')).toBe('guild_level_required');
    expect(ownGuildRows(w.ctx)[0]?.rank).toBe(1);

    // With level 8 + standing 100, completing the trial quest promotes to rank 2!
    w.experience.set('farming', skillExperienceForLevel(8));
    expect(completeQuest(w, 'test_gardeners_trial_2')).toBeNull();
    expect(ownGuildRows(w.ctx)[0]).toMatchObject({ state: 'member', rank: 2, standing: 100 });
    expect(questFacts(w.ctx, w.services, w.identity).guildRankAtLeast?.(gardeners.id, 'rank_2')).toBe(true);

    // Rank 2 gives +1 dex, +1 con (two attributes taking turns).
    const atRank2 = resolveStats(BASE_ATTRIBUTES, playerGuildModifiers(w.ctx, registry, w.identity)).attributes;
    expect(atRank2.dex).toBe(BASE_ATTRIBUTES.dex + 1);
    expect(atRank2.con).toBe(BASE_ATTRIBUTES.con + 1);

    // Leaving removes the attribute bonus immediately.
    leavePlayerGuild(w.ctx, w.identity, gardeners.id, true);
    const afterLeave = resolveStats(BASE_ATTRIBUTES, playerGuildModifiers(w.ctx, registry, w.identity)).attributes;
    expect(afterLeave.dex).toBe(BASE_ATTRIBUTES.dex);
    expect(afterLeave.con).toBe(BASE_ATTRIBUTES.con);

    // Rejoining and reaching rank 5 -> finishing keeps +1 dex, +1 con permanently.
    w.nowMicros += GUILD_REAL_DAY_MICROS;
    joinPlayerGuild(w.ctx, registry, w.identity, gardeners.id, true);
    changePlayerGuildStanding(w.ctx, registry, w.identity, gardeners.id, 1600, { duty: false, throwOnRefusal: true });
    for (const [rank, level, trial] of [['rank_3', 18, 'test_gardeners_trial_3'], ['rank_4', 28, 'test_gardeners_trial_4'], ['rank_5', 40, 'test_gardeners_trial_5']] as const) {
      w.db['player_quest']!.insert({ id: questRowId(w.identity, trial), identity: w.me, questId: trial, state: 'turned_in', acceptedTick: 1n, pinned: false });
      advancePlayerGuildRank(w.ctx, registry, w.identity, gardeners.id, rank, { skillLevel: level, trialQuestDone: () => true }, true);
    }
    const atRank5 = resolveStats(BASE_ATTRIBUTES, playerGuildModifiers(w.ctx, registry, w.identity)).attributes;
    expect(atRank5.dex).toBe(BASE_ATTRIBUTES.dex + 3);
    expect(atRank5.con).toBe(BASE_ATTRIBUTES.con + 2);

    finishPlayerGuild(w.ctx, registry, w.identity, gardeners.id, true);
    const finished = resolveStats(BASE_ATTRIBUTES, playerGuildModifiers(w.ctx, registry, w.identity)).attributes;
    expect(finished.dex).toBe(BASE_ATTRIBUTES.dex + 1);
    expect(finished.con).toBe(BASE_ATTRIBUTES.con + 1);
  });

  it('keeps rows private from other players, separates characters on one account, and hides deleted characters', () => {
    const { registry, gardeners, bakers } = fixtureRegistry();
    const w = new QuestWorld(registry);
    const account = new Identity(0xc200n << 240n | 42n);
    const char0 = characterOf(account, 0) as unknown as typeof w.identity;
    const char1 = characterOf(account, 1) as unknown as typeof w.identity;
    const stranger = new Identity(0xc200n << 240n | 99n) as unknown as typeof w.identity;

    joinPlayerGuild(w.ctx, registry, char0, gardeners.id, true);
    joinPlayerGuild(w.ctx, registry, char1, bakers.id, true);

    // Stranger cannot see either character's rows, and never gets a list of existing guilds.
    expect(ownGuildRows({ db: w.db, sender: stranger } as unknown as typeof w.ctx)).toEqual([]);
    // Character 0 and Character 1 each see only their own guild.
    expect(ownGuildRows({ db: w.db, sender: char0 } as unknown as typeof w.ctx).map(({ guildId }) => guildId)).toEqual([gardeners.id]);
    expect(ownGuildRows({ db: w.db, sender: char1 } as unknown as typeof w.ctx).map(({ guildId }) => guildId)).toEqual([bakers.id]);

    // Deleting char1 hides its private guild rows and a newly created char2 starts with none.
    w.db['account_character']!.insert({ identity: char1, account, number: 1, deletedAt: { microsSinceUnixEpoch: w.nowMicros } });
    expect(ownGuildRows({ db: w.db, sender: char1 } as unknown as typeof w.ctx)).toEqual([]);
    const char2 = characterOf(account, 2) as unknown as typeof w.identity;
    expect(ownGuildRows({ db: w.db, sender: char2 } as unknown as typeof w.ctx)).toEqual([]);
    expect(guildRowId(char0, gardeners.id)).not.toBe(guildRowId(char2, gardeners.id));
    expect(IDENTITY_SCOPE['player_guild']).toEqual({ identity: 'character' });
  });

  it('prevents forged client calls and routes guild modifiers through the single attribute pipeline on world and client', () => {
    // No unprivileged player reducer exists for joining, ranking, finishing, or awarding standing.
    for (const forged of ['joinGuild', 'setGuildRank', 'finishGuild', 'changeStanding', 'grantGuildStanding']) {
      expect(worldSource).not.toContain(`export const ${forged} =`);
    }
    // Admin reducers are gated by studio scopes.
    const adminAction = worldSource.slice(worldSource.indexOf('export const adminGuildAction ='), worldSource.indexOf('export const adminSetGuildClockOffset ='));
    expect(adminAction).toContain("requireStudioScope(ctx, 'operate.players')");
    const adminClock = worldSource.slice(worldSource.indexOf('export const adminSetGuildClockOffset ='), worldSource.indexOf('export const adminSetGuildClockOffset =') + 300);
    expect(adminClock).toContain("requireStudioScope(ctx, 'operate.world')");

    // Player-callable leaveGuild exists and requires authorized sender.
    const leave = worldSource.slice(worldSource.indexOf('export const leaveGuild ='), worldSource.indexOf('export const adminGuildAction ='));
    expect(leave).toContain('requireAuthorizedSender(');
    expect(leave).toContain('leavePlayerGuild(ctx, ctx.sender, guildId, true)');

    // Attributes go through activePlayerModifiers (server) and snapshotPlayerModifiers (client).
    const activeMods = worldSource.slice(worldSource.indexOf('function activePlayerModifiers('), worldSource.indexOf('function rogueUpgradeMagnitude('));
    expect(activeMods).toContain('playerGuildModifiers(ctx, registry, identity)');
    const snapMods = clientMainSource.slice(clientMainSource.indexOf('function snapshotPlayerModifiers('), clientMainSource.indexOf('function rogueMoveSpeedBonus('));
    expect(snapMods).toContain('guildAttributeModifiers(');
  });
});
