import { bootstrapContentRegistry, roomPlanCollisionForSpace } from '@orchard/sim';
import { describe, expect, it } from 'vitest';
import { terrainCollisionForSpace } from './world-rules.js';

describe('planned rooms on the server', () => {
  const registry = bootstrapContentRegistry(), plan = roomPlanCollisionForSpace(registry, 65_518)!;
  it('uses the walls the client uses', () => {
    const collision = terrainCollisionForSpace(registry, 65_518);
    expect(collision.blocked).toEqual(plan.blocked);
    expect(collision.obstacles).toEqual(plan.obstacles);
    expect(collision.obstacles!.length).toBeGreaterThan(100);
  });
  it('lets no boat or bird in', () => {
    expect(terrainCollisionForSpace(registry, 65_518, 'water').blocked.every(cell => cell === 1)).toBe(true);
  });
});
