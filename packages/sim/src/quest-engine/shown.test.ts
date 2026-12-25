import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from '../content/bootstrap-registry.js';
import { questCheckWorld, questDefinitionIssues } from '../content/quest-check.js';
import { parseQuestDefinition, type QuestContentDefinition } from '../content/quest-definition.js';
import { openQuest, sealQuest, sealQuestRows } from '../content/quest-letters.js';
import { questTellingNames } from '../content/quest-open-names.js';
import { isQuestFigure, isQuestOwnNpcId, questOwnNpcId } from '../content/quest-shown.js';
import { checkQuestGraph } from './check.js';
import { questGraphFromContent } from './content.js';
import type { QuestRun } from './engine.js';
import { questPersonNow, questShownAnswers, questShownAs, questShownAtAll, questShownNow, questShownWhile, questShowsAnything } from './shown.js';
import { awayErrand, ownCrate, ownErrand, ownHelper, ownPost } from './shown.fixture.js';

const NONE = () => undefined, quest = parseQuestDefinition(ownErrand), content = new Map(bootstrapContentDefinitions().map((entry) => [entry.id as string, entry]));
const graphOf = (written: QuestContentDefinition) => questGraphFromContent(written, () => 1n), graph = graphOf(quest);
const run = (more: Partial<QuestRun> = {}): QuestRun => ({ questId: 'own_errand', run: 1, startedTick: 1n, stage: 'find', enteredTick: 1n, goals: {}, watch: {}, road: [], ...more });
const met = run({ stage: 'meet', road: ['seen'] }), over = run({ stage: 'meet', road: ['seen', 'done'], ending: 'over' });
const names = (at: QuestRun | null) => questShownNow(graph, at, NONE).filter(isQuestFigure).map(({ id, tileX }) => `${id} ${tileX}`);
const changed = (change: (written: typeof ownErrand) => void) => { const copy = structuredClone(ownErrand); change(copy); return parseQuestDefinition(copy); };
const problems = (written: QuestContentDefinition) => questDefinitionIssues(written, content).map(({ message }) => message);

describe('people and things only the player of a quest sees', () => {
  it('stand there for a stage, until the quest is over, or for good', () => {
    expect(names(null)).toEqual([]);
    expect(names(run())).toEqual(['crate 10', 'post 11']);
    // The crate was shown again somewhere else, so it has moved.
    expect(names(met)).toEqual(['crate 14', 'helper 12', 'mark 13']);
    expect(names(over)).toEqual(['mark 13']);
  });

  it('have a number like everybody else, which talks and goals use too', () => {
    expect(new Set([ownCrate, ownPost, ownHelper, questOwnNpcId('another', 'crate')]).size).toBe(4);
    expect([ownCrate, ownPost, ownHelper].every(isQuestOwnNpcId)).toBe(true); expect(isQuestOwnNpcId(12_345n)).toBe(false);
    expect(graph.stages[0]!.talks![0]!.npcId).toBe(ownCrate); expect(graph.stages[1]!.goals[0]).toMatchObject({ kind: 'give', npcIds: [ownHelper] });
    expect(questShownAs(graph, questShownNow(graph, met, NONE), ownHelper)?.name).toBe('Sample Helper'); expect(questShownAs(graph, questShownNow(graph, run(), NONE), ownHelper)).toBeUndefined();
  });

  it('are not missed by a check of the drawing alone, as the Studio makes it, while somebody who is nowhere is', () => {
    const world = questCheckWorld(content);
    expect(world.has!('npc', ownCrate.toString())).toBe(true); expect(world.has!('npc', '999999999')).toBe(false);
    expect(checkQuestGraph(graph, world).filter(({ code }) => code === 'missing_reference')).toEqual([]);
  });

  it('answer the key when they have something to say', () => {
    const of = (at: QuestRun) => questShownNow(graph, at, NONE).filter(isQuestFigure).filter((entry) => questShownAnswers(graph, at, entry)).map(({ id }) => id);
    expect(of(run())).toEqual(['crate']); expect(of(met)).toEqual(['helper']); expect(of(over)).toEqual([]);
  });

  it('travel sealed: not who they are, where they stand or how they look', () => {
    const { quest: sealed, letters } = sealQuest(quest)!, words = (seal: string) => seal === letters.seal ? letters.words : undefined, json = JSON.stringify(sealed);
    expect(sealed.stages.every(({ shows }) => typeof shows === 'string')).toBe(true); expect(json).not.toMatch(/Sample Helper|tileX|item:stone|outfit/u);
    expect(parseQuestDefinition(json)).toEqual(sealed); expect(openQuest(sealed, words)).toEqual(quest);
    const closed = graphOf(sealed);
    expect(questShowsAnything(closed)).toBe(true); expect(questShownNow(closed, met, NONE)).toEqual([]);
    expect(questShownNow(closed, met, words)).toEqual(questShownNow(graph, met, NONE)); expect(questShownAtAll(closed, words)).toHaveLength(5);
  });

  it('are checked before they are sealed, and a quest that is wrong stays open so that the check can name it', () => {
    expect(problems(quest)).toEqual([]);
    const lost = changed(({ stages }) => { stages[1]!.talks[0]!.npc = 'own:nobody'; });
    expect(problems(lost)).toContain('nobody called own:nobody is shown in this stage');
    const rows = (written: QuestContentDefinition) => sealQuestRows([{ kind: 'quest', json: JSON.stringify(written) }], NONE);
    expect(rows(lost).letters).toEqual([]); expect(rows(quest).letters).toHaveLength(1);
    expect(problems(sealQuest(quest)!.quest)).toEqual([]);
    expect(problems(changed(({ stages }) => { stages[1]!.goals[0]!.npcs = ['own:crate']; }))).toContain('A sample crate needs a greeting, so that something can be given to them');
    expect(problems(changed(({ stages }) => { stages[0]!.shows[1]!.id = 'crate'; }))).toContain('crate stands twice in the same stage');
    expect(problems(changed(({ stages }) => { stages[0]!.shows[1]!.spaceId = 98_765; }))).toContain('space id does not resolve: 98765');
    expect(problems(changed(({ stages }) => { stages[0]!.shows[1]!.tileX = 9_999_999; }))).toContain('A sample post must stand inside the space');
    expect(problems(changed(({ stages }) => { stages[0]!.shows[1]!.look!.item = 'item:not_there'; }))).toContain('item reference does not resolve: item:not_there');
    // Somebody nobody else sees cannot offer the quest to anybody.
    expect(problems(parseQuestDefinition({ ...ownErrand, offer: { ...ownErrand.stages[0]!.talks[0]!, id: 'offer' } }))).toContain('only somebody whom everybody sees can offer a quest');
  });

  it('are named when their inner name tells what is kept back', () => {
    expect(questTellingNames(quest)).toContain('helper');
    const quiet = JSON.parse(JSON.stringify(ownErrand).replaceAll('own:helper', 'own:second').replace('"id":"helper"', '"id":"second"')) as typeof ownErrand;
    expect(questTellingNames(parseQuestDefinition(quiet))).not.toContain('second');
  });
});

describe('the world after it, for one player', () => {
  const away = parseQuestDefinition(awayErrand), awayGraph = graphOf(away), keeper = 'npc:willow_furnisher', reader = 'npc:willow_resident_reader';
  const at = (more: Partial<QuestRun>): QuestRun => ({ ...run(), questId: 'away_errand', stage: 'ask', ...more });
  const looks = at({ stage: 'look', road: ['asked'] }), done = at({ stage: 'look', road: ['asked', 'looked'], ending: 'over' });
  const person = (npc: `npc:${string}`, now: QuestRun) => { const { gone, greeting, standIn } = questPersonNow(npc, questShownNow(awayGraph, now, NONE)); return [gone, greeting, standIn?.name]; };
  const written = (change: (errand: typeof awayErrand) => void) => { const copy = structuredClone(awayErrand); change(copy); return problems(parseQuestDefinition(copy)); };

  it('has somebody gone and somebody else in their place, for good, and first words for as long as the quest lasts', () => {
    expect(person(keeper, at({}))).toEqual([false, undefined, undefined]); expect(person(reader, at({}))).toEqual([false, 'Sample: have you heard?', undefined]);
    for (const now of [looks, done]) expect(person(keeper, now)).toEqual([true, 'Sample: I keep the shop now.', 'Sample Helper']);
    expect(person(reader, looks)[1]).toBe('Sample: have you heard?'); expect(person(reader, done)).toEqual([false, undefined, undefined]);
    expect(questShownNow(awayGraph, done, NONE).map(({ kind }) => kind)).toEqual(['npc', 'person', 'object']);
  });

  it('lets a talk go on with whoever began it', () => {
    expect(questPersonNow(keeper, questShownWhile(awayGraph, looks, 'ask', NONE)).gone).toBe(false); expect(questPersonNow(keeper, questShownWhile(awayGraph, looks, 'look', NONE)).gone).toBe(true);
    expect(questShownWhile(awayGraph, at({}), 'look', NONE)).toEqual([]);
  });

  it('is gone when one of many quests says so, and comes back under the same name', () => {
    expect(questPersonNow(keeper, [{ id: 'a', kind: 'npc', npc: keeper, gone: true }, { id: 'b', kind: 'npc', npc: keeper, greeting: 'Sample' }])).toMatchObject({ gone: true, greeting: undefined });
    const back = graphOf(parseQuestDefinition({ ...awayErrand, stages: awayErrand.stages.map((stage) => stage.id === 'ask' ? stage : { ...stage, shows: [...stage.shows, { id: 'other', kind: 'npc', npc: reader, until: 'quest' }] }) }));
    expect(questPersonNow(reader, questShownNow(back, looks, NONE))).toEqual({ gone: false, greeting: undefined, standIn: undefined });
  });

  it('travels sealed: not who is gone, nor what they say', () => {
    const json = JSON.stringify(sealQuest(away)!.quest);
    expect(json).not.toMatch(/standsFor|gone|Helper|street_lamp|have you heard/u);
  });

  it('leaves nobody without a shop, and sends nobody to somebody who is gone', () => {
    expect(problems(away)).toEqual([]);
    const without = written(({ stages }) => { stages[1]!.shows.splice(1, 1); });
    expect(without.filter((message) => message.endsWith('keeps a shop and is gone when the quest is over: somebody has to stand in for them for good'))).toHaveLength(1);
    expect(without.filter((message) => message.endsWith('can be gone in this stage'))).toHaveLength(2);
    // Somebody who stays only for the quest leaves the shop empty after it.
    expect(written(({ stages }) => { stages[1]!.shows[1]!['until'] = 'quest'; }).filter((message) => message.includes('for good'))).toHaveLength(1);
    // Away for the quest only, and nobody asks for them: that is a story.
    expect(written(({ stages }) => { stages[0]!.shows.push({ id: 'cook', kind: 'npc', npc: 'npc:willow_cook', gone: true, until: 'quest' }); })).toEqual([]);
  });

  it('refuses what could not be played', () => {
    const says = (entry: Record<string, unknown>) => written(({ stages }) => { stages[0]!.shows.push({ id: 'new', ...entry }); });
    expect(says({ kind: 'npc', npc: 'npc:not_there', gone: true })).toContain('npc reference does not resolve: npc:not_there');
    expect(says({ kind: 'npc', npc: reader, gone: true, greeting: 'Sample' }).join()).toContain('is gone and cannot say anything');
    expect(says({ kind: 'npc', npc: 'npc:willow_cook' }).join()).toContain('is as everybody sees them');
    expect(says({ kind: 'object', object: 'object:not_there', spaceId: 0, tileX: 1, tileY: 1, look: { object: 'object:willow_street_lamp' } })).toContain('object reference does not resolve: object:not_there');
    expect(written(({ stages }) => { delete stages[1]!.shows[1]!['greeting']; }).join()).toContain('Sample Helper needs a greeting');
    expect(written(({ stages }) => { stages[1]!.talks[0]!.npc = 'own:helper'; }).join()).toContain('write this talk for npc:willow_furnisher');
    expect(written(({ stages }) => { delete stages[1]!.shows[0]!['gone']; }).join()).toContain('is never gone, so nobody can stand in for them');
    expect(() => parseQuestDefinition({ ...awayErrand, stages: awayErrand.stages.map((stage) => ({ ...stage, shows: [{ id: 'x', kind: 'object', object: 'object:willow_street_lamp', spaceId: 0, tileX: 1, tileY: 1, look: { item: 'item:wood' } }] })) })).toThrow(/expected an object/u);
  });
});
