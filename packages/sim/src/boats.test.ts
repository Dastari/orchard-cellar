import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeNpcMount } from './content/npc-runtime.js';
import { isMountWithinReach } from './npc.js';
import { tileTargetInReach } from './tile-targeting.js';
import { movePlayerAtSpeed } from './movement.js';
import { describe, expect, it } from 'vitest';
import { SLOOP_BOARDING_TILES, mountedSpeed, sloopClear, vesselCollision, BOAT_MAX_HEALTH, boatFacingForDirection, boatProjectileBounds, findBoatDismountPosition, projectileTraversalCollision } from './boats.js';
import { TILE_SIZE_FIXED, type CollisionMap } from './state.js';
import { cellFlags } from './cell-flags.js';

describe('boats', () => {
  it('preserves eight-way steering for directional boat presentation', () => {
    expect(boatFacingForDirection('upLeft')).toBe('upLeft');
    expect(boatFacingForDirection('downRight')).toBe('downRight');
    expect(boatFacingForDirection('left')).toBe('left');
  });

  it('lets arrows cross land or water but not terrain blocked to both', () => {
    const ground: CollisionMap = { width: 3, height: 1, blocked: cellFlags([false, true, true]) };
    const water: CollisionMap = { width: 3, height: 1, blocked: cellFlags([true, false, true]) };
    expect(projectileTraversalCollision(ground, water).blocked).toEqual(cellFlags([false, false, true]));
  });

  it('uses a long hull hitbox matching its cardinal orientation', () => {
    const horizontal = boatProjectileBounds({ x: 0, y: 0, facing: 'right' });
    const vertical = boatProjectileBounds({ x: 0, y: 0, facing: 'up' });
    const diagonal = boatProjectileBounds({ x: 0, y: 0, facing: 'upRight' });
    expect(horizontal.right - horizontal.left).toBeGreaterThan(horizontal.bottom - horizontal.top);
    expect(vertical.bottom - vertical.top).toBeGreaterThan(vertical.right - vertical.left);
    expect(diagonal).toEqual(horizontal);
    expect(BOAT_MAX_HEALTH).toBe(3);
  });

  it('only offers collision-free ground as a dismount location', () => {
    const ground: CollisionMap = {
      width: 7,
      height: 7,
      blocked: cellFlags(Array.from({ length: 49 }, (_, index) => ![2 * 7 + 5, 3 * 7 + 5].includes(index))),
    };
    expect(findBoatDismountPosition(
      { x: 3 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: 3 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 },
      'right',
      ground,
    )).toEqual({ x: 5 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: 3 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });
  });
});

it('launches off the pier, clears the swept bow on each substep and can reboard after landing', () => {
  const at = (x: number, y: number) => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED });
  const map = { width: 11, height: 11, originX: 216, originY: 396 };
  const pier = Array.from({ length: 121 }, (_, i) => i % 11 <= 3 && [4, 5].includes(Math.floor(i / 11)));
  const water = { ...map, blocked: cellFlags(pier) };
  const ground = { ...map, blocked: cellFlags(pier.map(value => !value)) };
  const position = at(222, 401);
  expect(sloopClear(position, water)).toBe(true);
  expect(sloopClear(at(221, 401), water)).toBe(false);
  expect(sloopClear(position, { ...water, obstacles: [{
    left: position.x + 400, right: position.x + 410, top: position.y, bottom: position.y + 10,
  }] })).toBe(false);
  const kind = 'orchard_sloop';
  expect(findBoatDismountPosition({ ...position, kind }, 'upRight', ground)).toEqual(at(219, 401));
  const collision = vesselCollision(water, kind);
  let player = { position, facing: 'left' as const, moving: false, location: 'estate' as const };
  for (let step = 0; step < 15; step++) {
    const next = movePlayerAtSpeed(player, 'left', collision, mountedSpeed(kind));
    player = { ...player, position: next.position };
  }
  expect(player.position.x).toBeLessThan(position.x);
  expect(sloopClear(player.position, water)).toBe(true);
  expect(vesselCollision(water, 'boat')).toBe(water);
  expect(mountedSpeed('boat')).toBe(2);
  expect(mountedSpeed(kind)).toBe(3);
});

it.each(['boat', 'orchard_sloop'])('lets the player board a newly launched %s at maximum placement reach, and the long sloop from a tile further', kind => {
  const registry = bootstrapContentRegistry();
  const tile = { tileX: 222, tileY: 401 };
  const centre = { x: (tile.tileX + 0.5) * TILE_SIZE_FIXED, y: (tile.tileY + 0.5) * TILE_SIZE_FIXED };
  const mount = runtimeNpcMount(registry, { id: 100n, kind })!;
  const shore = { x: centre.x - 3 * TILE_SIZE_FIXED, y: centre.y };
  expect(tileTargetInReach(shore.x, shore.y, tile)).toBe(true);
  expect(isMountWithinReach(shore, centre, mount)).toBe(true);
  const furthest = centre.x - (kind === 'orchard_sloop' ? SLOOP_BOARDING_TILES : 3) * TILE_SIZE_FIXED;
  expect([furthest, furthest - 1].map(x => isMountWithinReach({ x, y: centre.y }, centre, mount))).toEqual([true, false]);
});
