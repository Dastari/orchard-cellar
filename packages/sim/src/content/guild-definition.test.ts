import { describe, expect, it } from 'vitest';
import {
  parseContentDefinition,
  parseGuildDefinition,
  parseQuestDefinition,
  type GuildContentDefinition,
  type QuestContentDefinition,
} from './definitions.js';
import { guildDefinitionIssues } from './guild-definition.js';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './bootstrap-registry.js';
import { validateContentDefinitions } from './validate.js';
import { guildIsListedToNonMembers } from '../guilds.js';

function trialQuest(id: `quest:${string}`, guildId: `guild:${string}`, rank?: string): QuestContentDefinition {
  return parseQuestDefinition({
    id,
    kind: 'quest',
    schemaVersion: 1,
    title: `Trial ${id.slice('quest:'.length)}`,
    summary: 'Complete a guild rank trial.',
    giver: 'npc:marlow',
    start: 'do_trial',
    stages: [
      {
        id: 'do_trial',
        title: 'Do the trial',
        goals: [{ id: 'talk', kind: 'talk', label: 'Talk to Marlow', npcs: ['npc:marlow'], count: 1 }],
        lines: [{ id: 'finish', to: 'done', trigger: { kind: 'handIn' } }],
      },
    ],
    endings: [
      {
        id: 'done',
        title: 'Done',
        outcome: 'success',
        ...(rank === undefined ? {} : { effects: [{ kind: 'setGuildRank', guild: guildId, rank }] }),
      },
    ],
  });
}

export function testGuildFixture(overrides: Partial<GuildContentDefinition> = {}): GuildContentDefinition {
  return parseGuildDefinition({
    id: 'guild:test_gardeners',
    kind: 'guild',
    schemaVersion: 1,
    displayName: 'Test Gardeners',
    attributes: ['con'],
    skillTrack: 'farming',
    ranks: [
      { id: 'rank_1', name: 'Seedling', requiredLevel: 0, requiredStanding: 0 },
      { id: 'rank_2', name: 'Sprout', requiredLevel: 8, requiredStanding: 100, trialQuest: 'quest:test_gardeners_trial_2' },
      { id: 'rank_3', name: 'Tender', requiredLevel: 18, requiredStanding: 400, trialQuest: 'quest:test_gardeners_trial_3' },
      { id: 'rank_4', name: 'Keeper', requiredLevel: 28, requiredStanding: 900, trialQuest: 'quest:test_gardeners_trial_4' },
      { id: 'rank_5', name: 'Steward', requiredLevel: 40, requiredStanding: 1600, trialQuest: 'quest:test_gardeners_trial_5' },
    ],
    reentry: {
      rankOneFree: true,
      priceKind: 'crops',
      amountsByRank: [0, 300, 1000, 2500, 0],
    },
    ...overrides,
  });
}

describe('guild content definition', () => {
  it('lists the Union and lets visitors discover the other guilds themselves', () => {
    const registry = bootstrapContentRegistry();
    expect([...registry.guilds.values()].map((guild) => [guild.id, guildIsListedToNonMembers(guild)])).toEqual([['guild:farmers', true], ['guild:fighters', false], ['guild:mages', false], ['guild:rangers', false]]);
  });

  it('parses a valid guild definition and defaults listedToNonMembers to false', () => {
    const guild = testGuildFixture();
    expect(guild.id).toBe('guild:test_gardeners');
    expect(guild.attributes).toEqual(['con']);
    expect(guild.ranks).toHaveLength(5);
    expect(guildIsListedToNonMembers(guild)).toBe(false);
    expect(guildDefinitionIssues(guild)).toEqual([]);

    const listed = testGuildFixture({ listedToNonMembers: true });
    expect(guildIsListedToNonMembers(listed)).toBe(true);
  });

  it('rejects malformed guild fields, duplicate attributes, wrong rank count, and missing trial quests', () => {
    const base = testGuildFixture();
    expect(() => parseContentDefinition('guild', { ...base, attributes: [] })).toThrow(/1 or 2 attributes/u);
    expect(() => parseContentDefinition('guild', { ...base, attributes: ['dex', 'dex'] })).toThrow(/distinct/u);
    expect(() => parseContentDefinition('guild', { ...base, attributes: ['str', 'dex', 'con'] })).toThrow(/1 or 2 attributes/u);
    expect(() => parseContentDefinition('guild', { ...base, skillTrack: 'unknown' })).toThrow(/skillTrack/u);
    expect(() => parseContentDefinition('guild', { ...base, ranks: base.ranks.slice(0, 4) })).toThrow(/exactly 5 ranks/u);
    expect(() => parseContentDefinition('guild', {
      ...base,
      ranks: [base.ranks[0], { id: 'rank_2', name: 'Sprout', requiredLevel: 8, requiredStanding: 100 }, ...base.ranks.slice(2)],
    })).toThrow(/trialQuest/u);
    expect(() => parseContentDefinition('guild', {
      ...base,
      reentry: { ...base.reentry, amountsByRank: [0, 100, 200] },
    })).toThrow(/5 amounts/u);
  });

  it('flags semantic issues: decreasing levels/standing, duplicate rank ids or trials, non-increasing reentry amounts', () => {
    const base = testGuildFixture();
    const bad = testGuildFixture({
      ranks: [
        base.ranks[0]!,
        { ...base.ranks[1]!, requiredLevel: 20, requiredStanding: 500 },
        { ...base.ranks[2]!, id: base.ranks[1]!.id, requiredLevel: 10, requiredStanding: 300, trialQuest: base.ranks[1]!.trialQuest! },
        base.ranks[3]!,
        base.ranks[4]!,
      ],
      reentry: {
        rankOneFree: true,
        priceKind: 'crops',
        amountsByRank: [50, 500, 400, 300, 10],
      },
    });
    const issues = guildDefinitionIssues(bad).map(({ path }) => path);
    expect(issues).toEqual(expect.arrayContaining([
      'ranks[2].id',
      'ranks[2].requiredLevel',
      'ranks[2].requiredStanding',
      'ranks[2].trialQuest',
      'reentry.amountsByRank[0]',
      'reentry.amountsByRank[4]',
      'reentry.amountsByRank',
    ]));
  });

  it('validates guild trial quest references and quest guild hooks through validateContentDefinitions', () => {
    const guild = testGuildFixture();
    const trials = [
      trialQuest('quest:test_gardeners_trial_2', guild.id, 'rank_2'),
      trialQuest('quest:test_gardeners_trial_3', guild.id, 'rank_3'),
      trialQuest('quest:test_gardeners_trial_4', guild.id, 'rank_4'),
      trialQuest('quest:test_gardeners_trial_5', guild.id, 'rank_5'),
    ];
    const joinQuest = parseQuestDefinition({
      id: 'quest:test_gardeners_join',
      kind: 'quest',
      schemaVersion: 1,
      title: 'Join Test Gardeners',
      summary: 'Join the test guild.',
      giver: 'npc:marlow',
      offerWhen: [{ noGuild: true }],
      start: 'join',
      stages: [{
        id: 'join',
        title: 'Take the oath',
        goals: [{ id: 'talk', kind: 'talk', label: 'Talk to Marlow', npcs: ['npc:marlow'], count: 1 }],
        lines: [{ id: 'hand_in', to: 'joined', trigger: { kind: 'handIn' } }],
      }],
      endings: [{
        id: 'joined',
        title: 'Joined',
        outcome: 'success',
        effects: [{ kind: 'joinGuild', guild: guild.id }, { kind: 'changeStanding', with: guild.id, amount: 25 }],
      }],
    });
    const pack = [...bootstrapContentDefinitions(), guild, ...trials, joinQuest];
    const report = validateContentDefinitions(pack, { authoredIds: 'all' });
    expect(report.errors.filter(({ definitionId }) => definitionId === guild.id || definitionId?.startsWith('quest:test_gardeners'))).toEqual([]);

    // Unknown guild in a quest effect or condition is rejected.
    const badGuildQuest = parseQuestDefinition({
      ...joinQuest,
      id: 'quest:test_unknown_guild',
      offerWhen: [{ guild: { id: 'guild:does_not_exist' } }],
      endings: [{ id: 'joined', title: 'Joined', outcome: 'success', effects: [{ kind: 'joinGuild', guild: 'guild:does_not_exist' }] }],
    });
    const unknownErrors = validateContentDefinitions([...pack, badGuildQuest], { authoredIds: 'all' })
      .errors.filter(({ definitionId }) => definitionId === badGuildQuest.id);
    expect(unknownErrors.length).toBeGreaterThanOrEqual(2);

    // Granting a rank without its trial quest is rejected.
    const noTrialQuest = parseQuestDefinition({
      ...joinQuest,
      id: 'quest:test_skip_trial',
      offerWhen: [{ guild: { id: guild.id, membership: 'member' } }],
      endings: [{ id: 'joined', title: 'Promoted', outcome: 'success', effects: [{ kind: 'setGuildRank', guild: guild.id, rank: 'rank_2' }] }],
    });
    const noTrialErrors = validateContentDefinitions([...pack, noTrialQuest], { authoredIds: 'all' })
      .errors.filter(({ definitionId }) => definitionId === noTrialQuest.id);
    expect(noTrialErrors.some(({ message }) => message.includes('without its trial quest'))).toBe(true);
  });
});
