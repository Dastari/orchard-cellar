import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './bootstrap-registry.js';

// Owner decisions Craft-D2 / Prog-D1 (2026-09-24): every crafting material with icon art is
// in the game, even before it has a world source (tagged material.pending_source).
const registry = bootstrapContentRegistry();
const items = [...registry.items.values()];
const iconOf = (id: string) => registry.items.get(id as never)?.icon?.asset;

describe('materials foundation', () => {
  it('shows Fiber as fiber, not the bone it was cut from (BUG-035)', () => {
    expect(iconOf('item:fiber')).toBe('icon_craft_fiber');
    expect(iconOf('item:fiber')).not.toBe(iconOf('item:bone'));
    expect(iconOf('item:fiber')).not.toBe('item_cf_fiber');
  });

  it('gives every pending-source material its own icon', () => {
    const materials = items.filter((item) => item.tags.some((tag) => tag.startsWith('material.')));
    for (const item of materials) expect(item.icon?.asset, item.id).toBeTruthy();
    const pending = materials.filter((item) => item.tags.includes('material.pending_source'));
    expect(pending.length).toBeGreaterThan(0);
    expect(new Set(pending.map((item) => item.icon!.asset)).size).toBe(pending.length);
  });

  it('gives every pending-source material a use in a recipe or process', () => {
    const recipes = [...registry.recipes.values()];
    const used = new Set<string>(recipes.flatMap((recipe): string[] => recipe.recipeKind === 'shaped'
      ? recipe.pattern.flat().filter((cell) => cell !== null)
      : recipe.inputs.map((input) => input.item)));
    for (const process of registry.processes.values()) for (const input of [process.input, ...(process.moreInputs ?? [])]) used.add(input.item);
    for (const machine of registry.machines.values()) if (machine.item !== undefined) used.add(machine.item);
    const unused = items.filter((item) => item.tags.includes('material.pending_source') && !used.has(item.id)).map((item) => item.id);
    // Raw drops that feed planned alchemy, enchanting and gear recipes (Magic and Journeyman trees), and the four valuables that are only found.
    expect(unused.sort()).toEqual([
      'item:black_candle', 'item:chitin', 'item:harbour_seal', 'item:ichor_vial', 'item:jade_owl', 'item:marble_bust', 'item:pearl_string',
      'item:shell', 'item:sinew', 'item:slime_gel', 'item:warden_heartstone',
    ]);
  });

  it('gets hide, fat, bone and feathers from hunting, and coal and tin from mining', () => {
    const dropsOf = (id: string) => registry.loots.get(id as never)!.groups.flatMap((group) => (
      group.entries.flatMap((entry) => 'item' in entry.target ? [entry.target.item as string] : [])));
    expect(dropsOf('loot:wildlife_cow')).toEqual(['item:raw_beef', 'item:raw_hide', 'item:animal_fat', 'item:bone']);
    for (const bird of ['chicken', 'rooster', 'duck', 'goose']) expect(dropsOf(`loot:wildlife_${bird}`)).toContain('item:feather');
    expect(dropsOf('loot:mining_rock_large')).toContain('item:coal');
    expect(dropsOf('loot:mining_rock_large')).toContain('item:spider_silk');
    expect(dropsOf('loot:mining_ore_copper')).toContain('item:tin_ore');
    expect(dropsOf('loot:fishing_pool')).toContain('item:scale');
    // Leather is tanned from raw hide, never found on an animal (Craft-D2).
    for (const id of registry.loots.keys()) if (id.startsWith('loot:wildlife_')) expect(dropsOf(id)).not.toContain('item:leather');
  });
});
