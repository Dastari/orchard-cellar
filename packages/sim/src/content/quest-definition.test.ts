import { describe, expect, it } from 'vitest';
import { checkQuestGraph } from '../quest-engine/check.js';
import { questGraphFromContent } from '../quest-engine/content.js';
import { questFitsOneList } from '../quest-engine/flat.js';
import { missingPage } from '../quest-engine/missing-page.fixture.js';
import { bootstrapContentDefinitions } from './bootstrap-registry.js';
import { parseQuestDefinition, questContentRewards, questRewardItems, type QuestConditionContent, type QuestEffectContent } from './quest-definition.js';
import { validateContentDefinitions } from './validate.js';

const people: Readonly<Record<string, bigint>> = { 'npc:archmage': 70n, 'npc:hob': 71n, 'npc:maelis': 72n, 'npc:iona': 73n };
const reward = { bronze: 1200, experience: [], items: [{ item: 'item:attuned_crystal', count: 2 }] };
const silent = (value: string) => [{ kind: 'remember', key: 'mages.missing_page', value }];
const talk = (id: string) => ({ id, kind: 'talk', label: `Ask ${id}`, npcs: [`npc:${id}`], count: 1 });
const did = (id: string, actionKind: string, count = 1) => ({ id, kind: 'action', label: id, actionKind, count });
const mages = { kind: 'changeStanding', with: 'guild:mages', amount: 30 };
/** The fifth quest of the mages the way a writer puts it down. */
const page = {
  id: 'quest:mages_missing_page', kind: 'quest', schemaVersion: 1, title: 'The Missing Page', summary: 'A page is gone from the locked shelf.', giver: 'npc:archmage', start: 'ask',
  stages: [
    { id: 'ask', title: 'Ask around', goals: [talk('hob'), talk('maelis'), talk('iona')], lines: [{ id: 'asked', to: 'wait', trigger: { kind: 'done' } }] },
    { id: 'wait', title: 'Wait in the library', goals: [{ id: 'reading_room', kind: 'location', label: 'Be in the reading room', spaceId: 9, x: 0, y: 0, radiusFixed: 512 }, { id: 'night', kind: 'condition', label: 'Between 22:00 and 4:00', when: { timeOfDay: { fromMinute: 1320, toMinute: 240 } } }], lines: [{ id: 'tamsin_comes', to: 'tamsin', trigger: { kind: 'done' } }] },
    { id: 'tamsin', title: 'Tamsin has the page', goals: [], lines: [{ id: 'told', to: 'marks', trigger: { kind: 'choice', choice: 'tell' }, effects: silent('told') }, { id: 'silent', to: 'hold', trigger: { kind: 'choice', choice: 'keep_silent' }, effects: silent('silent') }] },
    { id: 'marks', title: 'Tamsin has fled', goals: [did('marks', 'mages_mark_found', 3)], lines: [{ id: 'marks_found', to: 'close', trigger: { kind: 'done' } }] },
    { id: 'close', title: 'Close the circle', clockTicks: 3600, goals: [did('circle', 'mages_circle_closed')], lines: [{ id: 'closed', to: 'seal', trigger: { kind: 'done' } }, { id: 'too_late', to: 'breaks', trigger: { kind: 'timeout' } }] },
    { id: 'hold', title: 'Hold the circle', clockTicks: 6000, goals: [did('hold', 'mages_circle_held'), { ...did('unseen', 'mages_unseen'), optional: true }], lines: [{ id: 'held', to: 'open_page', trigger: { kind: 'handIn' } }, { id: 'dawn', to: 'breaks', trigger: { kind: 'timeout' } }] },
    { id: 'breaks', title: 'The Circle Breaks', goals: [], lines: [{ id: 'next_night', to: 'wait', trigger: { kind: 'when' } }] },
  ],
  endings: [
    { id: 'seal', title: 'The Seal', outcome: 'success', reward, effects: [mages] },
    { id: 'open_page', title: 'The Open Page', outcome: 'success', reward, chooseOne: [{ id: 'staff', label: 'Claw Staff', reward: { bronze: 0, experience: [], items: [{ item: 'item:claw_staff', count: 1 }] } }, { id: 'scrolls', label: '3 Wisp scrolls', reward: { bronze: 0, experience: [], items: [{ item: 'item:wisp_scroll', count: 3 }] } }], effects: [mages, { kind: 'changeStanding', with: 'npc:tamsin', amount: 40 }] },
  ],
};
const simple = (more: object = {}, stage: object = {}) => ({
  id: 'quest:q', kind: 'quest', schemaVersion: 1, title: 'Q', summary: 'S', giver: 'npc:marlow', start: 'a',
  stages: [{ id: 'a', goals: [{ id: 'g', kind: 'talk', label: 'Talk', npcs: ['npc:marlow'], count: 1 }], lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' } }], ...stage }],
  endings: [{ id: 'end', outcome: 'success' }], ...more,
});

describe('a quest as it is written', () => {
  it('reads a quest with branches into the drawing the engine plays', () => {
    const quest = parseQuestDefinition(page);
    expect(quest).toEqual(page); expect(parseQuestDefinition(JSON.stringify(page))).toEqual(page);
    expect(questGraphFromContent(quest, (id) => people[id]!)).toEqual(missingPage);
    expect(questFitsOneList(missingPage)).toBe(false);
    expect(questContentRewards(quest)).toHaveLength(4); expect(questRewardItems(quest)).toEqual(['item:attuned_crystal', 'item:attuned_crystal', 'item:claw_staff', 'item:wisp_scroll']);
  });

  it('keeps every kind of question and of consequence, and names things the way the engine does', () => {
    const conditions: QuestConditionContent[] = [
      { allOf: [{ anyOf: [{ not: { season: 'winter' } }] }] }, { memory: { key: 'm', equals: false } }, { questState: { quest: 'quest:other', state: 'active' } }, { questEnding: { quest: 'quest:other', ending: 'x' } },
      { guild: { id: 'guild:mages', membership: 'left', rankAtLeast: 'adept', timesLeftAtLeast: 1, timesLeftAtMost: 2 } }, { standing: { with: 'guild:mages', atLeast: -5, atMost: 5 } }, { knowsSpell: 'spell:firebolt' }, { knowsRecipe: 'recipe:bread' },
      { wears: 'item:robe' }, { hasItem: { item: 'item:wood', count: 2 } }, { bronzeAtLeast: 5 }, { skillRank: { skill: 'magic', atLeast: 8 } }, { statisticAtLeast: { kind: 'fish_caught', subject: 'raw_fish', value: 3 } }, { timeOfDay: { fromMinute: 0, toMinute: 9 } },
      { weather: 'rain' }, { moon: 'full' }, { partySizeAtLeast: 2 }, { inPlace: 'place:tower' },
    ];
    const effects: QuestEffectContent[] = [
      { kind: 'giveItems', items: [{ item: 'item:wood', count: 1 }] }, { kind: 'placeSurfaceItem', goal: 'g', surfaceId: '7', slot: 0, item: 'item:wood' }, { kind: 'reward', reward: { bronze: 1, experience: [{ skill: 'farming', amount: 2 }], items: [], homesteadSizeTier: 1 } },
      { kind: 'remember', key: 'm', value: 3 }, { kind: 'joinGuild', guild: 'guild:mages' }, { kind: 'setGuildRank', guild: 'guild:mages', rank: 'adept' }, { kind: 'learnSpell', spell: 'spell:firebolt' }, { kind: 'learnRecipe', recipe: 'recipe:bread' }, { kind: 'say', body: 'Hm.', tone: 'thought', durationTicks: 5 },
    ];
    const goals = [{ id: 'd', kind: 'days', label: 'Serve', counter: { statisticKind: 'fish_caught', subjectKind: '' }, perDay: 2, days: 3, hidden: true, sticky: true, optional: false }];
    const source = simple({ offerWhen: conditions, repeat: { kind: 'afterTicks', ticks: 9 }, prerequisites: ['quest:other'], onStart: effects }, { goals, need: 1, ordered: true, onEnter: effects, moments: [{ id: 'm', event: 'water_crop', subjectKind: 'c', effects }] });
    const quest = parseQuestDefinition(source), graph = questGraphFromContent(quest, () => 1n);
    expect(quest).toEqual(source);
    expect(graph.offerWhen).toEqual(expect.arrayContaining([{ questState: { questId: 'other', state: 'active' } }, { questEnding: { questId: 'other', endingId: 'x' } }, { wears: 'robe' }, { hasItem: { itemKind: 'wood', count: 2 } }, { skillRank: { skillId: 'magic', atLeast: 8 } }]));
    expect(graph.onStart).toEqual(expect.arrayContaining([{ kind: 'placeSurfaceItem', goalId: 'g', surfaceId: 7n, slot: 0, itemKind: 'wood' }, { kind: 'reward', reward: { bronze: 1n, experience: [{ track: 'farming', amount: 2n }], items: [], homesteadSizeTier: 1 } }, { kind: 'learnSpell', spellId: 'spell:firebolt' }, { kind: 'setGuildRank', guildId: 'guild:mages', rank: 'adept' }]));
    expect(graph.stages[0]).toMatchObject({ title: 'Q', text: 'S', need: 1, ordered: true, goals: [goals[0]] });
  });

  it('sends a player to a named place, wherever that place is now', () => {
    const go = { id: 'go', kind: 'location', label: 'Go to the bridge', place: 'place:bridge' }, quest = parseQuestDefinition(simple({}, { goals: [go] })), area = { spaceId: 0, x: 5, y: 6, radiusFixed: 7 };
    expect(quest).toEqual(simple({}, { goals: [go] }));
    expect(questGraphFromContent(quest, () => 1n, (id) => id === 'place:bridge' ? area : undefined).stages[0]!.goals).toEqual([{ id: 'go', kind: 'location', label: 'Go to the bridge', ...area }]);
    expect(() => parseQuestDefinition(simple({}, { goals: [{ ...go, x: 5 }] }))).toThrow('$.stages[0].goals[0].x: is not known here');
    const errors = (place: string) => validateContentDefinitions([...bootstrapContentDefinitions(), parseQuestDefinition(simple({ offerWhen: [{ inPlace: place }] }, { goals: [{ ...go, place }] }))], { authoredIds: 'all' }).errors.filter(({ definitionId }) => definitionId === 'quest:q').map(({ code, path }) => [code, path]);
    expect(errors('place:bob_farm')).toEqual([]);
    expect(errors('place:bridge')).toEqual(expect.arrayContaining([['unresolved_reference', 'stages[0].goals[0].place']]));
  });

  it('refuses what it does not know instead of losing it', () => {
    expect(() => parseQuestDefinition(simple({ rewards: { bronze: 5 } }))).toThrow('$.rewards: is not known here');
    expect(() => parseQuestDefinition(simple({}, { lines: [{ id: 'l', to: 'end', trigger: { kind: 'handIn' }, condition: [] }] }))).toThrow('$.stages[0].lines[0].condition');
    expect(() => parseQuestDefinition(simple({}, { goals: [{ id: 'g', kind: 'fly', label: 'Fly' }] }))).toThrow('unknown quest goal fly');
    expect(() => parseQuestDefinition(simple({ onStart: [{ kind: 'explode' }] }))).toThrow('unknown quest effect explode');
    expect(() => parseQuestDefinition(simple({ offerWhen: [{ season: 'winter', moon: 'full' }] }))).toThrow('expected one condition');
    expect(() => parseQuestDefinition(simple({ giver: 'marlow' }))).toThrow('$.giver: expected npc: slug');
    expect(() => parseQuestDefinition(simple({ endings: [{ id: 'end', outcome: 'maybe' }] }))).toThrow('expected success, failure, open');
  });

  it('is checked with the rest of the content before it goes live', () => {
    const issues = (quest: object) => validateContentDefinitions([...bootstrapContentDefinitions(), parseQuestDefinition(quest)], { authoredIds: 'all' });
    const errors = (quest: object) => issues(quest).errors.map(({ code, path }) => [code, path]);
    expect(errors(simple())).toEqual([]);
    expect(errors(simple({ giver: 'npc:nobody' }))).toEqual(expect.arrayContaining([['unresolved_reference', 'giver']]));
    expect(errors(simple({}, { lines: [{ id: 'l', to: 'gone', trigger: { kind: 'handIn' } }] }))).toEqual(expect.arrayContaining([['invalid_quest', 'stages[0].lines[0]'], ['invalid_quest', 'endings[0]']]));
    expect(errors(simple({}, { goals: [{ id: 'g', kind: 'statistic', label: 'Fly', statisticKind: 'miles_flown', subjectKind: '', count: 1 }] }))).toEqual([['invalid_quest', 'stages[0].goals[0]']]);
    expect(errors(simple({}, { goals: [did('g', 'nobody_does_this')] }))).toEqual([['invalid_quest', 'stages[0].goals[0]']]);
    expect(errors(simple({}, { goals: [did('g', 'hearth_ash_shore_cleared')] }))).toEqual([]);
    expect(errors(simple({ prerequisites: ['quest:gone'] }))).toEqual([['unresolved_reference', 'prerequisites[0]']]);
    // Until the world keeps stages it must not be given any.
    expect(issues(page).errors).toContainEqual(expect.objectContaining({ code: 'invalid_quest', message: expect.stringContaining('cannot play this yet') as string }));
    expect(checkQuestGraph(missingPage)).toEqual([]);
  });
});
