import { describe, expect, it } from 'vitest';
import dialoguesJson from '../../../assets/content/dialogues.json' with { type: 'json' };
import questsJson from '../../../assets/content/quests.json' with { type: 'json' };
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { parseQuestDefinition, questContentTalks } from '../content/quest-definition.js';
import { validateContentDefinitions } from '../content/validate.js';
import { supplyGraph } from '../living/supply.js';
import { questGraph } from '../quests.js';
import { checkQuestGraph, questRoads } from './check.js';
import { missingPage } from './missing-page.fixture.js';
import { playQuestRoad } from './play.js';

const registry = bootstrapContentRegistry(), quests = [...registry.quests.values()];
const answers = dialoguesJson.flatMap((talk) => talk.nodes.flatMap((node) => node.choices.flatMap((choice) => 'quest' in choice && choice.quest !== undefined ? [choice.quest as { quest: string; action?: string }] : [])));

describe('every quest in the game', () => {
  it('is written as stages, lines and endings, and nothing else', () => {
    for (const row of questsJson) {
      expect(Object.keys(row), row.id).toEqual(expect.arrayContaining(['start', 'stages', 'endings']));
      // Read and written back it is the same row: nothing in it is an older form, or not understood.
      expect(parseQuestDefinition(row), row.id).toEqual(row);
    }
  });

  it('passes the check of the content', () => {
    const { errors, warnings } = validateContentDefinitions([...registry.definitions.values()], { authoredIds: 'all' });
    expect([...errors, ...warnings].filter(({ definitionId }) => definitionId?.startsWith('quest:'))).toEqual([]);
  });

  it.each(quests.map(({ id }) => id))('%s can be taken, handed in and got everything for', (id) => {
    const mine = answers.filter(({ quest }) => quest === id).map(({ action }) => action), quest = registry.quests.get(id)!;
    // A person's own talk takes a quest and hands it in, or the quest brings its own talks for both.
    if (quest.offer === undefined) expect(mine).toContain('accept');
    const handsIn = quest.stages.filter(({ lines }) => lines.some(({ trigger }) => trigger.kind === 'handIn'));
    if (!handsIn.every((stage) => questContentTalks(quest).some(({ talk, stage: at }) => at === stage.id && talk.pages.some(({ answers: said = [] }) => said.some(({ pulls }) => pulls?.kind === 'handIn'))))) expect(mine).toContain('turn_in');
    const reachable = new Set(supplyGraph(registry).items.filter(({ sources: from, producedBy }) => from.length + producedBy.length > 0).map((item) => item.id));
    const graph = questGraph(registry, registry.quests.get(id)!);
    // A thing the quest itself hands out does not have to be found anywhere else.
    const given = new Set([...graph.onStart ?? [], ...graph.stages.flatMap((stage) => stage.onEnter ?? [])].flatMap((effect) => effect.kind === 'giveItems' ? effect.items.map(({ itemKind }) => itemKind) : effect.kind === 'placeSurfaceItem' ? [effect.itemKind] : []));
    expect(checkQuestGraph(graph, { obtainable: (kind) => given.has(kind) || reachable.has(`item:${kind}`) })).toEqual([]);
  });

  it.each(quests.map(({ id }) => id))('%s plays every road to its end', (id) => {
    const graph = questGraph(registry, registry.quests.get(id)!), { roads, complete } = questRoads(graph);
    expect(complete).toBe(true);
    expect(new Set(roads.flatMap(({ ending }) => ending ?? []))).toEqual(new Set(graph.endings.map((ending) => ending.id)));
    // Each line is walked once. Whoever may fail in two ways and begin again comes round to a stage that has nothing new: a round, and never a stage that leads nowhere.
    for (const { ending, stages, lines } of roads) if (ending === undefined) { const last = graph.stages.find(({ id: stage }) => stage === stages.at(-1))!; expect(last.lines.length, id).toBeGreaterThan(0); expect(stages.slice(0, -1), id).toContain(last.id); expect(lines, id).toEqual(expect.arrayContaining(last.lines.map((line) => line.id))); }
    for (const road of roads) for (const option of graph.endings.find((ending) => ending.id === road.ending)?.chooseOne?.map((entry) => entry.id) ?? [undefined]) {
      const { run, stuckAt } = playQuestRoad(graph, road, option);
      expect({ road: road.lines, stuckAt, ending: run.ending }).toEqual({ road: road.lines, stuckAt: undefined, ending: road.ending });
    }
  });
});

describe('playing a quest with branches', () => {
  it('walks both ways through The Missing Page and pays each ending', () => {
    const { roads } = questRoads(missingPage), ended = roads.filter(({ ending }) => ending !== undefined);
    expect(ended.map(({ ending }) => ending)).toEqual(['seal', 'open_page']);
    for (const road of ended) {
      const { player, run, stuckAt } = playQuestRoad(missingPage, road, 'staff');
      expect([road.lines, stuckAt, run.ending]).toEqual([road.lines, undefined, road.ending]);
      expect(player.facts.standing!('guild:mages')).toBe(30);
      expect(player.facts.itemCount('claw_staff')).toBe(road.ending === 'open_page' ? 1 : 0);
    }
  });
});
