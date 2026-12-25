import { expect, it } from 'vitest';
import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, DAYS_PER_SEASON } from '@orchard/sim';
import { plantCareInHand, plantCarePrompt, treePlantingPrompt } from './plant-care-prompt.js';

const registry = bootstrapContentRegistry(), SEASON = BigInt(AUTHORITY_TICKS_PER_DAY * DAYS_PER_SEASON);
const vine = { kind: 'vine_red', growthStage: 3, depleted: false }, apple = { ...vine, kind: 'tree_apple' };

it('knows compost and shears', () => {
  expect(['compost', 'pruning_shears', 'axe'].map(kind => plantCareInHand(registry, kind))).toEqual(['feed', 'prune', null]);
});
it('says when a plant is to be cut, and that once a year is enough', () => {
  const say = (plant: typeof vine, season: bigint, done: { fedAtTick: bigint; prunedYear: number } | null = null) => plantCarePrompt(registry, 'prune', plant, done, 0n, season * SEASON);
  expect(say(vine, 3n)).toBe('[F] Prune the red vine');
  expect(say(vine, 1n)).toBe('Prune the red vine when it bears no grapes');
  expect(say(apple, 3n)).toMatch(/^\[F\] Prune the apple/u); expect(say(apple, 0n)).toMatch(/in winter$/u);
  expect(say(vine, 3n, { fedAtTick: 0n, prunedYear: 1 })).toBe('The red vine is pruned for this year');
  expect(say(vine, 7n, { fedAtTick: 0n, prunedYear: 1 })).toBe('[F] Prune the red vine');
  expect(say({ ...vine, growthStage: 2 }, 3n)).toBe('The red vine is too young to prune');
});
it('says whether compost still feeds it', () => {
  expect(plantCarePrompt(registry, 'feed', vine, { fedAtTick: 0n, prunedYear: 1 }, 50n, 50n)).toBe('[F] Feed the red vine with compost');
  expect(plantCarePrompt(registry, 'feed', vine, { fedAtTick: 40n, prunedYear: 0 }, 50n, 50n)).toBe('Compost still feeds the red vine');
});
it('names what the posts of a vine still need', () => {
  expect(treePlantingPrompt(registry, 'red_vine_cutting', kind => kind === 'wood' ? 5 : 0)).toBe('Posts and wire still need 1 nails');
  expect(treePlantingPrompt(registry, 'red_vine_cutting', () => 5)).toBe('[F] Plant the vine and its posts');
  expect(treePlantingPrompt(registry, 'apple_seed', () => 0)).toBe('[F] Plant tree seed'); expect(treePlantingPrompt(registry, 'wheat_seeds', () => 0)).toBeNull();
});
