import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '../content/bootstrap-registry.js';
import type { ContentRegistry } from '../content/registry.js';
import type { SpaceContentDefinition } from '../content/world-definition.js';
import { PLAYER_HITBOX_FOOT_OFFSET, positionCollides } from '../movement.js';
import { roomPlanCollisionForSpace } from '../room-plan-space.js';
import { TILE_SIZE_FIXED } from '../state.js';
import { homeFaults, villageHousing } from './harbour.js';
import { roomPlanHomes } from './room-homes.js';

const registry = bootstrapContentRegistry(), housing = villageHousing(registry);
const OWNERS = [['npc:marlow', 'space:marlow_tent'], ['npc:farmer_bob', 'space:bob_farmhouse'], ['npc:fisherman_fin', 'space:fin_hut']] as const;
const withSpace = (space: SpaceContentDefinition): ContentRegistry => ({ ...registry, spaces: new Map([...registry.spaces, [space.id, space]]) });

describe('homes in planned rooms', () => {
  it.each(OWNERS)('gives %s a bed and a cupboard of their own at home', (id, space) => {
    const { interior, bed, storage } = housing.assignments.find(({ actor }) => actor.id === id)!, room = registry.spaces.get(space)!;
    expect(interior.spaceId).toBe(room.spaceId);
    expect([bed.kind, storage.kind]).toEqual([expect.stringMatching(/_bed$/u), expect.stringMatching(/_cupboard$/u)]);
    // They sleep and dress from the floor before the bed, and can stand at the cupboard.
    const map = roomPlanCollisionForSpace(registry, room.spaceId)!, free = (tileX: number, tileY: number) => !positionCollides({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED + PLAYER_HITBOX_FOOT_OFFSET }, map);
    expect(free(bed.tileX, bed.tileY + 1)).toBe(true);
    expect([[0, 1], [1, 0], [-1, 0], [0, -1]].some(([x, y]) => free(storage.tileX + x!, storage.tileY + y!))).toBe(true);
  });

  it('keeps the room of a guest free, and gives the cottages by the river to their families', () => {
    expect(homeFaults(registry)).toEqual([]);
    expect(housing.assignments).toHaveLength(16);
    for (const [space, x, y, people] of [['space:willow_river_cottage', 24, 12, '4294966866'], ['space:willow_river_cottage', 25, 12, '4294966867'], ['space:willow_river_hut', 13, 12, '4294966868'], ['space:willow_river_hut', 14, 12, undefined], ['space:willow_guild', 23, 13, undefined]] as const) {
      const { spaceId } = registry.spaces.get(space)!, bed = housing.interiors.find((room) => room.spaceId === spaceId)!.furniture.find((thing) => thing.tileX === x && thing.tileY === y && thing.kind.endsWith('_bed'))!;
      expect(bed, space).toBeDefined();
      expect(housing.sleeper(spaceId, bed.id), space).toBe(people);
    }
  });

  it('knows no bed that stands between two tiles, for nobody would lie in it', () => {
    const hut = registry.spaces.get('space:fin_hut')!, plan = hut.roomPlan!;
    const shifted = withSpace({ ...hut, roomPlan: { ...plan, things: plan.things!.map((thing) => thing.object.endsWith('_bed') ? { ...thing, at: [thing.at[0], thing.at[1] + 4] as const } : thing) } });
    expect(roomPlanHomes(registry).some(({ spaceId }) => spaceId === hut.spaceId)).toBe(true);
    expect(roomPlanHomes(shifted).some(({ spaceId }) => spaceId === hut.spaceId)).toBe(false);
    expect(homeFaults(shifted)).toEqual([{ person: 'npc:fisherman_fin', fault: 'no_bed' }]);
  });
});
