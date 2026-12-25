import { describe, expect, it } from 'vitest';
import { eliteAbility, eliteBalance, ELITE_BALANCE_ROWS, eliteReward } from './combat-elite.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseCombatAbilityFields } from './content/combat-ability-definition.js';

const registry = bootstrapContentRegistry(), balance = eliteBalance(registry);
const place = (slot: number, more: object = {}) => ({ campId: 'camp', slot, generation: 1n, seed: 7, biome: 'moor', ...more });
describe('elites', () => {
  it('reads every number from the balance rows', () => {
    for (const id of Object.values(ELITE_BALANCE_ROWS)) expect(registry.balances.get(`balance:${id}`), id).toMatchObject({ kind: 'balance', group: 'combat.elites' });
    const rows = new Map(registry.balances); rows.set('balance:elite_chance', { ...registry.balances.get('balance:elite_chance')!, value: 0 } as never);
    expect(eliteBalance({ balances: rows } as never).chance).toBe(0);
  });
  it('are as rare as the row says, the same for everybody, and all kinds of them come', () => {
    const drawn = Array.from({ length: 20_000 }, (_, slot) => eliteAbility(registry, place(slot))?.id), elites = drawn.filter(id => id !== undefined);
    expect(elites.length).toBeGreaterThan(20_000 * balance.chance / 10_000 * 0.85); expect(elites.length).toBeLessThan(20_000 * balance.chance / 10_000 * 1.15);
    expect(new Set(elites).size).toBe([...registry.combatAbilities.values()].filter(row => row.elite !== undefined && (row.elite.biomes ?? ['moor']).includes('moor')).length); expect(new Set(elites).size).toBeGreaterThan(2);
    const at = drawn.findIndex(id => id !== undefined);
    expect(eliteAbility(registry, place(at))?.id).toBe(drawn[at]);
    expect(Array.from({ length: 40 }, (_, life) => eliteAbility(registry, place(at, { generation: BigInt(life + 2) }))).filter(row => row !== null).length).toBeLessThan(10);
  });
  it('are only where a zone is, and an ability only in its own kind of land', () => {
    const [own] = [...registry.combatAbilities.values()].filter(row => row.elite !== undefined), all = Array.from({ length: 500 }, (_, slot) => slot);
    expect(all.every(slot => eliteAbility(registry, place(slot, { biome: undefined })) === null)).toBe(true);
    const snow = { ...registry, combatAbilities: new Map([[own!.id, { ...own!, elite: { title: 'Cold', biomes: ['snow'] } }]]) };
    expect(all.some(slot => eliteAbility(snow, place(slot)) !== null)).toBe(false);
    expect(all.some(slot => eliteAbility(snow, place(slot, { biome: 'snow' })) !== null)).toBe(true);
  });
  it('pay more, by what they are of their camp', () => {
    const drop = { itemKind: 'stone', minimum: 1, maximum: 1, chanceBasisPoints: 500 }, reward = { revision: 'r', combatExperience: 40, drops: [drop] };
    expect(eliteReward(balance, reward, 0, 4)).toBe(reward);
    expect(eliteReward(balance, reward, 1, 4)).toEqual({ revision: 'r+elite1', combatExperience: 60, drops: [drop, drop] });
    expect(eliteReward(balance, { ...reward, drops: Array.from({ length: 12 }, () => drop) }, 1, 1).drops).toHaveLength(16);
  });
  it('has its word before the name in the ability, and refuses a list of nothing', () => {
    const row: Record<string, unknown> = { ...registry.combatAbilities.get('combat_ability:elite_stomp')! };
    for (const key of ['id', 'kind', 'schemaVersion']) delete row[key];
    expect(parseCombatAbilityFields(row as never).elite).toEqual({ title: 'Heavy' });
    expect(() => parseCombatAbilityFields({ ...row, elite: { title: 'Heavy', biomes: [] } } as never)).toThrow('biomes');
  });
});
