import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseGearSetDefinition } from './content/definitions.js';
import { compileEquipmentLoadout } from './equipment-loadout.js';
import { afterResistance, gearSetModifiers, wornGearSets } from './gear-sets.js';
import { EQUIPMENT_SLOTS } from './inventory-layout.js';

const registry = bootstrapContentRegistry(), sets = [...registry.gearSets.values()];
const set = registry.gearSets.get('gear_set:winterhide')!;
const slotOf = (id: string): number => EQUIPMENT_SLOTS.find(slot => slot.requiredTags.some(tag => registry.items.get(id as never)!.tags.includes(tag)))!.index;
const wearing = (ids: readonly string[], target: string): number => compileEquipmentLoadout({ registry, selectedSlot: 0, trainedRanks: {},
  inventory: ids.map(id => ({ container: 'equipment', index: slotOf(id), itemKind: id.slice('item:'.length), quantity: 1 })) }).modifiers.filter(modifier => modifier.target === target).reduce((sum, { value }) => sum + value, 0);

describe('sets of clothes', () => {
  it('hold only pieces that can be worn together', () => {
    expect(sets.length).toBeGreaterThan(0);
    for (const { id, pieces } of sets) expect(new Set(pieces.map(slotOf)).size, id).toBe(pieces.length);
  });
  it('are in one set at most', () => {
    const pieces = sets.flatMap(({ pieces }) => pieces);
    expect(new Set(pieces).size).toBe(pieces.length);
  });
  it('give nothing for one piece, and every step that is reached for more', () => {
    const ids = (count: number): string[] => gearSetModifiers(sets, new Set(set.pieces.slice(0, count))).map(({ id }) => id.split('.')[1]!);
    expect(ids(1)).toEqual([]);
    expect(ids(2)).toEqual(['2']);
    expect(ids(6)).toEqual(['2', '4', '6', '6']);
    expect(wornGearSets(sets, new Set([set.pieces[0]!]))[0]!.count).toBe(1);
  });
  it('count for the one who wears them, on top of what each piece does', () => {
    const own = (count: number): number => set.pieces.slice(0, count).flatMap(id => registry.items.get(id)!.modifiers ?? []).filter(({ target }) => target === 'coldResist').reduce((sum, { value }) => sum + value, 0);
    expect(wearing(set.pieces.slice(0, 1), 'coldResist')).toBe(own(1));
    expect(wearing(set.pieces.slice(0, 2), 'coldResist')).toBe(own(2) + 800);
    expect(wearing(set.pieces, 'maxHealth')).toBe(4000);
  });
  it('never protect wholly', () => {
    for (const { pieces } of sets) for (const target of ['coldResist', 'heatResist', 'poisonResist']) expect(wearing(pieces, target)).toBeLessThanOrEqual(7500);
    expect(afterResistance(1000, 7500)).toBe(250);
    expect(afterResistance(1000, 99_999)).toBe(250);
    expect(afterResistance(1, 7500)).toBe(1);
    expect(afterResistance(1000, -500)).toBe(1000);
  });
  it('refuse steps out of order, double pieces and bonuses above the limits', () => {
    const row = JSON.parse(JSON.stringify(set)) as { pieces: string[]; bonuses: { worn: number; modifiers: { value: number }[] }[] };
    const broken = (change: (copy: typeof row) => void) => () => { const copy = structuredClone(row); change(copy); return parseGearSetDefinition(copy); };
    expect(broken(() => {})).not.toThrow();
    expect(broken(copy => { copy.bonuses[1]!.worn = 2; })).toThrow('worn');
    expect(broken(copy => { copy.bonuses[2]!.worn = 7; })).toThrow('worn');
    expect(broken(copy => { copy.pieces[1] = copy.pieces[0]!; })).toThrow('once');
    expect(broken(copy => { copy.bonuses[0]!.modifiers[0]!.value = 9000; })).toThrow('limits');
  });
});
