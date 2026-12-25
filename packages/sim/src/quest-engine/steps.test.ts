import { describe, expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseContentDefinition } from '../content/definitions.js';
import { questDefinitionIssues } from '../content/quest-check.js';
import { parseQuestDefinition } from '../content/quest-definition.js';
import { QUEST_OWN_COUNTER, questGraph } from '../quests.js';
import { questRoads } from './check.js';
import { refreshQuest, startQuest } from './engine.js';
import { questStage } from './model.js';
import { playQuestRoad, QuestPlayer } from './play.js';
import { keepsStanding, questWorkAt, sideStandingAfter } from './steps.js';
import { mendCart, sampleCart, STEP_SAMPLES, takeUnseen, twoSides } from './steps.fixture.js';

const registry = bootstrapContentRegistry(), content = new Map(bootstrapContentDefinitions().map((definition) => [definition.id as string, definition]));
const issues = (quest: unknown) => questDefinitionIssues(parseQuestDefinition(quest), content).filter(({ severity }) => severity === 'error').map(({ path, message }) => `${path}: ${message}`);
/** The same sample with something in it changed. */
const changed = (quest: unknown, from: string, to: string): unknown => { const text = JSON.stringify(quest); expect(text).toContain(from); return JSON.parse(text.replaceAll(from, to)); };

describe('the kinds of steps beyond counting', () => {
  it.each(Object.entries(STEP_SAMPLES))('%s can be written, is found good and can be finished on each of its roads', (_name, written) => {
    expect(issues(written)).toEqual([]);
    const quest = parseQuestDefinition(written), graph = questGraph(registry, quest), { roads } = questRoads(graph);
    expect(parseContentDefinition('quest', JSON.parse(JSON.stringify(quest)))).toEqual(quest); expect(roads.length).toBeGreaterThan(0);
    for (const road of roads) { const { run, stuckAt } = playQuestRoad(graph, road); expect([stuckAt, run.ending], road.lines.join(' ')).toEqual([undefined, road.ending]); }
  });

  it('work goes on step by step, and the thing keeps the look of the last one that changed it', () => {
    const graph = questGraph(registry, parseQuestDefinition(mendCart)), player = new QuestPlayer(); let { run } = startQuest(graph, player.facts, 1n);
    const now = () => { const work = questWorkAt(graph, run, sampleCart, player.facts); return [work?.next?.does, work?.look]; }, press = () => { player.count(QUEST_OWN_COUNTER, 'sample_mend:cart'); run = refreshQuest(graph, run, player.facts, 2n).run; };
    expect(now()).toEqual(['Clear the cart', undefined]);
    press(); expect(now()).toEqual(['Nail on boards', undefined]);
    press(); expect(now()).toEqual(['Fit a wheel', { item: 'item:wood' }]);
    press(); expect(run.ending).toBe('over'); expect(questWorkAt(graph, run, sampleCart, player.facts)).toBeNull();
    expect(questWorkAt(graph, startQuest(graph, player.facts, 1n).run, 5n, player.facts)).toBeNull();
  });

  it('being noticed counts only where the line asks, and before the work is done', () => {
    const graph = questGraph(registry, parseQuestDefinition(takeUnseen)), player = new QuestPlayer(), { run } = startQuest(graph, player.facts, 1n);
    player.count('times_noticed', ''); expect(refreshQuest(graph, run, player.facts, 2n).run.stage).toBe('take');
    player.count(QUEST_OWN_COUNTER, 'sample_unseen:line:seen'); player.count(QUEST_OWN_COUNTER, 'sample_unseen:box', 2n);
    expect(refreshQuest(graph, run, player.facts, 3n).run.stage).toBe('wait');
  });

  it('says what is wrong with one that nobody could do', () => {
    expect(issues(changed(mendCart, 'own:cart', 'own:wagon'))).toEqual([expect.stringContaining('nothing called own:wagon is shown')]);
    expect(issues(changed(mendCart, 'item:wood","count":2', 'item:no_such_thing","count":2')).join()).toContain('no_such_thing');
    expect(issues({ ...mendCart, stages: [{ ...mendCart.stages[0]!, goals: [{ ...mendCart.stages[0]!.goals[0]!, steps: [] }] }] }).join()).toContain('steps must be 1 to');
    for (const sample of [STEP_SAMPLES.holdPlace, takeUnseen, STEP_SAMPLES.driveOff]) expect(issues(changed(sample, 'place:bob_farm', 'place:nowhere')).join()).toContain('place:nowhere');
    expect(issues(changed(twoSides, 'side:b', 'the_others')).join()).toContain('no guild, no side and no person');
    expect(issues(changed(STEP_SAMPLES.leadAlong, '"follows":true', '"follows":true,"standsFor":"npc:marlow"')).join()).toContain("cannot walk along and do somebody's work");
    expect(issues(changed(STEP_SAMPLES.leadAlong, '"follows":true', '"follows":true,"until":"ever"')).join()).toContain('cannot walk along when the quest is over');
    expect(() => parseQuestDefinition(changed(STEP_SAMPLES.leadAlong, '"follows":true', '"follows":false'))).toThrow('is true or not there');
    expect(() => parseQuestDefinition(changed(STEP_SAMPLES.fillStore, 'sample_camp', 'Sample Camp'))).toThrow('slug');
  });

  it('shows how far work, a store and time have come', () => {
    const graph = questGraph(registry, parseQuestDefinition(STEP_SAMPLES.holdPlace)), goal = questStage(graph, 'hold')!.goals[0]!;
    // It is a place on the map as well, for the compass.
    expect(goal).toMatchObject({ kind: 'stay', seconds: 3, spaceId: 0 }); expect((goal as { radiusFixed: number }).radiusFixed).toBeGreaterThan(1);
  });

  it('a side is a plain name, and nobody is loved or hated without end', () => {
    expect(['side:a', 'side:north_2', 'guild:a', 'side:', 'side:A', 'a', 'npc:marlow'].map(keepsStanding)).toEqual([true, true, false, false, false, false, true]);
    expect([sideStandingAfter(990, 50), sideStandingAfter(-990, -50), sideStandingAfter(5, -10)]).toEqual([1_000, -1_000, -5]);
  });
});
