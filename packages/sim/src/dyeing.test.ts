import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './index.js';
import { dyedKind, dyedWay, missingForDye, splitDyedKind, takesDye, withDye } from './dyeing.js';

const registry = bootstrapContentRegistry(), dyeOf = (slug: string) => registry.dyes.get(`dye:${slug}`);
describe('dyed clothes', () => {
  it('keep one colour for each part, and nothing when all is as it was made', () => {
    const once = withDye('', 'trim', 'red'); expect(once).toBe('-/red/-/-');
    expect(withDye(once, 'lining', 'linen')).toBe('-/red/-/linen'); expect(withDye(once, 'trim', '-')).toBe('');
  });
  it('tell a kind with and without its dyes', () => {
    expect(splitDyedKind(dyedKind('greatcoat', '-/red/-/-'))).toEqual({ itemKind: 'greatcoat', dyes: '-/red/-/-' });
    expect(dyedKind('greatcoat', undefined)).toBe('greatcoat'); expect(splitDyedKind('greatcoat')).toEqual({ itemKind: 'greatcoat', dyes: '' });
  });
  it('change cloth and some leather, never metal, gems or an unknown colour', () => {
    const made = 'cloth.green/leather.brown/metal.iron/gem.ruby';
    expect(dyedWay(made, 'red/charcoal/red/red', dyeOf)).toBe('cloth.red/leather.black/metal.iron/gem.ruby');
    expect(dyedWay(made, 'glitter/red/-/-', dyeOf)).toBe(made); expect(dyedWay('cloth.green', 'red', dyeOf)).toBe('cloth.red');
    expect(takesDye('leather', dyeOf('red')!)).toBe(false); expect(takesDye('metal', dyeOf('red')!)).toBe(false); expect(takesDye('leather', dyeOf('charcoal')!)).toBe(true);
  });
  it('cost things the game has', () => {
    expect(registry.dyes.size).toBeGreaterThanOrEqual(11);
    for (const dye of registry.dyes.values()) { expect(dye.cost.length).toBeGreaterThan(0); for (const { item, count } of dye.cost) { expect(registry.items.has(item), item).toBe(true); expect(count).toBeGreaterThan(0); } }
    expect(missingForDye([{ item: 'item:beetroot', count: 3 }], () => 1)).toEqual([{ item: 'item:beetroot', count: 2 }]);
  });
});
