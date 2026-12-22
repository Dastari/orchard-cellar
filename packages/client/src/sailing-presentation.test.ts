import { COAST_PILOT_TILES, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { expect, it } from 'vitest';
import { coastHazards } from './sailing-presentation.js';

it('marks only water that a boat cannot cross, within reach', () => {
  const blocked = new Uint8Array(200 * 200);
  const block = (x: number, y: number) => { blocked[y * 200 + x] = 1; };
  block(102, 100); block(103, 100); block(100 + COAST_PILOT_TILES + 1, 100);
  const tile = (x: number, y: number) => ({ left: x * TILE_SIZE_FIXED, top: y * TILE_SIZE_FIXED,
    right: (x + 1) * TILE_SIZE_FIXED - 1, bottom: (y + 1) * TILE_SIZE_FIXED - 1 });
  const water = { width: 200, height: 200, blocked, obstacles: [tile(98, 97), { ...tile(0, 90), right: 200 * TILE_SIZE_FIXED }] } as CollisionMap;
  const hazard = coastHazards(water, 100, 100, (x) => x !== 103);
  expect(hazard(102, 100)).toBe(true);
  expect(hazard(103, 100)).toBe(false);
  expect(hazard(98, 97)).toBe(true);
  expect(hazard(99, 97)).toBe(false);
  expect(hazard(110, 90)).toBe(true);
  expect(hazard(100, 100)).toBe(false);
  expect(hazard(100 + COAST_PILOT_TILES + 1, 100)).toBe(false);
});
