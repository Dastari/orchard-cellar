import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { questContentTalks, type QuestDefinitionId } from '../content/quest-definition.js';
import { questGraph } from '../quests.js';
import { questRoads } from './check.js';

/** Side quests about the people of the village and the farms. Anybody can take them, and none is only an errand. */
const OPEN: readonly QuestDefinitionId[] = [
  'quest:three_taps', 'quest:half_a_pace', 'quest:two_pairs_of_hands', 'quest:two_hundred_steps', 'quest:the_second_watch', 'quest:the_best_pot', 'quest:a_well_on_the_map',
  'quest:fair_weather_bottled', 'quest:the_second_mug', 'quest:a_polite_cutting', 'quest:a_pair_of_boots', 'quest:buttons_for_pears', 'quest:the_last_verse', 'quest:the_blank_pages',
];
/** What a new player has done by the end of the first half hour. */
const FIRST: readonly QuestDefinitionId[] = ['quest:marlow_important_book', 'quest:farmer_bob_fast_strawberries'];
const registry = bootstrapContentRegistry(), quest = (id: QuestDefinitionId) => registry.quests.get(id)!;

describe('the open side quests', () => {
  it.each(OPEN)('%s asks for no guild, no rank and nothing that comes late', (id) => {
    const { offerWhen, prerequisites = [], offer } = quest(id);
    expect(offerWhen).toBeUndefined(); expect(offer).toBeDefined();
    for (const before of prerequisites) expect(FIRST).toContain(before);
    expect(JSON.stringify(quest(id))).not.toMatch(/"(?:guild|noGuild|standing|skillRank|knowsSpell)"/u);
  });

  it.each(OPEN)('%s ends in different ways, and each pays', (id) => {
    const { endings } = quest(id), reached = new Set(questRoads(questGraph(registry, quest(id))).roads.map(({ ending }) => ending));
    expect(endings.length).toBeGreaterThan(1);
    expect(reached).toEqual(new Set(endings.map((ending) => ending.id)));
    for (const { outcome, reward } of endings) { expect(outcome).toBe('success'); expect(reward!.bronze).toBeGreaterThan(0); }
  });

  it.each(OPEN)('%s can be declined, and takes nothing it did not ask for', (id) => {
    const { offer, stages } = quest(id);
    expect(offer!.pages[0]!.answers!.some(({ tone, to }) => tone === 'decline' && to === 'menu')).toBe(true);
    for (const { goals, lines } of stages) for (const effect of lines.flatMap(({ effects = [] }) => effects)) if (effect.kind === 'takeItems') for (const wanted of effect.items) {
      expect(goals.some((goal) => goal.kind === 'collect' && goal.items.some(({ item, count }) => item === wanted.item && count === wanted.count))).toBe(true);
    }
  });

  it('has somebody to speak to in every stage without a goal, so nobody is lost', () => {
    for (const id of OPEN) for (const stage of quest(id).stages) if (stage.goals.length === 0) {
      expect(stage.text, `${id} ${stage.id}`).toBeDefined();
      expect(questContentTalks(quest(id)).some(({ stage: at }) => at === stage.id), `${id} ${stage.id}`).toBe(true);
    }
  });

  it('is offered by many people, so that no visit is the last', () => {
    expect(new Set(OPEN.map((id) => quest(id).giver)).size).toBeGreaterThanOrEqual(12);
  });
});
