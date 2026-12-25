import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, roomPlanCollisionForSpace, sluiceOfWheel } from '@orchard/sim';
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
  it('lets everybody turn a wheel of the place, and nobody change anything else there', () => {
    const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8'), branch = source.slice(source.indexOf("if (kind === 'setState')"), source.indexOf("if (kind === 'setLight')"));
    // Only a wheel that the place itself put there; the same thing set down by a player follows the rules of the land.
    expect(branch).toMatch(/authorizeTargetMutation\(undefined, sluiceOfWheel\([^;]*!== undefined && isAuthoredLandmarkPlaceable\(ctx, row\.id\)\)/u);
    expect(source.match(/authorizeTargetMutation\(undefined, /gu)).toHaveLength(1);
    const wheels = registry.spaces.get('space:old_drains_ways')!.roomPlan!.sluices!.map(({ wheel }) => wheel);
    expect(wheels).toHaveLength(3);
    for (const wheel of wheels) expect(sluiceOfWheel(registry, { id: BigInt(wheel) })).toBeDefined();
    expect(sluiceOfWheel(registry, { id: 5n })).toBeUndefined();
  });
});
