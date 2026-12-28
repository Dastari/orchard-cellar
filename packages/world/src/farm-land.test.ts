import { readFileSync } from 'node:fs';
import { bootstrapContentRegistry, FISH_POOL_RESOURCE_ID_BASE, isPlantedFruitTreeId, ORE_RESOURCE_ID_BASE, positionCollides, runtimeResourceDefinition, TILE_SIZE_FIXED as T } from '@orchard/sim';
import { farmLevelAt, type FarmIsland } from '@orchard/sim/farm-land';
import { FARM_LAND_OPEN } from '@orchard/sim/farm-land-plots';
import { writeFarmLand } from '@orchard/sim/farm-land-record';
import { campKeepsOff, farmKeepsOff } from '@orchard/sim/farm-places';
import { farmHouseCovers, farmPlotOfMarker, planFarm, type FarmPlan } from '@orchard/sim/farm-site';
import { farmShutsIn, farmStairRefusal } from '@orchard/sim/farm-stairs';
import { FARM_LAND_TIER } from '@orchard/sim/spaces';
import { describe, expect, it } from 'vitest';
import { farmChunks, farmGrowth, farmLandOf, farmPlotsOf, farmTakesFromIsland, farmUseRefusal, islandChunks, openFarmPlots } from './farm-land.js';
import { createAuthoritySpaceCollisionMap, terrainCollisionForSpace } from './world-rules.js';

const registry = bootstrapContentRegistry(), plot = { tileX: 30, tileY: 30 }, home = { spaceId: 10_004, sizeTier: FARM_LAND_TIER, overworldTileX: 32, overworldTileY: 32 };
/** A lake in the east, a rise in the north, desert in the south-west, trees and stones. */
const island: FarmIsland = {
  kind: (x, y) => x >= 34 ? 'freshwater' : x < 31 && y >= 33 ? 'desert' : 'meadow', level: (_, y) => y < 31 ? 1 : 0, stairs: [],
  tree: (x, y) => (x + 2 * y) % 5 === 0 ? 'tree_oak' : null, things: (x, y) => x === 32 && y === 33 ? [{ kind: 'rock_large', count: 2 }, { kind: 'ore_iron', count: 1 }, { kind: 'loose_stone', count: 1 }] : [],
};
const plan = planFarm(island, plot, [], []) as FarmPlan, row = { spaceId: home.spaceId, ...plot, ground: [...writeFarmLand(plan.land)] };

describe('a farm on the land of the island, in the world', () => {
  it('stands on the ground that was stored, and keeps it until other bytes are there', () => {
    const farm = farmLandOf(row);
    expect(farmLandOf({ ...row, ground: [...row.ground] })).toBe(farm);
    expect(farm.land.levels).toEqual(plan.land.levels);
    const flat = planFarm({ ...island, level: () => 0 }, plot, [], []) as FarmPlan, other = farmLandOf({ ...row, ground: [...writeFarmLand(flat.land)] });
    expect(other).not.toBe(farm);
    expect(new Set(other.land.levels)).toEqual(new Set([0]));
    expect(() => farmLandOf({ ...row, ground: [9, 9] })).toThrow('farm_land_unreadable');
  });
  it('knows the stairs its owner built, and the ground under them', () => {
    const plain = farmLandOf(row), at = Array.from({ length: 1_600 }, (_, n) => ({ kind: 'wood' as const, climb: 'up' as const, tileX: 80 + n % 40, tileY: 80 + Math.floor(n / 40) })).find(stair => farmStairRefusal(plain, stair) === null)!;
    const farm = farmLandOf(row, [{ ...at }]), spot = (tileY: number) => ({ x: (at.tileX + .5) * T, y: (tileY + .5) * T });
    expect(farmLandOf(row, [{ ...at }])).toBe(farm);
    expect(farm.bare).toBe(plain.bare);
    expect([farm.land.stairs.length - plain.land.stairs.length, farm.bare.stairs]).toEqual([1, plain.land.stairs]);
    expect(farmUseRefusal(farm, [at], 'machine')).toBe('stair');
    // The rise goes on over the line in the north, so nobody is shut in up there without the stair.
    expect(farmShutsIn(farm.collision('ground'), plain.collision('ground'), [spot(at.tileY - 3)])).toBe(false);
    expect(farmLandOf(row).land.stairs).toEqual(plain.land.stairs);
    // A kind nobody knows is no stair, whatever a row says.
    expect(farmLandOf(row, [{ ...at, kind: 'gold' }]).land.stairs).toEqual(plain.land.stairs);
  });
  it('gives its ground to the same check that moves everybody', () => {
    const farmLand = farmLandOf(row), ground = createAuthoritySpaceCollisionMap(registry, home.spaceId, [{ kind: 'tree_oak', tileX: 90, tileY: 110, depleted: false }], [], 'ground', [], { ...home, farmLand });
    expect([ground.width, ground.terrainTransitions, ground.obstacles?.length]).toEqual([208, [], 1]);
    expect(ground.elevations![82 * 208 + 90]).toBe(1);
    // Dry land carries feet, the lake a boat, and neither goes on beyond the line.
    const water = terrainCollisionForSpace(registry, home.spaceId, 'water', { ...home, farmLand });
    expect([ground.blocked[110 * 208 + 90], ground.blocked[110 * 208 + 118], ground.blocked[110 * 208 + 60]]).toEqual([0, 1, 1]);
    expect([water.blocked[110 * 208 + 90], water.blocked[110 * 208 + 118], water.blocked[110 * 208 + 121]]).toEqual([1, 0, 1]);
    // The house of that farm has a space of its own, which is not the farm's.
    expect(terrainCollisionForSpace(registry, 30_000, 'ground', { ...home, residenceSpaceId: 30_000, farmLand }).width).toBe(16);
  });
  it('says what the land allows', () => {
    const farm = farmLandOf(row), at = (tileX: number, tileY: number) => [{ tileX, tileY }];
    const edge = Array.from({ length: 40 }, (_, n) => 80 + n).find(y => farmLevelAt(farm.land, 95 + 160, y + 160) === 0)!;
    expect(farmUseRefusal(farm, at(95, 110), 'plough')).toBeNull();
    expect(farmUseRefusal(farm, at(82, 115), 'plough')).toBe('bed');
    expect(farmUseRefusal(farm, at(82, 115), 'build')).toBeNull();
    expect(farmUseRefusal(farm, at(95, 119), 'build')).toBe('strip');
    expect(farmUseRefusal(farm, at(95, 121), 'machine')).toBe('line');
    expect(farmUseRefusal(farm, at(118, 110), 'build')).toBe('water');
    // The stony row at the foot of the rise: no house and no field, but the foot of a chute.
    expect([farmUseRefusal(farm, at(95, edge), 'build'), farmUseRefusal(farm, at(95, edge), 'plough'), farmUseRefusal(farm, at(95, edge), 'machine')]).toEqual(['foot', 'foot', null]);
  });
  it('plants the wood of the plot, clears the place of the house and leaves the ore to the island', () => {
    const grown = farmGrowth(home.spaceId, plan.land, plot, plan.house, registry), kinds = new Set(grown.map(({ resource }) => resource.kind));
    expect(grown.length).toBeGreaterThan(15);
    expect(kinds).toEqual(new Set(['tree_oak', 'rock_large', 'loose_stone']));
    expect(new Set(grown.map(({ resource }) => resource.id)).size).toBe(grown.length);
    for (const { resource } of grown) {
      expect(isPlantedFruitTreeId(BigInt(resource.id))).toBe(true);
      expect(farmHouseCovers(plan.house, resource.tileX, resource.tileY)).toBe(false);
      expect(runtimeResourceDefinition(registry, resource.kind)).not.toBeNull();
    }
  });
  it('takes trees and stones from the island, and lets veins and shoals turn up elsewhere', () => {
    expect(farmTakesFromIsland({ id: 17n, kind: 'tree_oak', spaceId: 0 }, registry)).toBe('gone');
    expect(farmTakesFromIsland({ id: 18n, kind: 'rock_large', spaceId: 0 }, registry)).toBe('gone');
    expect(farmTakesFromIsland({ id: BigInt(ORE_RESOURCE_ID_BASE) + 1n, kind: 'ore_iron', spaceId: 0 }, registry)).toBe('moves');
    expect(farmTakesFromIsland({ id: BigInt(FISH_POOL_RESOURCE_ID_BASE) + 1n, kind: 'fish_pool', spaceId: 0 }, registry)).toBe('moves');
  });
  it('opens the plot on the island for everybody and closes nothing', () => {
    const box = (x: number, y: number) => ({ left: (x + .1) * T, right: (x + .9) * T, top: y * T, bottom: (y + 1) * T });
    const map = { width: 64, height: 64, blocked: new Uint8Array(4_096), obstacles: [box(31, 31), box(40, 31)] }, plots = farmPlotsOf([home, { sizeTier: 0, overworldTileX: 40, overworldTileY: 31 }]);
    expect(plots).toEqual([farmPlotOfMarker(home)]);
    const open = openFarmPlots(map, plots, T), stand = (x: number, y: number) => ({ x: (x + .5) * T, y: (y + 1) * T });
    expect([positionCollides(stand(31, 31), map), positionCollides(stand(31, 31), open), positionCollides(stand(40, 31), open)]).toEqual([true, false, true]);
    expect(openFarmPlots(map, [], T)).toBe(map);
  });
  it('reads whole chunks of a farm and of its plot', () => {
    expect(farmChunks(7)).toHaveLength(9);
    expect(islandChunks({ tileX: 30, tileY: 30 }, 5)).toEqual([[0, 1, 1], [0, 2, 1], [0, 1, 2], [0, 2, 2]]);
  });
  it('keeps off doors and written places, but not off the doors of other farms', () => {
    const places = farmKeepsOff(registry, [{ kind: 'shop', fromSpace: 0, fromTileX: 5, fromTileY: 6, toSpace: 9, toTileX: 1, toTileY: 1 }, { kind: 'cave_exit', fromSpace: 9, fromTileX: 1, fromTileY: 1, toSpace: 0, toTileX: 7, toTileY: 8 },
      { kind: 'homestead_enter:Wren', fromSpace: 0, fromTileX: 50, fromTileY: 60, toSpace: 10_000, toTileX: 1, toTileY: 1 }]);
    expect(places.slice(0, 2)).toEqual([{ tileX: 5, tileY: 6 }, { tileX: 7, tileY: 8 }]);
    expect(places).not.toContainEqual({ tileX: 50, tileY: 60 });
    expect(places.length).toBeGreaterThan(5);
  });
  it('keeps a camp away from doors and foes, and only off the very tile of a plant', () => {
    const { doors, plants } = campKeepsOff(registry, [{ kind: 'shop', fromSpace: 0, fromTileX: 5, fromTileY: 6, toSpace: 9, toTileX: 1, toTileY: 1 }]), [mushroom] = registry.resources.get('resource:wild_mushroom')!.wild!.sites;
    expect(doors[0]).toEqual({ tileX: 5, tileY: 6 }); expect(doors.length).toBeGreaterThan(1);
    const place = { tileX: mushroom![1], tileY: mushroom![2] };
    expect(plants).toContainEqual(place); expect(doors).not.toContainEqual(place);
    // The mushrooms scattered over the island keep neither a camp nor a farm away.
    const [, x, y] = registry.resources.get('resource:red_mushroom')!.wild!.sites[0]!, scattered = { tileX: x, tileY: y };
    expect(plants).not.toContainEqual(scattered); expect(farmKeepsOff(registry, [])).toContainEqual(place); expect(farmKeepsOff(registry, [])).not.toContainEqual(scattered);
  });
});

describe('the ways in and out', () => {
  const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
  const between = (from: string, to: string): string => { const start = source.indexOf(from), end = source.indexOf(to, start); expect(start, from).toBeGreaterThan(0); return source.slice(start, end); };
  it('asks who somebody is and where they stand before it lets them in', () => {
    const enter = between('export const enterFarm =', '/** Stepped over the line');
    const order = ['requireAuthorizedSender(', "'farm_not_found'", "'farm_out_of_range'", "'homestead_private'", 'teleportPlayer('].map(part => enter.indexOf(part));
    expect(order.every((at, n) => at > (order[n - 1] ?? 0))).toBe(true);
  });
  it('builds stairs only for builders on their own farm, for a price, and lets nobody be shut in', () => {
    const who = source.slice(source.indexOf('function requireFarmStairBuilder'), source.indexOf('function changeFarmStairs'));
    expect(who).toMatch(/requireAuthorizedSender[\s\S]*requireWorldModificationAuthorized[\s\S]*checkSpaceLandAction[\s\S]*'build_stair'[\s\S]*isFarmLand\(home\)/);
    const build = source.slice(source.indexOf('export const buildFarmStair'), source.indexOf('export const removeFarmStair'));
    expect(build).toMatch(/requireFarmStairBuilder[\s\S]*farmStairRefusal[\s\S]*out_of_range[\s\S]*farm_stair_somebody[\s\S]*farm_stair_occupied[\s\S]*farm_stair_materials[\s\S]*removePlayerCarriedItem[\s\S]*changeFarmStairs/);
    const remove = source.slice(source.indexOf('export const removeFarmStair'), source.indexOf("/** Permanent estate upgrades"));
    // Taken down first and paid back after, so a refusal gives nothing.
    expect(remove).toMatch(/requireFarmStairBuilder[\s\S]*farm_stair_somebody[\s\S]*changeFarmStairs[\s\S]*farmStairPrice/);
  });
  it('makes the farm from the published map, never from what a player sent', () => {
    const plans = between('function planFarmAt(', 'function foundFarmAt(');
    expect(plans).toContain('publishedFarmSource(ctx.db.world_chunk_shadow');
    expect(between('function foundFarmAt(', 'function establishHomesteadAt(')).toContain('= planFarmAt(ctx, position, tileX, tileY)');
  });
  it('is open', () => { expect(FARM_LAND_OPEN).toBe(true); });
});
