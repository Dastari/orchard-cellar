import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { effectsReplacedBy, type PlayerEffectState } from './effects.js';
import { runtimeEffectDefinition } from './content/runtime.js';
import { parseEffectContentDefinition } from './content/world-definition.js';
import { POTION_PAUSE_TICKS, potionRefusal, restoredVitals } from './potions.js';

const registry = bootstrapContentRegistry(), natureOf = (kind: string) => runtimeEffectDefinition(registry, kind);
const FULL = { maxHealthCenti: 10_000, maxManaCenti: 10_000, maxVigourCenti: 10_000 }, HURT = { healthCenti: 3_000, manaCenti: 10_000, vigourCenti: 9_000 };
const drunk = (effectKind: string, appliedTick: bigint): PlayerEffectState => ({ id: 1n, effectKind, stacks: 1, appliedTick, expiresTick: appliedTick + BigInt(natureOf(effectKind)!.durationTicks) });
const refused = (kind: string, tick: bigint, ...effects: readonly PlayerEffectState[]) => potionRefusal(kind, effects, tick, natureOf, HURT, FULL);

describe('potions', () => {
  it('give at once, never above the most', () => {
    expect(restoredVitals(HURT, { healthCenti: 1_500 }, FULL)).toEqual({ ...HURT, healthCenti: 4_500 });
    expect(restoredVitals(HURT, { vigourCenti: 7_500 }, FULL).vigourCenti).toBe(10_000);
    expect(restoredVitals({ ...HURT, healthCenti: 12_000 }, { healthCenti: 1_500 }, FULL).healthCenti).toBe(12_000);
  });
  it('wait twenty seconds for each other, whichever they are', () => {
    const last = drunk('health_potion_minor', 100n);
    expect(refused('vigour_potion_minor', 100n + POTION_PAUSE_TICKS - 1n, last)).toBe('potion_too_soon'); expect(refused('vigour_potion_minor', 100n + POTION_PAUSE_TICKS, last)).toBeNull();
  });
  it('stay in the bag when they would do nothing', () => {
    expect(refused('mana_potion_minor', 0n)).toBe('potion_not_needed'); expect(refused('health_potion_minor', 0n)).toBeNull();
    expect(refused('warming_potion_minor', 1_000n, drunk('warming_potion_greater', 0n))).toBe('potion_weaker');
    // Another kind of guard is wanted for another place, however weak.
    expect(refused('cooling_potion_minor', 1_000n, drunk('warming_potion_greater', 0n))).toBeNull();
    expect(refused('orchard_tea', 0n, drunk('health_potion_minor', 0n))).toBeNull();
  });
  it('never add up: one of each group, beside a meal and a drink', () => {
    const others = ['warming_potion_minor', 'mending_potion_minor', 'orchard_tea'].map((kind) => drunk(kind, 0n));
    expect(effectsReplacedBy(others, 'long_cooling_potion_greater', natureOf).map(({ effectKind }) => effectKind)).toEqual(['warming_potion_minor']);
    expect(effectsReplacedBy(others, 'orchard_tea', natureOf)).toEqual([]);
  });
  it('last half as long again with Clear Spirit', () => {
    for (const line of ['mending', 'warming', 'cooling']) for (const size of ['minor', 'standard', 'greater']) {
      const plain = natureOf(`${line}_potion_${size}`)!, long = natureOf(`long_${line}_potion_${size}`)!;
      expect(long.durationTicks).toBe(plain.durationTicks * 1.5); expect(long.modifiers.map(({ value }) => value)).toEqual(plain.modifiers.map(({ value }) => value)); expect(long.potion).toEqual(plain.potion);
    }
  });
  it('says what is wrong with a potion', () => {
    const row = { id: 'effect:test', kind: 'effect', schemaVersion: 1, name: 'Test', maxStacks: 1, durationTicks: 1, modifiers: [] };
    expect(() => parseEffectContentDefinition({ ...row, potion: { group: 'luck', strength: 0 } })).toThrow('expected one of restore');
    expect(() => parseEffectContentDefinition({ ...row, potion: { group: 'restore', strength: 3 } })).toThrow('expected 0, 1 or 2');
  });
});

describe('ways to learn a mixture', () => {
  it('has a leaflet with a seller for everything that is taught, and teaches nothing else', async () => {
    const { TAUGHT_MIXTURES } = await import('./alchemy.js');
    const sold = new Set([...registry.shops.values()].flatMap(({ offers }) => offers.map(({ item }) => item as string)));
    const taught = [...registry.items.values()].filter(({ id }) => sold.has(id)).flatMap(({ onUse }) => onUse.flatMap(({ effects }) => effects.flatMap((effect) => 'learnRecipes' in effect ? effect.learnRecipes : []))).filter((id) => id.startsWith('mixture:'));
    expect(taught.map((id) => id.slice(8)).sort()).toEqual([...TAUGHT_MIXTURES].sort());
  });
});
