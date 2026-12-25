import { describe, expect, it } from 'vitest';
import shoreRows from '../../../assets/content/south-shore.json' with { type: 'json' };
import { supplyGraph } from '../living/supply.js';
import { questRoads } from '../quest-engine/check.js';
import { questGraphFromContent } from '../quest-engine/content.js';
import { playQuestRoad } from '../quest-engine/play.js';
import { skillExperienceForLevel } from '../skill-trees.js';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './bootstrap-registry.js';
import { parseContentDefinition, type SupportedContentDefinition, type SupportedContentKind } from './definitions.js';
import { nameReferenceProblems, readNameReferences, textsIn } from './name-references.js';
import { contentPlaces, questDefinitionIssues } from './quest-check.js';
import type { QuestContentDefinition } from './quest-definition.js';
import { questSeals } from './quest-letters.js';
import { questReadByAll, questTellingNames } from './quest-open-names.js';
import { validateContentDefinitions } from './validate.js';

/**
 * The first land of the north, written before its ground is there: places, people, shops, boards and quests. No pack loads this
 * file, so nobody meets any of it yet. The words of the quests are on the private wiki and travel sealed; what they say is
 * checked there. Here is checked that all of it holds together with the content of today.
 */
const today = bootstrapContentDefinitions(), shore = shoreRows.map((row) => parseContentDefinition(row.kind as SupportedContentKind, row as never));
type OfKind<K extends SupportedContentDefinition['kind']> = Extract<SupportedContentDefinition, { readonly kind: K }>;
const of = <K extends SupportedContentDefinition['kind']>(kind: K): readonly OfKind<K>[] => shore.filter((entry): entry is OfKind<K> => entry.kind === kind);
const quests: readonly QuestContentDefinition[] = of('quest'), places = of('place'), people = of('npc');
const LAND = 'space:northern_lands', SIZE = 1_312;
// The ground comes with another change. Until then a space of its size stands in for it.
const island = today.find((entry): entry is OfKind<'space'> => entry.kind === 'space' && entry.id === 'space:island')!;
const ground = { ...island, id: LAND, spaceId: people[0]!.home.spaceId, sizeTiles: SIZE, portals: [], landmarks: undefined } as unknown as SupportedContentDefinition;
const all = [...today, ground, ...shore], byId = new Map(all.map((entry) => [entry.id, entry]));
/** What the quests fight that is not in the game yet. */
const ENEMIES_TO_COME = ['old_boar'];

const graphOf = (quest: QuestContentDefinition) => questGraphFromContent(quest, (id) => { const npc = byId.get(id); return npc?.kind === 'npc' ? BigInt(npc.runtimeId) : 0n; }, contentPlaces(byId));
const combat = (quest: QuestContentDefinition, ending: QuestContentDefinition['endings'][number]) => ending.reward.experience.find(({ skill }) => skill === 'combat')?.amount ?? 0;

describe('the South Shore, before its ground is there', () => {
  it('is not in the game: every id is new, and no pack knows one of them', () => {
    const known = new Set(today.map(({ id }) => id));
    expect(shore.filter(({ id }) => known.has(id))).toEqual([]);
    const numbers = [...today, ...shore].flatMap((entry) => entry.kind === 'npc' ? [entry.runtimeId] : []);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('holds together with the content of today', () => {
    const mine = new Set(shore.map(({ id }) => id)), { errors, warnings } = validateContentDefinitions(all, { authoredIds: 'all' });
    expect([...errors, ...warnings].filter(({ definitionId }) => definitionId !== undefined && mine.has(definitionId as never))).toEqual([]);
    expect(shore.flatMap((entry) => [...textsIn(entry)].flatMap(([, text]) => readNameReferences(text).length === 0 ? [] : nameReferenceProblems(text, byId)))).toEqual([]);
  });

  it('has five hubs with people, and all of it lies on its land', () => {
    expect(people.length).toBeGreaterThanOrEqual(12);
    expect(places.every(({ space, at }) => space === LAND && at.tileX < SIZE && at.tileY < SIZE)).toBe(true);
    for (const hub of ['quay', 'drovers', 'mill', 'wreck', 'ferry']) {
      const place = places.find(({ id }) => id === `place:shore_${hub}`)!, near = people.filter(({ home }) => Math.hypot(home.tileX - place.at.tileX, home.tileY - place.at.tileY) <= place.radius!);
      expect(near.length, hub).toBeGreaterThan(0);
      expect(quests.some(({ giver }) => near.some(({ id }) => id === giver)), `${hub} gives a quest`).toBe(true);
    }
    // Everybody has something for the player: a quest, or a part in one.
    for (const { id } of people) expect(JSON.stringify(quests).includes(`"${id}"`), id).toBe(true);
  });
});

describe('the quests of the South Shore', () => {
  it('are 18 to 25, sealed, and say nothing early', () => {
    expect(quests.length).toBeGreaterThanOrEqual(18); expect(quests.length).toBeLessThanOrEqual(25);
    for (const quest of quests) {
      expect(questSeals(quest).length, quest.id).toBeGreaterThan(0); expect(questTellingNames(quest), quest.id).toEqual([]);
      // Everybody can read these. None of them is long enough to give a story away.
      for (const { text } of questReadByAll(quest)) expect(text.length, quest.id).toBeLessThanOrEqual(260);
    }
  });

  it.each(quests.map((quest) => [quest.id, quest] as const))('%s asks for nothing that is not there', (_, quest) => {
    expect(questDefinitionIssues(quest, byId)).toEqual([]);
    const enemies = new Set([...ENEMIES_TO_COME, ...today.flatMap((entry) => entry.kind === 'enemy' ? [entry.runtimeKind] : [])]);
    for (const goal of quest.stages.flatMap(({ goals }) => goals)) if (goal.kind === 'statistic' && goal.statisticKind === 'enemies_defeated' && goal.anySubject !== true) expect(enemies.has(goal.subjectKind), goal.subjectKind).toBe(true);
  });

  it.each(quests.map((quest) => [quest.id, quest] as const))('%s plays every road to its end', (_, quest) => {
    const graph = graphOf(quest), { roads, complete } = questRoads(graph);
    expect(complete).toBe(true);
    expect(new Set(roads.map(({ ending }) => ending))).toEqual(new Set(quest.endings.map(({ id }) => id)));
    for (const road of roads) { const { run, stuckAt } = playQuestRoad(graph, road); expect({ road: road.lines, stuckAt, ending: run.ending }).toEqual({ road: road.lines, stuckAt: undefined, ending: road.ending }); }
  });

  it('only want things one can get, and take only what they asked for', () => {
    const reachable = new Set(supplyGraph(bootstrapContentRegistry()).items.filter(({ sources: from, producedBy }) => from.length + producedBy.length > 0).map(({ id }) => id as string));
    for (const quest of quests) {
      const given = new Set(quest.stages.flatMap(({ lines }) => lines.flatMap(({ effects = [] }) => effects.flatMap((effect) => effect.kind === 'giveItems' ? effect.items.map(({ item }) => item as string) : []))));
      for (const { goals, lines } of quest.stages) {
        const wanted = goals.flatMap((goal) => goal.kind === 'collect' ? goal.items : []);
        for (const { item } of wanted) expect(reachable.has(item) || given.has(item), `${quest.id}: ${item}`).toBe(true);
        for (const { effects = [] } of lines) for (const effect of effects) if (effect.kind === 'takeItems') for (const taken of effect.items) expect(wanted, `${quest.id}: ${taken.item}`).toContainEqual(taken);
      }
    }
  });

  it('carry a player from level 8 to 14 with most of the experience, so that nobody has to grind', () => {
    const needed = Number(skillExperienceForLevel(14) - skillExperienceForLevel(8)), least = quests.reduce((sum, quest) => sum + Math.min(...quest.endings.map((ending) => combat(quest, ending))), 0);
    expect(least / needed).toBeGreaterThanOrEqual(0.7); expect(least / needed).toBeLessThanOrEqual(1);
    for (const quest of quests) expect(new Set(quest.endings.map((ending) => combat(quest, ending))).size, `${quest.id} pays every way the same experience`).toBe(1);
  });

  it('always leave two quests or more to choose from, until only the last two are left', () => {
    const left = new Set(quests.map(({ id }) => id));
    for (;;) {
      const open = quests.filter(({ id, prerequisites = [] }) => left.has(id) && prerequisites.every((before) => !left.has(before)));
      if (left.size <= 2) { expect(open.length).toBeGreaterThan(0); if (left.size === 0) break; } else expect(open.length, `${left.size} left`).toBeGreaterThanOrEqual(2);
      // The player who makes it hardest: always the one that opens nothing new.
      const opens = (id: string) => quests.filter(({ prerequisites = [] }) => (prerequisites as readonly string[]).includes(id)).length;
      left.delete([...open].sort((a, b) => opens(a.id) - opens(b.id))[0]!.id); if (left.size === 0) break;
    }
  });
});
