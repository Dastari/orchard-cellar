import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions } from '../content/bootstrap-registry.js';
import { questDefinitionIssues } from '../content/quest-check.js';
import { parseQuestDefinition, type QuestContentDefinition } from '../content/quest-definition.js';
import { openQuest, sealQuest, sealQuestRows } from '../content/quest-letters.js';
import { questTellingNames } from '../content/quest-open-names.js';
import { isQuestOwnNpcId, questOwnNpcId } from '../content/quest-shown.js';
import { questGraphFromContent } from './content.js';
import type { QuestRun } from './engine.js';
import { questShownAnswers, questShownAs, questShownAtAll, questShownNow, questShowsAnything } from './shown.js';
import { ownCrate, ownErrand, ownHelper, ownPost } from './shown.fixture.js';

const NONE = () => undefined, quest = parseQuestDefinition(ownErrand), content = new Map(bootstrapContentDefinitions().map((entry) => [entry.id as string, entry]));
const graphOf = (written: QuestContentDefinition) => questGraphFromContent(written, () => 1n), graph = graphOf(quest);
const run = (more: Partial<QuestRun> = {}): QuestRun => ({ questId: 'own_errand', run: 1, startedTick: 1n, stage: 'find', enteredTick: 1n, goals: {}, watch: {}, road: [], ...more });
const met = run({ stage: 'meet', road: ['seen'] }), over = run({ stage: 'meet', road: ['seen', 'done'], ending: 'over' });
const names = (at: QuestRun | null) => questShownNow(graph, at, NONE).map(({ id, tileX }) => `${id} ${tileX}`);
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

  it('answer the key when they have something to say', () => {
    const of = (at: QuestRun) => questShownNow(graph, at, NONE).filter((entry) => questShownAnswers(graph, at, entry)).map(({ id }) => id);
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
