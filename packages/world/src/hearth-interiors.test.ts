import {describe,it,expect} from 'vitest';
import {HEARTH_INTERIORS,bootstrapContentRegistry,hearthInteriorCollision} from '@orchard/sim';
import {roomPlanHomes} from '@orchard/sim/living/room-homes';
import {createAuthoritySpaceCollisionMap} from './world-rules.js';

/** Lists of tiles, and houses drawn from a floor plan. */
const HOUSES=[...HEARTH_INTERIORS,...roomPlanHomes(bootstrapContentRegistry()).filter(house=>house.kind!=='room')];
describe('authored village interior authority',()=>{
  it.each(HOUSES)('$kind preserves furniture and floor collision through the active content registry',interior=>{
    const registry=bootstrapContentRegistry();
    const collision=createAuthoritySpaceCollisionMap(registry,interior.spaceId,[]);
    const shared=hearthInteriorCollision(interior.spaceId);
    expect(collision.blocked).toEqual(shared.blocked);
    expect(collision.obstacles).toEqual(shared.obstacles);
    expect(collision.elevations).toEqual(shared.elevations);
    expect(createAuthoritySpaceCollisionMap(registry,interior.spaceId,[],[],'air').blocked.every(Boolean)).toBe(true);
    expect(createAuthoritySpaceCollisionMap(registry,interior.spaceId,[],[],'water').blocked.every(Boolean)).toBe(true);
  });
});
