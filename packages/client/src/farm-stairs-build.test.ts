import { bootstrapContentRegistry } from '@orchard/sim';
import type { FarmIsland } from '@orchard/sim/farm-land';
import { farmGroundOf } from '@orchard/sim/farm-site';
import { FARM_STAIRS, farmLandWithStairs, farmStairRefusal, type FarmStair } from '@orchard/sim/farm-stairs';
import { describe, expect, it } from 'vitest';
import { drawFarmStairPreview, FARM_STAIR_ENTRIES, farmStairCounts, farmStairIcon, farmStairOfEntry, farmStairOver, farmStairPreview, farmStairsOf } from './farm-stairs-build.js';

const plot = { tileX: 30, tileY: 30 }, island: FarmIsland = { kind: () => 'meadow', level: (x, y) => x > 31 && x < 34 && y > 30 && y < 33 ? 2 : 0, stairs: [], tree: () => null };
const bare = farmGroundOf(island, plot), farm = { land: bare, bare, plot };
const at = Array.from({ length: 1_600 }, (_, n): FarmStair => ({ kind: 'wood', climb: 'right', tileX: 80 + n % 40, tileY: 80 + Math.floor(n / 40) })).find(stair => farmStairRefusal(farm, stair) === null)!;

describe('own stairs in the build menu', () => {
  it('are paid in material: each is known by one, and the count says for how many steps it lasts', () => {
    const { items } = bootstrapContentRegistry();
    for (const { price } of Object.values(FARM_STAIRS)) for (const { itemKind } of price) expect(items.has(`item:${itemKind}`), itemKind).toBe(true);
    expect(FARM_STAIR_ENTRIES.map(({ itemKind, displayName }) => [itemKind, displayName, farmStairIcon(itemKind)])).toEqual([
      ['farm_stair_wood', 'Wooden Stair (2 beams, 4 planks)', 'beam'], ['farm_stair_stone', 'Stone Stair (12 cut stone)', 'cut_stone']]);
    expect(farmStairCounts({ beam: 7, plank: 9, cut_stone: 11 })).toEqual({ farm_stair_wood: 2, farm_stair_stone: 0 });
    expect([farmStairOfEntry('farm_stair_wood'), farmStairOfEntry('farm_stair_gold'), farmStairOfEntry('fence'), farmStairIcon('fence')]).toEqual(['wood', null, null, null]);
  });
  it('show every tile of the flight and its price, or one red tile and the reason', () => {
    expect(farmStairPreview(farm, 'wood', at, 'right', null)).toMatchObject({ stair: at, refusal: null, tiles: [0, 1, 2].map(n => ({ tileX: at.tileX + n, tileY: at.tileY })), price: [{ itemKind: 'beam', quantity: 4 }, { itemKind: 'plank', quantity: 8 }] });
    const flat = { tileX: 84, tileY: 84 }, refused = farmStairPreview(farm, 'wood', flat, 'up', null);
    expect([refused.refusal, refused.tiles]).toEqual(['no_cliff', [flat]]);
    const calls: string[] = [], context = new Proxy({}, { get: (_, name) => (...args: unknown[]) => { calls.push(`${String(name)} ${args.join(' ')}`); }, set: () => true }) as CanvasRenderingContext2D;
    drawFarmStairPreview(context, farmStairPreview(farm, 'wood', at, 'right', null), () => 32, 0, 0, 1);
    expect(calls.filter(call => call.startsWith('fillRect'))).toEqual([0, 1, 2].map(n => `fillRect ${(at.tileX + n) * 16} ${at.tileY * 16 - 32} 16 16`));
  });
  it('are found again from any of their tiles, so that one can take them down', () => {
    const stairs = farmStairsOf([{ id: 4, spaceId: 9, ...at }, { id: 5, spaceId: 9, ...at, climb: 'down' }]), built = { land: farmLandWithStairs(bare, plot, stairs), bare, plot };
    expect(stairs).toHaveLength(1);
    for (const n of [0, 1, 2]) expect(farmStairOver(built, stairs, { tileX: at.tileX + n, tileY: at.tileY })?.id).toBe(4);
    expect(farmStairOver(built, stairs, { tileX: at.tileX + 3, tileY: at.tileY })).toBeNull();
  });
});
