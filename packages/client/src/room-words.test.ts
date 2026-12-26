import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, positionCollides, roomPlanCollisionForSpace } from '@orchard/sim';
import { expect, it, vi } from 'vitest';
import { roomWords } from './room-words.js';
import { WorldInteractionRegistry } from './world-interactions.js';

const registry = bootstrapContentRegistry(), cellar = registry.spaces.get('space:mage_tower_cellar')!, plan = cellar.roomPlan!;
const door = plan.things!.find(({ object }) => object === 'object:furniture_tower_sealed_door')!, [x, y] = door.at;
const look = (px: number, py: number, read: (words: string) => void = () => undefined) => {
  const world = new WorldInteractionRegistry<null, never>(); world.register('room-words', () => roomWords(plan, read));
  return world.resolve(null, px * U, py * U);
};

it('tells whoever stands before the shut door in the cellar that it is shut, and nothing more', () => {
  const map = roomPlanCollisionForSpace(registry, cellar.spaceId)!, stand = Array.from({ length: 40 }, (_, step) => y - 8 + step).find(at => !positionCollides({ x: x * U, y: at * U }, map))!;
  const read = vi.fn(), found = look(x, stand, read);
  expect(found?.prompt).toBe('[E] Look'); expect(read).not.toHaveBeenCalled();
  found!.activate(); expect(read.mock.calls).toEqual([['The door is shut.']]);
});

it('says nothing from further off, for things without words, or where there is no room plan', () => {
  expect(look(x, y + 40)).toBeNull(); expect(roomWords(plan, () => undefined)).toHaveLength(1); expect(roomWords(undefined, () => undefined)).toEqual([]);
});

it('gives way to whatever else can be used there', () => {
  const world = new WorldInteractionRegistry<null, never>(); world.register('room-words', () => roomWords(plan, () => undefined));
  world.register('other', () => [{ kind: 'portal', stableId: 'portal:1', x: (x + 20) * U, y: y * U, prompt: '[E] Go in', activate: () => undefined }]);
  expect(world.resolve(null, x * U, y * U)?.prompt).toBe('[E] Go in');
});
