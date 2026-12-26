import { describe, expect, it } from 'vitest';
import shoreRows from '../../../assets/content/south-shore.json' with { type: 'json' };
import woodRows from '../../../assets/content/tall-wood.json' with { type: 'json' };
import moorRows from '../../../assets/content/high-moor.json' with { type: 'json' };
import { questAcceptBaselines, questObjectiveProgress, type QuestProgressSource } from '../quests.js';
import { questGraphFromContent } from '../quest-engine/content.js';
import { bootstrapContentRegistry } from './bootstrap-registry.js';
import { parseContentDefinition, type SupportedContentKind } from './definitions.js';
import { placeAreas } from './place-definition.js';
import type { QuestContentDefinition } from './quest-definition.js';

/**
 * What quests ask for, as the owner wants it (Vision-D10): everyday goods that somebody carries already always count, special things are
 * there only while on the quest, and what is slain counts only from the moment it is asked for. The three lands of the north are checked before they open.
 */
const registry = bootstrapContentRegistry();
const north = [shoreRows, woodRows, moorRows].flatMap(rows => (rows as readonly { readonly kind: string }[]).map(row => parseContentDefinition(row.kind as SupportedContentKind, row)));
const places = placeAreas({ places: new Map([...registry.places, ...north.flatMap(row => row.kind === 'place' ? [[row.id, row] as const] : [])]), spaces: registry.spaces });
const quests: readonly QuestContentDefinition[] = [...registry.quests.values(), ...north.flatMap(row => row.kind === 'quest' ? [row] : [])];
const goals = quests.flatMap(quest => questGraphFromContent(quest, () => 1n, places).stages.flatMap(({ goals: open }) => open.map(goal => ({ name: `${quest.id} ${goal.id}`, id: quest.id.slice('quest:'.length), goal }))));
/** Somebody who has done everything `times` often and carries `goods` of everything. */
const somebody = (times: bigint, goods: number): QuestProgressSource => ({ statistic: () => times, itemCount: () => goods });

describe('quests that ask for things', () => {
  it('knows them all', () => {
    expect(quests.length).toBeGreaterThanOrEqual(95); expect(goals.filter(({ goal }) => goal.kind === 'collect').length).toBeGreaterThanOrEqual(36);
  });
  it('takes everyday goods that were in the bag before the quest', () => {
    for (const { name, id, goal } of goals) if (goal.kind === 'collect') {
      const bag = somebody(0n, 1000), before = questAcceptBaselines({ id, objectives: [goal] }, bag)[goal.id]!;
      expect(questObjectiveProgress({ id }, goal, before, bag).complete, name).toBe(true);
      expect(questObjectiveProgress({ id }, goal, before, somebody(1000n, 0)).complete, name).toBe(false);
    }
  });
  it('never counts how goods are come by, for then those in the bag would not count', () => {
    const getting = new Set(['items_obtained', 'items_picked_up', 'items_bought', 'resources_gathered', 'fish_caught']);
    // A pool, a vein or a bush that only this player sees, and only on the quest, is a special thing.
    expect(goals.flatMap(({ name, goal }) => goal.kind === 'statistic' && goal.ownResource === undefined && getting.has(goal.statisticKind) ? [name] : [])).toEqual([]);
  });
  it('counts nobody who was slain before', () => {
    const slain = goals.flatMap(one => one.goal.kind === 'statistic' && one.goal.statisticKind === 'enemies_defeated' ? [{ ...one, goal: one.goal }] : []); expect(slain.length).toBeGreaterThanOrEqual(25);
    for (const { name, id, goal } of slain) {
      const known = questAcceptBaselines({ id, objectives: [goal] }, somebody(500n, 0))[goal.id]!, count = (times: bigint) => questObjectiveProgress({ id }, goal, known, somebody(times, 0));
      expect(count(500n).components[0]!.current, name).toBe(0n); expect(count(500n + goal.count - 1n).complete, name).toBe(false); expect(count(500n + goal.count).complete, name).toBe(true);
    }
  });
  it('keeps special things out of every chest, shop, workshop and foe', () => {
    const special = [...registry.items.values()].filter(({ tags }) => tags.some(tag => tag === 'item.quest' || tag === 'item.quest_unique')).flatMap(({ id }) => [id, id.slice('item:'.length)]); expect(special.length).toBeGreaterThanOrEqual(8);
    const found: string[] = [], look = (value: unknown, path: string): void => {
      if (typeof value === 'string') { if (special.includes(value)) found.push(path.replace(/\[\d+\]/gu, '')); }
      else if (typeof value === 'object' && value !== null) for (const [key, part] of Object.entries(value)) look(part, Array.isArray(value) ? `${path}[${key}]` : `${path}.${key}`);
    };
    for (const row of registry.definitions.values()) if (row.kind !== 'item' && row.kind !== 'quest') look(row, row.kind);
    // The seeds of a quest grow, and a book of a quest says where a recipe is told. Neither is a way to come by them.
    expect([...new Set(found)].sort()).toEqual(['crop.seedItem', 'recipe.unlockHint.book']);
  });
});
