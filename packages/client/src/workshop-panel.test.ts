import { describe, expect, it } from 'vitest';
import { railwayToolHint } from './railway.js';
import { workshopCost } from './workshop-panel.js';

describe('industry panel costs', () => {
  it('distinguishes missing materials from the total and handles unknown stock', () => {
    const items = [
      { kind: 'plank', count: 4 },
      { kind: 'iron_bar', count: 2 },
    ];
    const price = 'Cost · 4 × Plank, 2 × Iron bar';
    expect(workshopCost(items)).toBe(price);
    expect(workshopCost(items, () => 5)).toBe(price);
    expect(workshopCost(items, () => 2)).toBe(price + ' · Missing 2 × Plank');
  });

  it('describes placement and the cost of each rail tool', () => {
    expect(railwayToolHint('track')).toContain('1 iron bar + 1 wood');
    for (const tool of ['station', 'signal', 'buffer_stop'] as const)
      expect(railwayToolHint(tool)).toContain('2 iron bars + 1 wood');
    expect(railwayToolHint('minecart')).toContain('3 iron bars · Place on track');
    expect(railwayToolHint('locomotive')).toContain('8 iron bars · Place on track');
    for (const car of ['passenger_car', 'freight_car'] as const)
      expect(railwayToolHint(car)).toContain('3 iron bars · Place behind selected train');
  });
});
