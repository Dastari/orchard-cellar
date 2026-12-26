import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, positionCollides, roomPlanCollisionForSpace, FIXED_UNITS_PER_PIXEL as UNIT } from '@orchard/sim';
import { wizardPlace } from './tower-shelf.js';

describe('The wizard in the work room', () => {
  const registry = bootstrapContentRegistry(), spaceId = 65514, map = roomPlanCollisionForSpace(registry, spaceId)!;
  const own = { x: 302 * UNIT, y: 136 * UNIT, spaceId };
  const real = { ...own, id: BigInt(registry.npcs.get('npc:tower_library')!.runtimeId), displayName: 'Ansel' };
  it('only adds the light in the absence of the resident', () => {
    expect(wizardPlace(registry, map, own, [real], [own])).toBeNull();
    expect(wizardPlace(registry, map, own, [{ ...real, spaceId: 0 }], [own])).not.toBeNull();
    expect(wizardPlace(registry, map, own, [{ ...real, x: 144 * UNIT, y: 168 * UNIT }], [own])).not.toBeNull();
  });
  it('chooses free floor, respecting furniture, residents and other players', () => {
    const first = wizardPlace(registry, map, own, [], [own])!;
    const spot = { x: first.x * UNIT, y: first.y * UNIT, spaceId };
    expect(positionCollides(spot, map)).toBe(false);
    const next = wizardPlace(registry, map, own, [], [own, spot]);
    expect(next).not.toBeNull(); expect(next).not.toEqual(first);
    expect(wizardPlace(registry, map, own, [{ ...real, ...spot, id: 0n }], [own])).toEqual(next);
  });
});
