import { expect, it } from 'vitest';
import { bootstrapContentRegistry, survivalDecorationResource } from '@orchard/sim';
import { GeneratedPlants, plantsIn, type GeneratedPlant } from './generated-plants.js';

const plant = (id: number, kind = 'nature_flower'): GeneratedPlant => ({ id, kind, tileX: id, tileY: 1, variant: 0, animationOffset: 0 });

it('reads the plants of a published map, but not its landmarks and other things', () => {
  const record = (kind: string, value: object) => ({ kind, ordinal: 0, tileX: 1, tileY: 1, value: value as never });
  expect(plantsIn({ records: [record('decoration', plant(1)), record('decoration', { ...plant(2, 'camp_tent'), landmark: { id: 'tent' } }), record('objects', plant(3)), record('decoration', { id: 'four' })] })).toEqual([plant(1)]);
});

it('leaves out what the map took away, in every spelling the game knows, and what the world brings itself', () => {
  const plants = new GeneratedPlants(), registry = bootstrapContentRegistry(), all = [plant(1), plant(2), plant(3), plant(4), plant(5, 'poi_rock_small')], gone = ['decoration-1', 'decoration:2', '3', 'resource-4'];
  expect(plants.set(all)).toBe(true); expect(plants.set(all)).toBe(false);
  const here = plants.standing(null, gone); expect(here.map(({ id }) => id)).toEqual([4, 5]); expect(plants.standing(null, gone)).toBe(here);
  expect(survivalDecorationResource(all[4]!, registry)).not.toBeNull(); expect(plants.standing(registry, gone).map(({ id }) => id)).toEqual([4]);
  expect(plants.wild(registry).map(({ id }) => id)).toEqual([1, 2, 3, 4]);
});
