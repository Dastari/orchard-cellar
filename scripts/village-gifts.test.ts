import { bootstrapContentRegistry, mailFields, villageBoards, TILE_SIZE_FIXED as tile } from '@orchard/sim';
import { expect, it } from 'vitest';
import { placedObjectObstacles } from '../packages/sim/src/object-bounds.js';
import { residentGround } from '../packages/world/src/resident-route.js';
import type { SourcedObstacle } from './object-bounds-walk.js';
import { residentFaults, sampleGround } from './resident-ways.js';

// What the village wishes for, and its post boxes, are put up in the living world, so their places are checked on the ground of the real island.
const registry = bootstrapContentRegistry(), { map, water, sources } = sampleGround(), board = villageBoards(registry)[0]!;
// The post boxes are put up in the same way.
const boxes = mailFields(registry)!.boxes, things = [...board.fields.gifts.flatMap(({ things: list }) => list), ...boxes], obstacles = placedObjectObstacles(registry, things.map(({ object, tileX, tileY }) => ({ kind: object.slice(7), definitionId: object, tileX, tileY, spaceId: 0, stateJson: '{}' })) as never);
const gifts: SourcedObstacle[] = obstacles.flatMap((list, index) => list.map((obstacle) => ({ sourceId: `${things[index]!.object} at ${things[index]!.tileX},${things[index]!.tileY}`, obstacle })));

it('stands on open ground, and nothing stands in anything else', () => {
  expect(gifts.length).toBeGreaterThanOrEqual(things.length);
  const over = (left: SourcedObstacle, right: SourcedObstacle) => left.obstacle.left <= right.obstacle.right && left.obstacle.right >= right.obstacle.left && left.obstacle.top <= right.obstacle.bottom && left.obstacle.bottom >= right.obstacle.top;
  expect(gifts.flatMap((gift) => [...sources, ...gifts.filter(({ sourceId }) => sourceId !== gift.sourceId)].filter((other) => over(gift, other)).map((other) => `${gift.sourceId} in ${other.sourceId}`))).toEqual([]);
  expect(things.filter(({ tileX, tileY }) => map.blocked[tileY * map.width + tileX] !== 0 || map.elevations![tileY * map.width + tileX] !== map.elevations![board.fields.tileY * map.width + board.fields.tileX])).toEqual([]);
});

it('leaves the board free to read, and keeps nobody in the village from work, supper or bed', () => {
  const full = { ...map, obstacles: [...map.obstacles!, ...gifts.map(({ obstacle }) => obstacle)] };
  expect(gifts.filter(({ obstacle }) => obstacle.right >= board.fields.tileX * tile && obstacle.left < (board.fields.tileX + 2) * tile && obstacle.bottom >= board.fields.tileY * tile && obstacle.top < (board.fields.tileY + 2) * tile)).toEqual([]);
  expect(residentFaults(registry, residentGround(registry, full, () => water), [...sources, ...gifts]).faults).toEqual([]);
}, 60_000);
