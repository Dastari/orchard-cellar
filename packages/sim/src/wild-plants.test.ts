import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeResourceObstacle } from './content/runtime.js';
import { movementPositionAllowed, positionCollides } from './movement.js';
import { objectBounds, placedObjectObstacles } from './object-bounds.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap } from './state.js';

const registry = bootstrapContentRegistry();
const HERBS = ['fireleaf', 'moonwort', 'graveroot'];

describe('the ground under herbs and the Crystal Bed', () => {
  it('lets everybody walk through a herb, wild or in a field, open or closed', () => {
    for (const herb of HERBS) {
      expect(registry.crops.has(`crop:${herb}`), herb).toBe(true);
      const wild = registry.resources.get(`resource:wild_${herb}`)!;
      expect(wild.collision.blocksMovement, herb).toBe(false);
      expect(runtimeResourceObstacle(registry, { kind: `wild_${herb}`, definitionId: wild.id }, 7, 7), herb).toBeNull();
    }
  });

  it('stops a player at the drawn foot of the Crystal Bed and leaves its front free', () => {
    const { feet, use } = objectBounds('automation_crystal_bed')!, [left, top, right, bottom] = feet[0]!;
    const map: CollisionMap = { width: 16, height: 16, blocked: new Uint8Array(256),
      obstacles: placedObjectObstacles(registry, [{ kind: 'crystal_bed', definitionId: 'object:crystal_bed', tileX: 7, tileY: 7, open: false, stateJson: '{}' }]).flat() };
    const at = (x: number, y: number) => ({ x: (7 * 16 + 8 + x) * U, y: (8 * 16 + y) * U });
    for (const [place, dx, dy] of [[at(0, bottom + 12), 0, -1], [at(0, top + 6), 0, 1], [at(left - 4, 0), 1, 0], [at(right + 4, 0), -1, 0]] as const) {
      expect(positionCollides(place, map)).toBe(false);
      expect(movementPositionAllowed(place, { x: place.x + dx * U, y: place.y + dy * U }, map)).toBe(false);
    }
    expect(use).toEqual([['south', -4, 4]]);
  });
});
