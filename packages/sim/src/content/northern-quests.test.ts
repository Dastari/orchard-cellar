import { describe, expect, it } from 'vitest';
import shoreRows from '../../../assets/content/south-shore.json' with { type: 'json' };
import woodRows from '../../../assets/content/tall-wood.json' with { type: 'json' };
import moorRows from '../../../assets/content/high-moor.json' with { type: 'json' };
import { supplyGraph } from '../living/supply.js';
import { questRoads } from '../quest-engine/check.js';
import { questGraphFromContent } from '../quest-engine/content.js';
import { playQuestRoad } from '../quest-engine/play.js';
import { skillExperienceForLevel } from '../skill-trees.js';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './bootstrap-registry.js';
import { parseContentDefinition, type SupportedContentDefinition, type SupportedContentKind } from './definitions.js';
import { nameReferenceProblems, readNameReferences, spelledNames, textsIn } from './name-references.js';
import { contentPlaces, questDefinitionIssues } from './quest-check.js';
import type { QuestContentDefinition } from './quest-definition.js';
import { questSeals } from './quest-letters.js';
import { questReadByAll, questTellingNames } from './quest-open-names.js';
import { validateContentDefinitions } from './validate.js';

/**
 * The first lands of the north, written before their ground is there: places, people, shops, boards and quests. No pack loads
 * these files, so nobody meets any of it yet. The words of the quests are on the private wiki and travel sealed; what they
 * say is checked there. Here is checked that all of it holds together with the content of today.
 */
interface Land { readonly name: string; readonly rows: readonly { readonly kind: string }[]; readonly levels: readonly [number, number]; readonly hubs: readonly string[] }
const LANDS: readonly Land[] = [
  { name: 'the South Shore', rows: shoreRows, levels: [8, 14], hubs: ['shore_quay', 'shore_drovers', 'shore_mill', 'shore_wreck', 'shore_ferry'] },
  { name: 'the Tall Wood', rows: woodRows, levels: [12, 18], hubs: ['wood_foresters_yard', 'wood_burners', 'wood_truffle', 'wood_weir', 'wood_lift'] },
  { name: 'the High Moor', rows: moorRows, levels: [14, 20], hubs: ['moor_bothy', 'moor_silver_head', 'moor_horse', 'moor_ringhut'] },
];
/** What the quests fight that is not in the game yet. */
const ENEMIES_TO_COME = ['old_boar', 'antlered_one', 'river_giant', 'grey_leader', 'barrow_rider'];

type OfKind<K extends SupportedContentDefinition['kind']> = Extract<SupportedContentDefinition, { readonly kind: K }>;
const today = bootstrapContentDefinitions(), lands = LANDS.map((land) => {
  const entries = land.rows.map((row) => parseContentDefinition(row.kind as SupportedContentKind, row as never));
  const of = <K extends SupportedContentDefinition['kind']>(kind: K): readonly OfKind<K>[] => entries.filter((entry): entry is OfKind<K> => entry.kind === kind);
  return { ...land, entries, quests: of('quest'), places: of('place'), people: of('npc') };
});
const written = lands.flatMap(({ entries }) => entries), everyQuest = lands.flatMap(({ quests }) => quests);
const LAND = 'space:northern_lands', SIZE = 1_312;
// The ground comes with another change. Until then a space of its size stands in for it.
const island = today.find((entry): entry is OfKind<'space'> => entry.kind === 'space' && entry.id === 'space:island')!;
const ground = { ...island, id: LAND, spaceId: lands[0]!.people[0]!.home.spaceId, sizeTiles: SIZE, portals: [], landmarks: undefined } as unknown as SupportedContentDefinition;
const all = [...today, ground, ...written], byId = new Map<string, SupportedContentDefinition>(all.map((entry) => [entry.id, entry]));

const graphOf = (quest: QuestContentDefinition) => questGraphFromContent(quest, (id) => { const npc = byId.get(id); return npc?.kind === 'npc' ? BigInt(npc.runtimeId) : 0n; }, contentPlaces(byId));
const combat = ({ reward }: QuestContentDefinition['endings'][number]) => reward?.experience.find(({ skill }) => skill === 'combat')?.amount ?? 0;
const least = (quest: QuestContentDefinition) => Math.min(...quest.endings.map(combat));

describe('the lands of the north, before their ground is there', () => {
  it('are not in the game: every id is new and stands in one file only', () => {
    const ids = [...today, ...written].map(({ id }) => id), numbers = [...today, ...written].flatMap((entry) => entry.kind === 'npc' ? [entry.runtimeId] : []);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('hold together with the content of today', () => {
    const mine = new Set<string>(written.map(({ id }) => id)), { errors, warnings } = validateContentDefinitions(all, { authoredIds: 'all' });
    expect([...errors, ...warnings].filter(({ definitionId }) => definitionId !== undefined && mine.has(definitionId))).toEqual([]);
    expect(written.flatMap((entry) => [...textsIn(entry)].flatMap(([, text]) => readNameReferences(text).length === 0 ? [] : nameReferenceProblems(text, byId)))).toEqual([]);
    // The owner has not picked the names yet: whoever is meant is pointed at, so that every text follows.
    expect(spelledNames(all).filter(({ definition, person }) => mine.has(definition) || mine.has(person))).toEqual([]);
  });

  it.each(lands.map((land) => [land.name, land] as const))('%s has people in every hub, and all of it lies on the land', (_, { places, people, quests, hubs }) => {
    expect(places.every(({ space, at }) => space === LAND && at.tileX < SIZE && at.tileY < SIZE)).toBe(true);
    for (const hub of hubs) {
      const place = places.find(({ id }) => id === `place:${hub}`)!, near = people.filter(({ home }) => Math.hypot(home.tileX - place.at.tileX, home.tileY - place.at.tileY) <= place.radius!);
      expect(near.length, hub).toBeGreaterThan(0);
      expect(quests.some(({ giver }) => near.some(({ id }) => id === giver)), `${hub} gives a quest`).toBe(true);
    }
    // Everybody has something for the player: a quest, or a part in one.
    for (const { id } of people) expect(JSON.stringify(quests).includes(`"${id}"`), id).toBe(true);
  });

  it('the South Shore: everybody says what they want and why they tell you, and has something new to say after a quest of the land', () => {
    const { people, quests, entries } = lands[0]!, texts = new Set<string>();
    for (const { id, interaction } of people) {
      const dialogue = entries.find((entry): entry is OfKind<'dialogue'> => entry.kind === 'dialogue' && entry.id === `dialogue:${id.slice(4)}`)!, node = (name: string) => dialogue.nodes.find((entry) => entry.id === name);
      expect(JSON.stringify(interaction), id).toContain(dialogue.id);
      const greeting = node('greeting')!, wish = greeting.choices.find(({ id: choice }) => choice === 'wish')!, since = greeting.choices.find(({ id: choice }) => choice === 'since')!;
      expect(node('wish')!.choices.some(({ nextNodeId }) => nextNodeId === 'why'), id).toBe(true); expect(wish.quest, id).toBeUndefined();
      expect(since.quest?.requires, id).toBe('turned_in'); expect(quests.map(({ id: quest }) => quest as string), id).toContain(since.quest?.quest);
      for (const name of ['wish', 'why', 'since']) { const { body } = node(name)!; expect(body.length, `${id} ${name}`).toBeLessThanOrEqual(260); texts.add(body); }
    }
    expect(texts.size).toBe(people.length * 3);
  });

  it.each(lands.map((land) => [land.name, land] as const))('%s carries a player through its levels with most of the experience, so that nobody has to grind', (_, { quests, levels: [from, to] }) => {
    expect(quests.length).toBeGreaterThanOrEqual(18); expect(quests.length).toBeLessThanOrEqual(25);
    const share = quests.reduce((sum, quest) => sum + least(quest), 0) / Number(skillExperienceForLevel(to) - skillExperienceForLevel(from));
    expect(share).toBeGreaterThanOrEqual(0.7); expect(share).toBeLessThanOrEqual(1);
    for (const quest of quests) expect(new Set(quest.endings.map(combat)).size, `${quest.id} pays every way the same experience`).toBe(1);
  });

  it.each(lands.map((land) => [land.name, land] as const))('%s leaves a choice for most of the way, whatever a player does first', (_, { quests }) => {
    const left = new Set<string>(quests.map(({ id }) => id)); let single = 0;
    while (left.size > 0) {
      const open = quests.filter(({ id, prerequisites = [] }) => left.has(id) && prerequisites.every((before) => !left.has(before)));
      expect(open.length, 'nobody is ever stuck').toBeGreaterThan(0); if (open.length === 1) single += 1;
      // The player who makes it hardest for themselves: always the quest that opens the least.
      const opens = (id: string) => quests.filter(({ prerequisites = [] }) => (prerequisites as readonly string[]).includes(id)).length;
      left.delete([...open].sort((a, b) => opens(a.id) - opens(b.id))[0]!.id);
    }
    expect(single).toBeLessThanOrEqual(quests.length / 4);
  });
});

describe('the quests of the north', () => {
  it('are sealed, and say nothing early', () => {
    for (const quest of everyQuest) {
      expect(questSeals(quest).length, quest.id).toBeGreaterThan(0); expect(questTellingNames(quest), quest.id).toEqual([]);
      // Everybody can read these. None of them is long enough to give a story away.
      for (const { text } of questReadByAll(quest)) expect(text.length, quest.id).toBeLessThanOrEqual(260);
    }
  });

  it.each(everyQuest.map((quest) => [quest.id, quest] as const))('%s asks for nothing that is not there', (_, quest) => {
    expect(questDefinitionIssues(quest, byId)).toEqual([]);
    const enemies = new Set([...ENEMIES_TO_COME, ...today.flatMap((entry) => entry.kind === 'enemy' ? [entry.runtimeKind] : [])]);
    for (const goal of quest.stages.flatMap(({ goals }) => goals)) if (goal.kind === 'statistic' && goal.statisticKind === 'enemies_defeated' && goal.anySubject !== true) expect(enemies.has(goal.subjectKind), goal.subjectKind).toBe(true);
  });

  it.each(everyQuest.map((quest) => [quest.id, quest] as const))('%s plays every road to its end', (_, quest) => {
    const graph = graphOf(quest), { roads, complete } = questRoads(graph);
    expect(complete).toBe(true);
    expect(new Set(roads.map(({ ending }) => ending))).toEqual(new Set(quest.endings.map(({ id }) => id)));
    for (const road of roads) { const { run, stuckAt } = playQuestRoad(graph, road); expect({ road: road.lines, stuckAt, ending: run.ending }).toEqual({ road: road.lines, stuckAt: undefined, ending: road.ending }); }
  });

  it('only want things one can get, and take only what they asked for', () => {
    const reachable = new Set(supplyGraph(bootstrapContentRegistry()).items.filter(({ sources: from, producedBy }) => from.length + producedBy.length > 0).map(({ id }) => id as string));
    for (const quest of everyQuest) {
      const given = new Set(quest.stages.flatMap(({ lines }) => lines.flatMap(({ effects = [] }) => effects.flatMap((effect) => effect.kind === 'giveItems' ? effect.items.map(({ item }) => item as string) : []))));
      for (const { goals, lines } of quest.stages) {
        const wanted = goals.flatMap((goal) => goal.kind === 'collect' ? goal.items : []);
        for (const { item } of wanted) expect(reachable.has(item) || given.has(item), `${quest.id}: ${item}`).toBe(true);
        for (const { effects = [] } of lines) for (const effect of effects) if (effect.kind === 'takeItems') for (const taken of effect.items) expect(wanted, `${quest.id}: ${taken.item}`).toContainEqual(taken);
      }
    }
  });
});
