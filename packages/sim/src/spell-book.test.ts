import { expect, it } from 'vitest';
import { bootstrapContentDefinitions, bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseContentDefinition } from './content/definitions.js';
import type { ContentRegistry } from './content/registry.js';
import { spellDefinitionIssues, type SpellContentDefinition } from './content/spell-definition.js';
import { isProtectedPlace } from './protected-places.js';
import { primerLevel, primerNote, spellBook, trainedSpellNumbers } from './spell-book.js';
import { SPELL_BUDGET, spellBudgetIssues } from './spell-budget.js';
import { runtimeSkillPurchaseRejection, skillExperienceForLevel, skillNodesForTrack } from './skill-trees.js';

const registry = bootstrapContentRegistry();
it('uses the existing curve, branch prerequisites, point spending and rank caps', () => {
  const state = { experience: 99n, spentPoints: 0, bonusPoints: 0, ranks: {} };
  const buy = (id: string) => runtimeSkillPurchaseRejection(registry, id, state);
  expect(buy('magic_fire_mastery')).toBe('skill_level_required');
  state.experience++;
  expect(buy('magic_fire_mastery')).toBeNull();
  state.spentPoints++;
  expect(buy('magic_rain_mastery')).toBe('skill_points_required');
  state.experience = skillExperienceForLevel(3);
  state.ranks = { magic_fire_mastery: 1 };
  expect(buy('magic_fire_refund')).toBeNull();
  expect(buy('magic_wisp_refund')).toBe('skill_not_connected');
  state.ranks = { magic_wisp_mastery: 1 };
  expect(buy('magic_wisp_mastery')).toBe('skill_rank_maxed');
});

const book = spellBook(registry), fire = book.spells.get('fire')!;
const trained = (of: ContentRegistry, ranks: Record<string, number>, spell: string) => trainedSpellNumbers(of, ranks, book.spells.get(spell)!);

const FIRST = ['fire', 'rain', 'wisp'];
it('keeps the first three spells exactly as they were before they had rows', () => {
  expect([...book.spells].filter(([id]) => FIRST.includes(id)).map(([id, { name, price, cooldownTicks, castTicks, target, icon }]) => [id, name, price.manaCenti, cooldownTicks, castTicks, target.kind, target.range, icon])).toEqual([
    ['fire', 'Firebolt', 1200, 28, 6, 'enemy', 224, 'magic_fire_mastery'], ['rain', 'Summon Rain', 2400, 60, 6, 'tile', 208, 'magic_rain_mastery'],
    ['wisp', 'Wisp Light', 800, 40, 6, 'self', undefined, 'magic_wisp_mastery']]);
  expect([...book.primers]).toEqual([['aether_primer', ['fire', 'rain', 'wisp']], ['flame_wall_book', ['flame_wall']], ['wayfarer_charms', ['warm_breeze', 'calm']], ['thunderhead_book', ['thunderhead']], ['lamp_charms', ['lift', 'hanging_lantern']], ['river_charms', ['fair_wind', 'root_bridge']], ['shelter_charms', ['arrow_shell', 'mist_veil', 'stone_skin']], ['ground_charms', ['spirit_friend', 'quake']], ['daybreak_book', ['daybreak']], ['mirror_charms', ['chain_of_light', 'mirror']], ['starfall_book', ['starfall']]]);
  expect([...book.scrolls]).toEqual([['warm_breeze_scroll', 'warm_breeze'], ['fair_wind_scroll', 'fair_wind'], ['arrow_shell_scroll', 'arrow_shell'], ['root_bridge_scroll', 'root_bridge'], ['mist_scroll', 'mist_veil'], ['wisp_scroll', 'wisp'], ['lantern_scroll', 'hanging_lantern'], ['mend_scroll', 'mend'], ['ward_scroll', 'ward'], ['calm_scroll', 'calm']]);
});
it('reads the shipped rows while the active content has none', () => {
  expect([...spellBook({ ...registry, spells: new Map() }).spells.keys()]).toEqual([...book.spells.keys()]);
});

it('preserves base casts with old, orphaned or retired skill data', () => {
  const untrained = trained(registry, {}, 'fire');
  expect(untrained).toMatchObject({ damageCenti: 900, cooldownTicks: 28, refundCenti: 0, recoveryTicks: 5 });
  expect(trained(registry, { magic_fire_refund: 3, magic_fire_mastery: 4 }, 'fire')).toEqual(untrained);
  const legacy = { ...registry, skillTrees: new Map([...registry.skillTrees].filter(([, tree]) => tree.track !== 'magic')) };
  expect(trained(legacy, { magic_fire_mastery: 1 }, 'fire')).toEqual(untrained);
});

it('applies each branch to its own spell, within the base mana and recovery budgets', () => {
  for (const spell of ['fire', 'rain', 'wisp'] as const) {
    const ranks = Object.fromEntries(skillNodesForTrack('magic')
      .filter(node => node.id.startsWith(`magic_${spell}_`)).map(node => [node.id, node.maxRank]));
    const numbers = trained(registry, ranks, spell);
    expect(numbers.recoveryTicks).toBe(2);
    if (spell === 'rain') expect(numbers).toMatchObject({ speed: 24, radiusTiles: 2, refundCenti: 600, cooldownTicks: 45 });
    if (spell === 'fire') expect(numbers).toMatchObject({ damageCenti: 1500, refundCenti: 300, cooldownTicks: 22 });
    if (spell === 'wisp') expect(numbers).toMatchObject({ durationTicks: 700, refundCenti: 150 });
    const other = spell === 'rain' ? 'wisp' : 'rain';
    expect(trained(registry, ranks, other)).toEqual(trained(registry, {}, other));
  }
});

it('gives a spell that a skill teaches its numbers at the first rank, and more for each further one', () => {
  const all = { magic_fire_mastery: 1, magic_fire_refund: 1, magic_rain_mastery: 1, magic_rain_refund: 1, magic_wisp_mastery: 1, magic_wisp_refund: 1 };
  const at = (spell: string, ranks: Record<string, number>) => trained(registry, { ...all, ...ranks }, spell);
  expect([1, 2].map(rank => at('kindle', { magic_fire_kindle: rank }).fuelTicks)).toEqual([3000, 6000]);
  expect([1, 2].map(rank => at('spark', { magic_storm_spark: rank }).targets)).toEqual([2, 3]);
  expect([1, 2, 3].map(rank => { const n = at('quicken_growth', { magic_rain_quicken: rank }); return [n.targets, n.fruitTrees]; })).toEqual([[1, 0], [3, 0], [5, 1]]);
  expect([1, 2, 3].map(rank => at('frost_shard', { magic_rain_quicken: 1, magic_rain_frost_shard: rank }).damageCenti)).toEqual([700, 900, 1100]);
  expect([1, 2, 3].map(rank => at('mend', { magic_wisp_mend: rank }).healCenti)).toEqual([1800, 2100, 2400]);
});
it('lets Focused Mind and Green Hands train every spell of their roads, after everything else', () => {
  const trains = (capability: string) => [...book.spells.values()].filter(({ training }) => training.some(row => row.capability === capability)).map(({ id }) => id);
  const of = (...roads: string[]) => [...book.spells.values()].filter(({ road, spellKind }) => spellKind !== 'taunt' && spellKind !== 'trap' && roads.includes(road)).map(({ id }) => id);
  expect(trains('magic_storm_focused_mind')).toEqual(of('fire', 'storm'));
  expect(trains('magic_rain_green_hands')).toEqual(of('rain'));
  const ranks = { magic_storm_spark: 1, magic_storm_focused_mind: 3, magic_fire_mastery: 1, magic_fire_refund: 1, magic_fire_tempo: 3 };
  expect(trained(registry, ranks, 'fire').cooldownTicks).toBe(Math.round(22 * .85));
  const green = Object.fromEntries(['mastery', 'refund', 'tempo', 'recovery', 'green_hands'].map(id => [`magic_rain_${id}`, 2]));
  expect(trained(registry, green, 'rain').manaCenti).toBe(1920);
});

it('keeps every spell within the budget of the wiki, and says where one is not', () => {
  for (const row of book.spells.values()) expect(spellBudgetIssues(row), row.id).toEqual([]);
  const row = (change: Partial<SpellContentDefinition>) => spellBudgetIssues({ ...fire, ...change });
  expect(row({ price: { manaCenti: 1000 } })).toEqual(['1.70 damage per Mana, at most 1.55']);
  expect(row({ price: { manaCenti: 12_000 } })).toEqual(['120.00 Mana, at most 100']);
  expect(row({ harms: false })).toEqual(['does damage but is not marked as harmful']);
  expect(row({ numbers: { damageCenti: 1400, slowTicks: 80, slowPercent: 60 } })).toEqual(['2.17 damage per Mana, at most 1.55']);
  expect(row({ budget: 'help' })).toEqual(['hits, heals or holds, so it needs the budget for that']);
  expect(row({ budget: 'area', numbers: { damageCenti: 800, targets: 6 } })).toEqual(['4.00 damage per Mana on all, at most 3']);
  const quiet = { harms: false, numbers: { healCenti: 1800, holdTicks: 40, targets: 3 } };
  expect(row({ ...quiet, budget: 'heal' })).toEqual(['1.50 Health per Mana, at most 1.05']);
  expect(row({ ...quiet, budget: 'hold' })).toEqual(['0.50 seconds held per Mana, at most 0.28', '1.43 of the time held, at most 0.35']);
  expect(row({ budget: 'servant', numbers: { damageCenti: 400, durationTicks: 400, strikeEveryTicks: 40 } })).toEqual(['3.33 damage per Mana, at most 1.5', 'servants would pile up']);
  expect(row({ budget: 'move', numbers: {}, harms: false, target: { kind: 'tile', range: SPELL_BUDGET.moveTiles * 16 + 16, prompt: 'a place' } })).toEqual(['6.00 tiles moved, at most 5']);
});

it('refuses a row that says too little or too much', () => {
  const rows = bootstrapContentDefinitions().filter(({ kind }) => kind === 'spell');
  for (const row of rows) expect(parseContentDefinition('spell', row)).toEqual(row);
  for (const broken of [
    { ...fire, numbers: { damageCenti: 900 } }, { ...fire, numbers: { ...fire.numbers, damge: 1 } }, { ...fire, spellKind: 'missile' },
    { ...fire, target: { kind: 'enemy', prompt: 'an enemy' } }, { ...fire, target: { kind: 'enemy', range: 224 } }, { ...fire, target: { kind: 'self', range: 16 } },
    { ...fire, target: { kind: 'object', range: 32, prompt: 'a fire' } }, { ...fire, training: [{ capability: 'combat_multishot', ranks: 1, adds: { speed: 1 } }] },
    { ...fire, training: [{ capability: 'magic_fire_mastery', ranks: 1, adds: {} }] }, { ...fire, training: [{ capability: 'magic_fire_mastery', ranks: 1 }] }, { ...fire, learn: { primer: 'aether_primer' } }, { ...fire, sparkle: true },
  ]) expect(() => parseContentDefinition('spell', broken)).toThrow();
});
it('finds what a row alone cannot tell', () => {
  const nodes = skillNodesForTrack('magic'), issues = (...change: Partial<SpellContentDefinition>[]) =>
    spellDefinitionIssues([fire, ...change.map((part, index): SpellContentDefinition => ({ ...fire, id: `spell:new_${index}`, order: 900 + index, ...part }))], nodes).map(({ path }) => path);
  expect(issues({})).toEqual([]);
  expect(issues({ order: fire.order })).toEqual(['order']);
  expect(issues({ icon: 'magic_none', learn: { skill: 'magic_none' } })).toEqual(['icon', 'learn.skill']);
  expect(issues({ learn: {} }, { training: [{ capability: 'magic_none', ranks: 1, adds: { speed: 1 } }] })).toEqual(['learn', 'training[0].capability']);
  expect(issues({ scroll: 'item:a' }, { scroll: 'item:a' }, { scroll: 'item:aether_primer' })).toEqual(['scroll', 'scroll']);
  // Each magic skill trains a spell or teaches one: a capability that no row names would do nothing.
  const used = new Set([...book.spells.values()].flatMap(({ training, learn }) => [...training.map(({ capability }) => capability as string), learn.skill]));
  for (const node of nodes) for (const capability of node.capabilities ?? []) expect(used.has(capability), capability).toBe(true);
});

it('protects Willowharbour with every room behind its doors, and nothing else', () => {
  const at = (spaceId: number, tileX = 10, tileY = 10) => isProtectedPlace(registry, spaceId, tileX, tileY);
  expect([at(0, 64, 320), at(0, 223, 479), at(0, 224, 400), at(0, 63, 400), at(0, 100, 319)]).toEqual([true, true, false, false, false]);
  const rooms = [...registry.spaces.values()].filter(({ id }) => id.startsWith('space:willow_'));
  expect(rooms.length).toBeGreaterThanOrEqual(13);
  for (const { spaceId, id } of rooms) expect(at(spaceId), id).toBe(true);
  expect([at(10_000), at(30_001)]).toEqual([false, false]);
});
it('says on a spell book who can read it, and nothing on the first primer', () => {
  expect(primerNote(book, 'flame_wall_book')).toBe('Teaches Flame Wall. You can read it from Magic level 24');
  expect([primerLevel(book, 'thunderhead_book'), primerLevel(book, 'daybreak_book'), primerLevel(book, 'aether_primer'), primerLevel(book, 'plank')]).toEqual([26, 20, 0, 0]);
  expect([primerNote(book, 'aether_primer'), primerNote(book, 'plank')]).toEqual([null, null]);
  for (const learn of [{ skill: 'magic_fire_flame_wall', level: 24 }, { primer: 'item:flame_wall_book', level: 0 }]) expect(() => parseContentDefinition('spell', { ...fire, learn })).toThrow();
});
