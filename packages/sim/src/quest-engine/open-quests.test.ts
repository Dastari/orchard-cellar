import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import { questContentTalks, type QuestDefinitionId } from '../content/quest-definition.js';
import { AUTHORITY_HZ } from '../net-timing.js';
import { questGraph } from '../quests.js';
import { questRoads } from './check.js';
import type { QuestFacts } from './conditions.js';
import { questOffer, refreshQuest, startQuest } from './engine.js';

/** Side quests about the people of the village and the farms. Anybody can take them, and none is only an errand. */
const OPEN: readonly QuestDefinitionId[] = [
  'quest:three_taps', 'quest:half_a_pace', 'quest:two_pairs_of_hands', 'quest:two_hundred_steps', 'quest:the_second_watch', 'quest:the_best_pot', 'quest:a_well_on_the_map',
  'quest:fair_weather_bottled', 'quest:the_second_mug', 'quest:a_polite_cutting', 'quest:a_pair_of_boots', 'quest:buttons_for_pears', 'quest:the_last_verse', 'quest:the_blank_pages',
];
/** What a new player has done by the end of the first half hour. */
const FIRST: readonly QuestDefinitionId[] = ['quest:marlow_important_book', 'quest:farmer_bob_fast_strawberries'];
/** Those whose first way leads out of Willowharbour, back over the water. They wait for one thing done in the town. */
const LATER: readonly QuestDefinitionId[] = [
  'quest:three_taps', 'quest:the_best_pot', 'quest:a_well_on_the_map', 'quest:fair_weather_bottled', 'quest:a_polite_cutting', 'quest:a_pair_of_boots',
];
const DARES: readonly QuestDefinitionId[] = [
  'quest:one_hat_hardly_used', 'quest:hello_down_there', 'quest:bread_for_a_gull', 'quest:the_highest_leaf', 'quest:under_the_long_table', 'quest:the_third_lamp',
];
/** Any one of these counts. They stand here once more, so that a change of one of the six quests alone is noticed. */
const IN_TOWN: readonly QuestDefinitionId[] = [
  'quest:hearth_meet_carpenter', 'quest:hearth_prepare_expedition', 'quest:half_a_pace', 'quest:two_hundred_steps', 'quest:the_second_watch', 'quest:buttons_for_pears', 'quest:the_last_verse', ...DARES,
];
const registry = bootstrapContentRegistry(), quest = (id: QuestDefinitionId) => registry.quests.get(id)!;

describe('the open side quests', () => {
  it.each(OPEN)('%s asks for no guild, no rank and nothing that comes late', (id) => {
    const { offerWhen, prerequisites = [], offer } = quest(id);
    expect(offerWhen === undefined, id).toBe(!LATER.includes(id)); expect(offer).toBeDefined();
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

describe('what a newcomer finds in Willowharbour', () => {
  const HOUR = 60 * 60 * AUTHORITY_HZ, NOON = 12 * 60, SEVEN = 7 * 60, NINE = 9 * 60;
  const knows = (done: readonly string[], played = HOUR / 2, minuteOfDay = NOON): QuestFacts => ({
    statistic: (kind, subject) => kind === 'time_played' && subject === '' ? BigInt(played) : 0n, itemCount: () => 0, minuteOfDay,
    questState: (questId) => done.includes(`quest:${questId}`) ? 'turned_in' : 'available',
  });
  const offered = (id: QuestDefinitionId, facts: QuestFacts) => questOffer(questGraph(registry, quest(id)), null, facts, { tick: 1n });

  it('begins with quests that begin in the town', () => {
    expect(OPEN.filter((id) => offered(id, knows([])) === 'condition').sort()).toEqual([...LATER].sort());
  });

  it.each(LATER)('%s comes with any one thing done in the town, and nothing else brings it', (id) => {
    for (const one of IN_TOWN) expect(offered(id, knows([one])), one).toBe('open');
    for (const elsewhere of ['quest:hearth_willowharbour_arrival', ...FIRST]) expect(offered(id, knows([elsewhere])), elsewhere).toBe('condition');
  });

  it.each(LATER)('%s comes by itself after two hours in the world, so nobody is stuck', (id) => {
    expect([2 * HOUR - 1, 2 * HOUR].map((played) => offered(id, knows([], played)))).toEqual(['condition', 'open']);
  });

  it('has something to do in the town at every hour, for whoever is new', () => {
    // Grown-ups answer at any hour, also from their beds. Only children cannot be woken, and only their dares have hours.
    for (let hour = 0; hour < 24; hour += 1) {
      const facts = knows(['quest:hearth_willowharbour_arrival'], HOUR / 2, hour * 60), open = IN_TOWN.filter((id) => offered(id, facts) === 'open');
      expect(open, `${hour}`).toEqual(expect.arrayContaining(['quest:hearth_meet_carpenter', 'quest:half_a_pace', 'quest:two_hundred_steps']));
    }
  });

  it('gives the longest dare only after three others, whichever they are', () => {
    for (let set = 0; set < 2 ** DARES.length; set += 1) {
      const done = DARES.filter((_, at) => (set >> at) % 2 === 1);
      expect(offered('quest:count_to_ten', knows(done, HOUR, NINE)), done.join()).toBe(done.length >= 3 ? 'open' : 'condition');
      expect(offered('quest:count_to_ten', knows(done, HOUR, SEVEN))).toBe('condition');
    }
  });

  it.each([...LATER, 'quest:count_to_ten' as const])('%s stays with whoever has taken it already', (id) => {
    const graph = questGraph(registry, quest(id)), facts = knows([]), step = startQuest(graph, facts, 1n);
    expect(offered(id, facts)).toBe('condition');
    expect(step.run.ending).toBeUndefined(); expect(step.run.stage).toBe(graph.start);
    expect(refreshQuest(graph, step.run, facts, 2n).run).toMatchObject({ stage: graph.start });
    expect(questOffer(graph, {}, facts, { tick: 2n })).toBe('running');
  });
});
