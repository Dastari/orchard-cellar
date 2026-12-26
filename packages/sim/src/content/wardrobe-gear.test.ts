import { FORMER_BENCH_RECIPES } from '../recipe-sources.js';
import { recipeWays } from '../recipe-ways.js';
import { describe, expect, it } from 'vitest';
import { MAIN_HAND_SELECTED_SLOT } from '../container-addressing.js';
import { compileEquipmentLoadout } from '../equipment-loadout.js';
import { focuses } from '../pixel-magic.js';
import { bootstrapContentRegistry } from './bootstrap-registry.js';
import { MAX_ITEM_LEVEL } from './definitions.js';
import { WEAPON_SET } from '../weapon-set.fixture.js';

// The pieces of the wardrobe as items (wiki: Roadmap/Mix and Match Wardrobe, W4).
const registry = bootstrapContentRegistry();
const gear = [...registry.items.values()].filter(item => item.equip?.itemLevel !== undefined && !item.tags.includes('content.hearth') && !WEAPON_SET.has(item.id.slice('item:'.length)));
const item = (kind: string) => registry.items.get(`item:${kind}` as never)!;
const armour = (kind: string): number => item(kind).modifiers?.find(({ target }) => target === 'armor')?.value ?? 0;

describe('wardrobe gear', () => {
  it('has an item level and one stack for every piece', () => {
    expect(gear).toHaveLength(201);
    for (const piece of gear) {
      expect(piece.equip!.itemLevel, piece.id).toBeGreaterThanOrEqual(1);
      expect(piece.equip!.itemLevel, piece.id).toBeLessThanOrEqual(MAX_ITEM_LEVEL);
      expect(piece.maxStack, piece.id).toBe(1);
    }
  });

  it('can make every piece from things that a player can get today', () => {
    const made = new Map([...registry.recipes.values()].map(recipe => [recipe.output.item as string, recipe]));
    const found = new Set<string>();
    for (const loot of registry.loots.values()) for (const group of loot.groups) for (const entry of group.entries) if ('item' in entry.target) found.add(entry.target.item);
    for (const process of registry.processes.values()) for (const output of process.outputs) found.add(output.item);
    for (const crop of registry.crops.values()) found.add(crop.harvestItem);
    for (const shop of registry.shops.values()) for (const offer of shop.offers) found.add(offer.item);
    for (const encounter of registry.encounters.values()) for (const drop of encounter.reward.drops) if (drop.chanceBasisPoints > 0) found.add(drop.item);
    // The delve pays this out at its end (`takeDelveEssence` of the world).
    found.add('item:arcane_essence');
    const reachable = (id: string, above: readonly string[] = []): boolean => {
      if (found.has(id)) return true;
      const recipe = made.get(id); if (recipe === undefined || above.includes(id)) return false;
      const inputs = recipe.recipeKind === 'shaped' ? recipe.pattern.flat().flatMap(cell => cell === null ? [] : [cell]) : recipe.inputs.map(input => input.item);
      return inputs.every(input => reachable(input, [...above, id]));
    };
    const ways = recipeWays(registry);
    for (const piece of gear) {
      const recipe = made.get(piece.id);
      if (recipe?.requiresKnowledge) {
        expect(FORMER_BENCH_RECIPES, piece.id).toContain(recipe.id.slice(7));
        expect(ways.get(recipe.id)!.length, piece.id).toBeGreaterThan(0);
      }
      expect(recipe !== undefined && reachable(piece.id), piece.id).toBe(true);
    }
  });

  it('gives as many effects as the rarity allows, besides the strength every such piece has', () => {
    const effects = { poor: 0, common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 3 };
    const base = (id: string): boolean => /\.(armor|power|mana)$/.test(id);
    for (const piece of gear) expect((piece.modifiers ?? []).filter(({ id }) => !base(id)), piece.id).toHaveLength(effects[piece.quality]);
  });

  it('keeps crafted pieces for catching up: common ones never pass the common Hearth set', () => {
    for (const slot of ['head', 'body', 'legs', 'feet', 'hands']) for (const piece of gear) {
      if (piece.equip!.slot !== slot || piece.quality !== 'common') continue;
      expect(armour(piece.id.slice('item:'.length)), piece.id).toBeLessThanOrEqual(armour(`hearth_common_${slot}`));
    }
    const sword = item('hearth_common_sword'), perTick = (kind: typeof sword): number => kind.combat!.baseDamageCenti / kind.tool!.swingTicks!;
    for (const piece of gear) if (piece.combat?.attackKind === 'melee') expect(perTick(piece), piece.id).toBeLessThanOrEqual(perTick(sword) * 1.05);
  });

  it('is stronger in metal than in leather, and in leather than in cloth, at the same level', () => {
    expect(armour('iron_cuirass')).toBeGreaterThan(armour('studded_jerkin'));
    expect(armour('studded_jerkin')).toBeGreaterThan(armour('chef_jacket'));
  });

  it('counts a quiver while the bow is drawn and a focus while it is selected', () => {
    const cell = (index: number, itemKind: string) => ({ container: 'equipment', index, itemKind, quantity: 1, durability: 100 });
    const total = (target: string, inventory: ReturnType<typeof cell>[], bowDrawn = false): number => compileEquipmentLoadout({
      registry, inventory, selectedSlot: MAIN_HAND_SELECTED_SLOT, trainedRanks: {}, bowDrawn,
    }).modifiers.filter(modifier => modifier.target === target).reduce((sum, { value }) => sum + value, 0);
    expect(total('rangedPower', [cell(3, 'bow_long'), cell(5, 'quiver_hunter')], true)).toBe(190);
    expect(total('armor', [cell(3, 'bow_long'), cell(5, 'hearth_common_shield')], true)).toBe(0);
    expect(total('maxMana', [cell(3, 'staff_crook')])).toBe(325);
  });

  it('casts spells with every staff, wand and spell book, and with nothing else', () => {
    const tagged = [...registry.items.values()].flatMap(({ id, tags, equip }) => {
      const hands = tags.includes('magic.staff') ? 2 : tags.includes('magic.wand') ? 1 : 0;
      return hands === 0 ? [] : [[id.slice('item:'.length), { hands, tier: Math.floor((equip?.itemLevel ?? 0) / 10) }]];
    });
    expect(Object.fromEntries(tagged)).toEqual(focuses);
    expect(tagged).toHaveLength(17);
  });
});
