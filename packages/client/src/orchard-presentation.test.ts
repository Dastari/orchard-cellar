import { expect, it } from 'vitest';
import { bootstrapContentRegistry, AUTHORITY_HZ } from '@orchard/sim';
import { orchardHarvestPrompt, orchardHasFruit } from './orchard-presentation.js';
const registry = bootstrapContentRegistry();
const tree = { kind: 'tree_apple', tileX: 1, tileY: 1, health: 3, depleted: false, growthStage: 3 };
it('explains picking, growth and ripening in the same keyboard/touch prompt', () => {
  expect(orchardHarvestPrompt(registry, tree, 0n)).toBe('[E] Pick Apple (6 on the tree)');
  expect(orchardHarvestPrompt(registry, { ...tree, growthStage: 1 }, 0n)).toBeNull();
  expect(orchardHarvestPrompt(registry, { ...tree, depleted: true }, 0n)).toBeNull();
  const picked = { ...tree, fruitReadyAtTick: 5n * 9_000n };
  expect(orchardHarvestPrompt(registry, picked, 0n)).toBe('[E] Pick Apple (1 on the tree)');
  expect(orchardHasFruit(registry, picked, 0n)).toBe(true);
  // An empty tree counts down to its next fruit, not to the last.
  const empty = { ...tree, fruitReadyAtTick: 5n * 9_000n + BigInt(61 * AUTHORITY_HZ) };
  expect(orchardHarvestPrompt(registry, empty, 0n)).toBe('Fruit ripening - 1:01');
  // Without a watch it still says that something is coming, and what is ripe can be picked all the same.
  expect(orchardHarvestPrompt(registry, empty, 0n, false)).toBe('Fruit ripening');
  expect(orchardHarvestPrompt(registry, picked, 0n, false)).toBe('[E] Pick Apple (1 on the tree)');
  expect(orchardHasFruit(registry, empty, 0n)).toBe(false);
  expect(orchardHarvestPrompt(registry, empty, BigInt(61 * AUTHORITY_HZ))).toBe('[E] Pick Apple (1 on the tree)');
  expect(orchardHarvestPrompt(registry, { ...tree, kind: 'tree_oak' }, 0n)).toBeNull();
});
it('names the seasons of a vine, by the calendar and not by the clock', () => {
  const vine = { ...tree, kind: 'vine_red' }, season = 3n * 55_200n;
  expect(orchardHarvestPrompt(registry, vine, 0n, true, season)).toMatch(/^\[E\] Pick .+ \(6 on the vine\)$/u);
  expect(orchardHarvestPrompt(registry, vine, season, true, 2n * season)).toBe('Red Vine bears in summer and autumn');
  expect(orchardHasFruit(registry, vine, 0n)).toBe(false); expect(orchardHasFruit(registry, vine, 0n, season)).toBe(true);
});
