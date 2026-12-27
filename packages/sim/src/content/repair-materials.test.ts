import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './bootstrap-registry.js';
import { repairMaterials } from './repair-materials.js';
import { runtimeDurabilityDefinition } from './runtime.js';

const registry = bootstrapContentRegistry();
const cost = (kind: string, left: number) => {
  const full = runtimeDurabilityDefinition(registry, kind)!.maximum;
  return Object.fromEntries((repairMaterials(registry, kind, Math.round(full * left)) ?? []).map(({ itemKind, count }) => [itemKind, count]));
};

describe('what a repair costs', () => {
  it('takes the worn share of the original materials, rounded up for each', () => {
    // Three bars and two sticks make the pick.
    expect(cost('silver_pickaxe', 0)).toEqual({ silver_bar: 3, stick: 2 });
    expect(cost('silver_pickaxe', 0.5)).toEqual({ silver_bar: 2, stick: 1 });
    expect(cost('silver_pickaxe', 1 / 3)).toEqual({ silver_bar: 2, stick: 2 });
    expect(cost('silver_pickaxe', 0.99)).toEqual({ silver_bar: 1, stick: 1 });
    expect(cost('silver_pickaxe', 1)).toEqual({});
  });

  it('never asks for more than a new one, and never for a worn thing', () => {
    for (const item of registry.items.values()) {
      if (item.durability === undefined) continue;
      const kind = item.id.slice('item:'.length);
      const all = repairMaterials(registry, kind, 0)!, half = repairMaterials(registry, kind, item.durability.max / 2)!;
      expect(all.length, kind).toBeGreaterThan(0);
      for (const [index, part] of all.entries()) {
        expect(registry.items.has(`item:${part.itemKind}`), part.itemKind).toBe(true);
        expect(half[index]!.count).toBe(Math.max(1, Math.ceil(part.count / 2)));
        expect(registry.items.get(`item:${part.itemKind}`)!.durability, `${kind} needs ${part.itemKind}`).toBeUndefined();
      }
    }
  });

  it('counts a weapon that went into a better one as its own materials', () => {
    expect(cost('hearth_rare_sword', 0)).toEqual({ ashwood: 4, iron_bar: 3, basalt: 4, stone: 2, stick: 1 });
  });

  it('asks for the named pieces where nobody can make the thing', () => {
    expect(cost('dawn_sword', 0)).toEqual({ gold_bar: 5 });
    expect(cost('dawn_sword', 0.5)).toEqual({ gold_bar: 3 });
  });

  it('has no price for what does not wear', () => {
    expect(repairMaterials(registry, 'wood', 0)).toBeNull();
  });
});
