import type { LoadedAsset } from '@orchard/ui';
import { describe, expect, it } from 'vitest';
import { cropShape } from './crop-shape.js';

const crop = (...groups: string[]): LoadedAsset => ({
  metadata: { animations: Object.fromEntries(groups.map(group => [group, [{}, {}, {}, {}]])) },
}) as unknown as LoadedAsset;

describe('the shape of a crop', () => {
  const three = crop('base', 'shape_2', 'shape_3');
  const field = Array.from({ length: 400 }, (_, index) => cropShape(three, (index % 20) * 16 + 8, Math.floor(index / 20) * 16 + 15));

  it('mixes all shapes over a field', () => {
    for (const shape of ['base', 'shape_2', 'shape_3']) {
      expect(field.filter(found => found === shape).length).toBeGreaterThan(400 / 3 * 0.7);
    }
  });

  it('stays the same for the whole tile', () => {
    for (let x = 0; x < 20; x += 1) {
      const shapes = [0, 7, 15].map(offset => cropShape(three, x * 16 + offset, 48 + offset));
      expect(new Set(shapes).size).toBe(1);
    }
  });

  it('keeps the only shape of a crop that has one', () => {
    for (let x = 0; x < 40; x += 1) expect(cropShape(crop('base'), x * 16, 0)).toBe('base');
  });
});
