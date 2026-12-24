import { bootstrapContentRegistry } from '@orchard/sim';
import { encodeFarmSnapshot } from '@orchard/sim/farm-snapshot';
import { describe, expect, it } from 'vitest';
import { FarmNeighbourArt, farmNeighbours, farmPiecePlace, NO_FARM_NEIGHBOURS } from './farm-neighbours.js';

const registry = bootstrapContentRegistry(), here = { tileX: 100, tileY: 100 };
const home = (spaceId: number, tileX: number, tileY: number, sizeTier = 4) => ({ spaceId, sizeTier, overworldTileX: tileX + 2, overworldTileY: tileY + 2, homeTileX: 100, homeTileY: 90 });
const layout = (spaceId: number, revision = 1) => ({ spaceId, revision, layout: encodeFarmSnapshot([
  { look: 'soil', x: 3, y: 4 }, { look: 'crop:tomato/3', x: 3, y: 4 }, { look: 'object:barn', x: 12, y: 12 }, { look: 'resource:tree_oak/medium', x: 0, y: 39 }, { look: 'resource:tree_oak/depleted', x: 39, y: 0 },
]) });

describe('the farms next door', () => {
  // The next plot to the east begins six island tiles on: the land of five and the free strip between them.
  const homes = [home(1, 100, 100), home(2, 106, 100), home(3, 100, 130), home(4, 94, 100, 0)], seen = farmNeighbours(1, here, homes, layout, registry);
  it('stand at full size at their place on the island', () => {
    expect(seen.soil).toEqual([{ tileX: 80 + 48 + 3, tileY: 84, watered: false }]);
    expect(seen.pieces.map(({ asset, x, y }) => [asset, x, y])).toEqual(expect.arrayContaining([['prop_cf_homestead_tent_large', 148, 90], [expect.stringContaining('tomato'), 131, 84], [expect.stringContaining('barn'), 140, 92]]));
    expect(seen.resources.map(({ kind, tileX, tileY, growthStage, depleted, ambientOnly }) => [kind, tileX, tileY, growthStage, depleted, ambientOnly])).toEqual(expect.arrayContaining([['tree_oak', 128, 119, 2, false, true], ['tree_oak', 167, 80, 3, true, true]]));
    expect(seen.resources).toHaveLength(2);
  });
  it('leave out the own farm, farms far away and farms of the old kind', () => {
    expect(seen.pieces.every(({ x }) => x >= 128 && x < 168)).toBe(true);
    expect(farmNeighbours(1, here, [home(1, 100, 100), home(3, 100, 130), home(4, 94, 100, 0)], layout, registry)).toBe(NO_FARM_NEIGHBOURS);
  });
  it('take the place of what the map has there, but only when one knows what stands on them', () => {
    expect([seen.holds(127, 90), seen.holds(128, 80), seen.holds(167, 119), seen.holds(168, 90), seen.holds(100, 100)]).toEqual([false, true, true, false, false]);
    const unknown = farmNeighbours(1, here, homes, () => undefined, registry);
    expect([unknown.holds(130, 90), unknown.resources.length, unknown.pieces.map(({ asset }) => asset)]).toEqual([false, 0, ['prop_cf_homestead_tent_large']]);
  });
  it('keep the stairs their owners built, and no stair of a kind nobody knows', () => {
    const stairs = farmNeighbours(1, here, homes, id => ({ spaceId: id, revision: 1, layout: encodeFarmSnapshot([{ look: 'stair:wood/right', x: 5, y: 6 }, { look: 'stair:gold/up', x: 7, y: 6 }]) }), registry).stairs;
    expect(stairs).toEqual([{ plot: { tileX: 106, tileY: 100 }, stairs: [{ kind: 'wood', climb: 'right', tileX: 85, tileY: 86 }] }]);
    expect(seen.stairs).toEqual([]);
  });
  it('are worked out again only when one of them has changed', () => {
    expect(farmNeighbours(1, here, homes, layout, registry, seen)).toBe(seen);
    expect(farmNeighbours(1, here, homes, id => layout(id, 2), registry, seen)).not.toBe(seen);
  });
  it('end where the seen land ends', () => {
    const edge = farmNeighbours(1, here, [home(2, 113, 100)], layout, registry);
    expect(edge.soil).toEqual([{ tileX: 187, tileY: 84, watered: false }]);
    expect(edge.resources.map(({ tileX }) => tileX)).toEqual([184]);
  });
  it('ask for each drawing once and put its own point on the foot line', async () => {
    const asked: string[] = [], asset = { assetId: 7, anchor: [16, 30] } as never, art = new FarmNeighbourArt(name => { asked.push(name); return name === 'gone' ? Promise.reject(new Error('gone')) : Promise.resolve(asset); });
    expect([art.of('barn'), art.of('barn'), art.of('gone')]).toEqual([null, null, null]);
    await Promise.resolve(); await Promise.resolve();
    expect([art.of('barn'), art.of('gone'), asked]).toEqual([asset, null, ['barn', 'gone']]);
    const piece = { asset: 'barn', animation: 'base', frame: 0, role: 'thing', x: 2, y: 3 } as const;
    expect([farmPiecePlace(piece, asset), farmPiecePlace({ ...piece, anchor: [8, 24] }, asset)]).toEqual([{ x: 40, y: 64 }, { x: 48, y: 70 }]);
  });
});
