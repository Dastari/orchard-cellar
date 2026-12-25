import { existsSync } from 'node:fs';
import { bootstrapContentDefinitions, parseContentDefinition, SUPPORTED_CONTENT_KINDS } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { drawingOf, ELSEWHERE, lootChance, movedOffer, OWN_PAGE, percentWords, RULE_FACTS, ruleDraftOf, ruleGroupOf, shownFact, withFact, withLootEntry, withMoreLoot, withOffer, withoutLootEntry, withoutOffer } from './rules-groups.js';

const ALL = bootstrapContentDefinitions(), first = <Kind extends (typeof ALL)[number]['kind']>(kind: Kind, good: (entry: Extract<(typeof ALL)[number], { kind: Kind }>) => boolean = () => true) => ALL.find((entry): entry is Extract<(typeof ALL)[number], { kind: Kind }> => entry.kind === kind && good(entry as never))!;
describe('what can be changed inside the game', () => {
  it('gives every kind of content a page, or says why it has none', () => {
    for (const kind of SUPPORTED_CONTENT_KINDS) {
      const page = ruleGroupOf(kind) !== null || OWN_PAGE[kind] !== undefined, reason = ELSEWHERE.some(({ kinds }) => kinds?.includes(kind));
      expect(page || reason, `${kind} has no page and no reason`).toBe(true); expect(page && reason, `${kind} has a page and a reason against it`).toBe(false);
      if (page) expect(ruleDraftOf(kind), `${kind} is in no draft`).not.toBeNull();
    }
  });
  it('has a drawing for every animal and every tree', () => {
    for (const entry of ALL) if (entry.kind === 'creature' || entry.kind === 'resource' && entry.visual.kind === 'tree') expect(['characters', 'props', 'trees'].some(folder => existsSync(new URL(`../../../../assets/${folder}/${drawingOf(entry)}.sprite.json`, import.meta.url))), entry.id).toBe(true);
  });
  it('keeps what an enemy can do beside the enemies, and the parts of a land beside the places', () => {
    expect([ruleGroupOf('combat_ability')?.id, ruleGroupOf('zone')?.id, ruleGroupOf('sea')?.id]).toEqual(['enemies', 'places', 'places']);
    const ability = first('combat_ability'), warning = RULE_FACTS.combat_ability!.find(({ path }) => path === 'windUpTicks')!, short = withFact(ability, warning, 0);
    expect(shownFact(short, warning), 'half a second is the least a player needs').toBe(.5); expect(() => parseContentDefinition('combat_ability', short)).not.toThrow();
    const zone = { id: 'zone:test', kind: 'zone', schemaVersion: 1, name: 'Test', space: 'space:topside', levels: [3, 8], biome: 'moor', areas: [[[0, 0], [4, 0], [4, 4]]] } as never;
    expect(withFact(zone, RULE_FACTS.zone![0]!, 5)).toMatchObject({ levels: [5, 8] }); expect(() => parseContentDefinition('zone', withFact(zone, RULE_FACTS.zone![1]!, 9))).not.toThrow();
  });
  it('writes every number so that the world can read it, and shows again what was written', () => {
    for (const entry of ALL) for (const fact of RULE_FACTS[entry.kind] ?? []) { const now = shownFact(entry, fact); if (now === null) continue; const next = withFact(entry, fact, now + fact.step); expect(shownFact(next, fact), `${entry.id} ${fact.path}`).toBeCloseTo(now + fact.step, 3); expect(typeof (next as never as object), entry.id).toBe('object'); }
    const crop = first('crop'), enemy = first('enemy'); for (const [entry, path] of [[crop, 'growthTicks'], [enemy, 'health']] as const) { const fact = RULE_FACTS[entry.kind]!.find(one => one.path === path)!; expect(() => parseContentDefinition(entry.kind, withFact(entry, fact, shownFact(entry, fact)! + 1))).not.toThrow(); }
    const health = RULE_FACTS.enemy!.find(({ path }) => path === 'health')!; expect(shownFact(withFact(enemy, health, -5), health)).toBe(1);
  });
  it('keeps a shop in order', () => {
    const shop = first('shop', ({ offers }) => offers.length > 2), [a, b] = shop.offers.map(({ item }) => item); expect(movedOffer(shop, b!, -1).offers.slice(0, 2).map(({ item }) => item)).toEqual([b, a]); expect(movedOffer(shop, a!, -1)).toBe(shop);
    expect(withOffer(shop, a!)).toBe(shop); expect(withoutOffer(shop, a!).offers.some(({ item }) => item === a)).toBe(false); expect(() => parseContentDefinition('shop', withoutOffer(shop, a!))).not.toThrow();
  });
  it('never leaves a group of loot empty, and gives a new entry a name of its own', () => {
    const loot = first('loot', ({ groups }) => groups.some(({ entries }) => entries.length > 0)), group = loot.groups.find(({ entries }) => entries.length > 0)!; let left = loot; for (const { id } of group.entries) left = withoutLootEntry(left, group.id, id); expect(left.groups.find(({ id }) => id === group.id)!.entries).toHaveLength(1);
    const more = withMoreLoot(withMoreLoot(loot, group.id, 'item:bread'), group.id, 'item:bread'), made = more.groups.find(({ id }) => id === group.id)!.entries; expect(new Set(made.map(({ id }) => id)).size).toBe(group.entries.length + 2); expect(() => parseContentDefinition('loot', more)).not.toThrow();
    const heavy = withLootEntry(more, group.id, made.at(-1)!.id, entry => ({ ...entry, weight: 3 })).groups.find(({ id }) => id === group.id)!; expect(lootChance(heavy, heavy.entries.at(-1)!)).toBeCloseTo(3 / heavy.entries.reduce((sum, { weight }) => sum + weight, 0)); expect([percentWords(1), percentWords(.25), percentWords(.004), percentWords(0)]).toEqual(['Always', '25%', '1 in 250', 'Never']);
  });
});
