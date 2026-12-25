import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, rollLoot, weaponKindOf } from './index.js';
import { MAX_ITEM_LEVEL } from './content/definitions.js';
import { WEAPON_SET } from './weapon-set.fixture.js';

/** The weapons of the game as a set (wiki: Systems/Weapon Kinds). */
const registry = bootstrapContentRegistry(), items = [...registry.items.values()].filter(item => !item.retired), short = (id: string) => id.slice(id.indexOf(':') + 1);
const armed = items.filter(item => item.combat?.kind !== undefined || item.shield?.kind !== undefined), kindOf = (id: string) => short(weaponKindOf(registry, short(id))!.id);
const made = new Set([...registry.recipes.values()].filter(recipe => !recipe.retired).map(recipe => recipe.output.item)), found = registry.loots.get('loot:delve_weapon')!.groups.flatMap(group => group.entries);
const byKind = new Map<string, typeof armed>(); for (const item of armed) byKind.set(kindOf(item.id), [...byKind.get(kindOf(item.id)) ?? [], item]);

describe('the weapons of the game', () => {
  it('has something plain to begin with, something fine and something legendary of every main kind', () => {
    // A round shield, the plain bow and the sword have their legendary piece from the hearth; a sling is a child's weapon.
    for (const kind of registry.weaponKinds.keys()) {
      if (short(kind) === 'sling') continue; const ranks = byKind.get(short(kind))!.map(item => item.quality ?? 'common');
      expect(ranks.some(rank => rank === 'common'), `${kind} plain`).toBe(true); expect(ranks.some(rank => /^(uncommon|rare|epic)$/.test(rank)), `${kind} fine`).toBe(true); expect(ranks, `${kind} legendary`).toContain('legendary');
    }
  });
  it('has an item level, one stack and as many effects as the quality allows for each of the set', () => {
    const effects = { poor: 0, common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 3 }, set = armed.filter(item => WEAPON_SET.has(short(item.id))); expect(set).toHaveLength(WEAPON_SET.size); expect(WEAPON_SET.size).toBe(70);
    for (const item of set) {
      expect(item.equip!.itemLevel, item.id).toBeGreaterThanOrEqual(1); expect(item.equip!.itemLevel, item.id).toBeLessThanOrEqual(MAX_ITEM_LEVEL); expect(item.maxStack, item.id).toBe(1);
      expect((item.modifiers ?? []).filter(({ id }) => !/\.(armor|power|mana)$/.test(id)), item.id).toHaveLength(effects[item.quality ?? 'common']);
    }
  });
  it('lets everybody make every weapon that is not a legend, and hides the others in the Delves', () => {
    const treasure = new Set(found.map(entry => 'item' in entry.target! ? entry.target.item : ''));
    for (const item of armed) expect(made.has(item.id) !== treasure.has(item.id), item.id).toBe(true);
    for (const id of treasure) expect(registry.items.get(id as `item:${string}`)?.quality).toBe('legendary');
  });
  it('gives a legend for about one won Delve in ten, one at a time', () => {
    const rolls = Array.from({ length: 4000 }, (_, run) => rollLoot(registry.loots, { lootId: 'loot:delve_weapon', seedParts: ['test', 'player', run] }).drops), hits = rolls.filter(drops => drops.length > 0);
    expect(hits.length / rolls.length).toBeGreaterThan(.08); expect(hits.length / rolls.length).toBeLessThan(.12); expect(Math.max(...hits.map(drops => drops.length))).toBe(1);
    expect(new Set(hits.map(([drop]) => drop!.itemKind)).size).toBe(found.length);
  });
  it('asks for nothing that nobody can find, and has a set for the last lands before the legends', () => {
    for (const item of armed) {
      const recipe = [...registry.recipes.values()].find(entry => entry.output.item === item.id && entry.recipeKind === 'shaped'); if (recipe?.recipeKind !== 'shaped') continue;
      for (const id of recipe.pattern.flat()) if (id !== null) expect(registry.items.get(id)!.tags, `${item.id} needs ${id}`).not.toContain('material.pending_source');
    }
    const epic = new Set(armed.filter(item => item.quality === 'epic' && (item.equip?.itemLevel ?? 0) >= 42 && made.has(item.id)).map(item => kindOf(item.id)));
    for (const kind of registry.weaponKinds.keys()) if (!['sling', 'bow', 'round_shield'].includes(short(kind))) expect(epic, kind).toContain(short(kind));
  });
  it('has a pattern of its own for every recipe, so that nothing hides behind another thing', () => {
    const trimmed = (pattern: readonly (readonly (string | null)[])[]): string => {
      const rows = pattern.filter(row => row.some(cell => cell !== null)), used = rows[0]!.map((_, column) => rows.some(row => (row[column] ?? null) !== null)), from = used.indexOf(true), to = used.lastIndexOf(true);
      return JSON.stringify(rows.map(row => row.slice(from, to + 1)));
    };
    const seen = new Map<string, string>(), same: string[] = [];
    for (const recipe of registry.recipes.values()) if (recipe.retired !== true && recipe.recipeKind === 'shaped') { const key = `${trimmed(recipe.pattern)} ${JSON.stringify(recipe.stationRequirement ?? null)}`, other = seen.get(key); if (other !== undefined) same.push(`${other} = ${recipe.id}`); seen.set(key, recipe.id); }
    expect(same).toEqual([]);
  });
  it('can be mended with something one can get, and never sells for more than its parts', () => {
    for (const item of armed) {
      const mend = item.durability?.repairMaterial; if (item.combat !== undefined) expect(mend === undefined ? undefined : registry.items.has(mend), item.id).toBe(true);
      const recipe = [...registry.recipes.values()].find(entry => entry.output.item === item.id && entry.recipeKind === 'shaped'); if (recipe?.recipeKind !== 'shaped') continue;
      const parts = recipe.pattern.flat().reduce((sum, id) => sum + (id === null ? 0 : registry.items.get(id)!.economy?.sell ?? 0), 0); expect(item.economy?.sell ?? 0, item.id).toBeLessThanOrEqual(parts);
    }
  });
  it('throws knives that lie on the ground afterwards', () => {
    for (const item of byKind.get('throwing_knives')!) expect(item.ranged).toEqual({ ammunition: 'item:throwing_knife', projectile: 'arrow' });
    expect(registry.items.get('item:throwing_knife')?.tags).toEqual(['item.ammo', 'ammo.knife']);
  });
});
