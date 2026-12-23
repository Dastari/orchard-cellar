import { describe, expect, it } from 'vitest';
import { checkQuestGraph, questGraphPasses, questRoads, type QuestCheckWorld } from './check.js';
import { missingPage } from './missing-page.fixture.js';
import type { QuestGraph, QuestLine, QuestStage } from './model.js';

const goal = { id: 'g', kind: 'action', label: 'Do it', actionKind: 'did', count: 1 } as const;
const go = (id: string, to: string, more: Partial<QuestLine> = {}): QuestLine => ({ id, to, trigger: { kind: 'done' }, ...more });
const stage = (id: string, lines: readonly QuestLine[], more: Partial<QuestStage> = {}): QuestStage => ({ id, title: id, goals: [goal], lines, ...more });
const quest = (stages: readonly QuestStage[], more: Partial<QuestGraph> = {}): QuestGraph => ({ id: 'q', title: 'Q', summary: 'Q', giverNpcId: 1n, start: stages[0]?.id ?? 'a', stages, endings: [{ id: 'end', title: 'End', outcome: 'success' }], ...more });
const codes = (graph: QuestGraph, world?: QuestCheckWorld) => checkQuestGraph(graph, world).map(({ code, at, line }) => [code, line ?? at].filter(Boolean).join(' '));

describe('checking a quest before it goes live', () => {
  it('has nothing to say about a good one', () => { expect(checkQuestGraph(missingPage)).toEqual([]); expect(questGraphPasses([])).toBe(true); });
  it('names a stage without a way on', () => expect(codes(quest([stage('a', [go('x', 'b')]), stage('b', [])]))).toEqual(expect.arrayContaining(['dead_end b'])));
  it('names a circle that never ends', () => expect(codes(quest([stage('a', [go('x', 'b'), go('y', 'end', { conditions: [{ season: 'winter' }] })]), stage('b', [go('z', 'c')]), stage('c', [go('w', 'b')])]))).toEqual(expect.arrayContaining(['no_way_out b', 'no_way_out c'])));
  it('names what nobody can reach', () => expect(codes(quest([stage('a', [go('x', 'end')]), stage('lost', [go('y', 'end')])]))).toEqual(['unreachable lost']));
  it('names lines that lead nowhere and a start that is not there', () => { expect(codes(quest([stage('a', [go('x', 'gone')])]))).toEqual(expect.arrayContaining(['missing_target x', 'unreachable end', 'no_way_out a'])); expect(codes(quest([stage('a', [go('x', 'end')])], { start: 'z' }))).toEqual(['missing_start']); });
  it('names a stage where some players stay', () => {
    const conditions = [{ season: 'winter' }] as const;
    const stuck = checkQuestGraph(quest([stage('a', [go('x', 'end', { conditions })])]));
    expect(stuck.map(({ code, severity }) => [code, severity])).toEqual([['may_stick', 'warning']]);
    expect(questGraphPasses(stuck)).toBe(true);
    expect(codes(quest([stage('a', [go('x', 'end', { conditions }), go('y', 'end', { conditions: [{ not: conditions[0] }] })])]))).toEqual([]);
    expect(codes(quest([stage('a', [go('x', 'end', { conditions }), go('y', 'end')])]))).toEqual([]);
  });
  it('names a line that is never tried', () => expect(codes(quest([stage('a', [go('x', 'end'), go('y', 'end', { conditions: [{ season: 'winter' }] })])]))).toEqual(['never_tried y']));
  it('names a circle that turns by itself', () => {
    const turning = quest([stage('a', [go('x', 'b')], { goals: [] }), stage('b', [go('y', 'a', { trigger: { kind: 'when' } }), go('z', 'end', { trigger: { kind: 'choice', choiceId: 'out' } })])]);
    expect(codes(turning)).toEqual(['endless_loop a', 'endless_loop b']);
  });
  it('names clocks that do not fit', () => {
    expect(codes(quest([stage('a', [go('x', 'end')], { clockTicks: 5 })]))).toEqual(['bad_clock a']);
    expect(codes(quest([stage('a', [go('x', 'end'), go('late', 'end', { trigger: { kind: 'timeout' } })])]))).toEqual(['bad_clock late']);
    expect(codes(quest([stage('a', [go('x', 'end'), go('late', 'end', { trigger: { kind: 'timeout' } })], { clockTicks: 0 })]))).toEqual(['bad_clock a']);
  });
  it('names goals nobody can do', () => {
    const items = [{ itemKind: 'dragon_egg', count: 1 }], collect = { id: 'c', kind: 'collect', label: 'Egg', items } as const;
    expect(codes(quest([stage('a', [go('x', 'end')], { need: 3 })]))).toEqual(['impossible_goal a']);
    expect(codes(quest([stage('a', [go('x', 'end')])]), { countable: () => false })).toEqual(['impossible_goal a']);
    expect(codes(quest([stage('a', [go('x', 'end')], { goals: [collect] })]), { obtainable: () => false })).toEqual(['impossible_goal a']);
    expect(codes(quest([stage('a', [go('x', 'end')], { goals: [{ ...goal, count: 0 }] })]))).toEqual(['invalid_goal a']);
  });
  it('names people, things and spells that are missing, wherever they are asked for', () => {
    const effects = [{ kind: 'learnSpell', spellId: 'spell:gone' }, { kind: 'joinGuild', guildId: 'guild:gone' }, { kind: 'learnRecipe', recipeId: 'recipe:gone' }] as const, conditions = [{ anyOf: [{ not: { wears: 'robe' } }, { inPlace: 'place:gone' }, { skillRank: { skillId: 's', atLeast: 1 } }] }] as const;
    const seen: string[] = [], graph = quest([stage('a', [go('x', 'end', { effects }), go('y', 'end', { conditions })], { goals: [{ id: 't', kind: 'talk', label: 'Ask', npcIds: [9n], count: 1 }] })]);
    const issues = checkQuestGraph(graph, { has: (kind, id) => { seen.push(`${kind} ${id}`); return false; } }).filter(({ code }) => code === 'missing_reference');
    expect(new Set(seen)).toEqual(new Set(['npc 9', 'spell spell:gone', 'guild guild:gone', 'recipe recipe:gone', 'item robe', 'place place:gone', 'skill s'])); expect(issues).toHaveLength(7);
  });
  it('compares the answers with the talk, and the memories with what is written', () => {
    expect(codes(missingPage, { offeredChoices: new Set(['tell', 'keep_silent']) })).toEqual([]);
    expect(codes(missingPage, { offeredChoices: new Set(['tell', 'bribe']) })).toEqual(['choice_not_offered silent', 'choice_unknown']);
    const asks = quest([stage('a', [go('x', 'end'), go('y', 'end', { trigger: { kind: 'when' }, conditions: [{ memory: { key: 'told' } }] })])]);
    expect(codes(asks, { writtenMemories: new Set() })).toEqual(['memory_never_written y']); expect(codes(asks, { writtenMemories: new Set(['told']) })).toEqual([]);
  });
  it('names endings and ranks that do not exist', () => {
    const conditions = [{ allOf: [{ questEnding: { questId: 'other', endingId: 'x' } }, { guild: { id: 'guild:mages', rankAtLeast: 'king' } }] }] as const;
    expect(codes(quest([stage('a', [go('w', 'end', { conditions }), go('x', 'end', { effects: [{ kind: 'setGuildRank', guildId: 'guild:mages', rank: 'king' }] })])]), { has: () => true, questEnding: () => false, guildRank: () => false })).toEqual(['missing_reference w', 'missing_reference w', 'missing_reference x']);
  });
  it('keeps names apart, sizes small and rewards real', () => {
    const many = Array.from({ length: 9 }, (_, i) => go(`l${i}`, 'end', { conditions: [{ season: String(i) }] }));
    expect(codes(quest([stage('a', many)]))).toContain('too_many a');
    expect(codes(quest([stage('a', [go('x', 'b')]), stage('b', [go('x', 'end')])]))).toEqual(['duplicate_id x']);
    expect(codes(quest([stage('a', [go('x', 'end')], { goals: [goal, goal] })]))).toEqual(['duplicate_id a']);
    expect(codes(quest([stage('a', [go('x', 'end')]), stage('end', [go('y', 'end')])]))).toContain('duplicate_id end');
    expect(codes(quest([stage('a', [go('x', 'end')])], { endings: [{ id: 'end', title: 'End', outcome: 'success', chooseOne: [{ id: 'one', label: 'One', reward: { bronze: 0n, experience: [], items: [] } }] }] }))).toEqual(['invalid_reward end']);
    expect(codes(quest([stage('a', [go('x', 'end')])], { endings: [{ id: 'end', title: 'End', outcome: 'failure' }] }))).toEqual(['no_good_ending']);
    expect(codes(quest([stage('a', [go('x', 'end', { effects: Array.from({ length: 65 }, () => ({ kind: 'remember', key: 'k', value: true }) as const) })])]))).toEqual(['too_many x']);
  });
});

describe('walking every road', () => {
  it('finds both endings and the second tries of the mage quest', () => {
    const { roads, complete } = questRoads(missingPage);
    expect(complete).toBe(true);
    expect(new Set(roads.map(({ ending }) => ending))).toEqual(new Set(['seal', 'open_page', undefined]));
    expect(roads.filter(({ ending }) => ending === 'seal').map(({ lines }) => lines)).toContainEqual(['asked', 'tamsin_comes', 'told', 'marks_found', 'closed']);
  });
  it('shows where a road stops, and gives up in time', () => {
    expect(questRoads(quest([stage('a', [go('x', 'end'), go('y', 'b')]), stage('b', [])])).roads).toEqual([{ lines: ['x'], stages: ['a'], ending: 'end' }, { lines: ['y'], stages: ['a', 'b'] }]);
    const web = Array.from({ length: 12 }, (_, i) => stage(`s${i}`, Array.from({ length: 8 }, (_, j) => go(`${i}-${j}`, `s${(i + j + 1) % 12}`))));
    const result = questRoads(quest(web), 50); expect(result.complete).toBe(false); expect(result.roads).toHaveLength(50);
  });
});
