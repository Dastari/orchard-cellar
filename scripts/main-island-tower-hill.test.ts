import { beforeAll, describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, bootstrapContentRegistry, createLiveIslandMapDocument, createMapDocumentDelta, isClockLampAsset, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type MapDocumentV3, type MapDocumentV3CellOverride } from '../packages/sim/src/index.js';
import { createIslandWalker } from '../packages/engine/src/island-walker.js';
import { trailTiles } from './main-island/ramps.js';
import { buildHill, DOORSTEP, FRAME, GOALS, HILL_PIECES, hillLevel, hillWood, STAIRS, TOWER, TRAIL } from './main-island/tower-hill.js';
import { wayBackFrom } from './map-change-make.js';

const registry = bootstrapContentRegistry(), art = HILL_PIECES.map((name, index) => ({ assetId: index + 1, name }));
/** Green land with one old hill on it, where the hill of the tower comes. */
const land = (): MapDocumentV3 => {
  const cells: Record<string, MapDocumentV3CellOverride> = {};
  for (let y = FRAME.minY - 8; y <= FRAME.maxY + 8; y += 1) for (let x = FRAME.minX - 16; x <= FRAME.maxX + 8; x += 1) cells[`${x},${y}`] = { surface: 'grass', biome: 'meadow', elevation: x >= 464 && x <= 482 && y >= 392 && y <= 405 ? 1 : 0 };
  return parseMapDocumentV3(JSON.stringify({ ...createLiveIslandMapDocument(), cells, objects: [], resourcePlacements: [], transitions: [474, 475].map(x => ({ contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: x, lowerTileY: 406, upperTileX: x, upperTileY: 405 })) }));
};
const spruce = { id: 7, kind: 'tree_spruce', spaceId: 0, tileX: 470, tileY: 410, growthStage: 3 }, oak = { id: 8, kind: 'tree_oak', spaceId: 0, tileX: 471, tileY: 400, growthStage: 3 };

describe('the hill of the mage tower', () => {
  let before: MapDocumentV3, after: MapDocumentV3, made: ReturnType<typeof buildHill>;
  beforeAll(() => { before = land(); made = buildHill(before, { world_resource: [spruce, oak] }, registry, art, 'test'); after = parseMapDocumentV3(JSON.stringify(made.document)); }, 60_000);

  it('has the heights, the wood and the stairs of the drawing, and nothing left of the old hill', () => {
    for (let y = FRAME.minY; y <= FRAME.maxY; y += 1) for (let x = FRAME.minX; x <= FRAME.maxX; x += 1) {
      expect(made.plan.level(x, y), `${x},${y}`).toBe(hillLevel(x, y));
      if (hillWood(x, y)) expect(after.cells[`${x},${y}`]).toMatchObject({ collision: 'force_block', collisionReason: 'forest' });
    }
    expect(after.transitions).toHaveLength(STAIRS.length);
  });
  it('lets everybody walk from the road in the west to the door of the tower, round it, and behind the hill', () => {
    const { walk } = createIslandWalker(after), seen = new Set([TRAIL.at(-1)!.join(',')]), queue = [TRAIL.at(-1)!];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const to = `${x + a},${y + b}`;
      if (!seen.has(to) && x + a > FRAME.minX - 16 && x + a < FRAME.maxX + 8 && y + b > FRAME.minY - 8 && y + b < FRAME.maxY + 8 && walk(x, y, a, b) && walk(x + a, y + b, -a, -b)) { seen.add(to); queue.push([x + a, y + b]); }
    }
    expect([...GOALS, ...trailTiles(TRAIL)].filter(tile => !seen.has(tile.join(',')))).toEqual([]);
    expect(seen.has(TOWER.join(','))).toBe(false);
  });
  it('has its door where the content has it, and the way out ends before it', () => {
    const doors = [...registry.spaces.values()].flatMap(space => space.portals ?? []), way = (id: string) => doors.find(({ portalKind }) => portalKind === id)!;
    expect(way('mage_tower_enter')).toMatchObject({ fromSpace: 'space:island', fromTileX: DOORSTEP[0], fromTileY: DOORSTEP[1] - 1 });
    expect(way('mage_tower_exit')).toMatchObject({ toSpace: 'space:island', toTileX: DOORSTEP[0], toTileY: DOORSTEP[1] });
  });
  it('stands on pieces the content knows, wild plants and stones aside, and the tower and its lanterns shine at night', () => {
    const known = new Set([...registry.objects.values()].map(({ components }) => components.sprite?.asset));
    expect(HILL_PIECES.filter(name => !known.has(name as never) && !/^(?:nature|prop)_cf_/u.test(name))).toEqual([]);
    expect(['building_star_tower', 'prop_star_tower_lantern'].map(isClockLampAsset)).toEqual([true, true]);
  });
  it('gives a tree its place in the picture and takes the others away', () => {
    expect(made.moved.map(({ id }) => id)).toEqual(['7']); expect(made.felled.map(({ id }) => id)).toEqual([8]);
    expect(after.generatedSuppressions).toContain('resource-8');
  });
  it('is a change the world takes, and so is the way back', () => {
    for (const [a, b] of [[before, after], [after, wayBackFrom(after, before)]] as const) {
      expect(terrainPlacementRefusal(a, b)).toBeNull();
      expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(a, createMapDocumentDelta(a, b))))).toBe(mapDocumentSemanticHash(b));
    }
  });
  it('refuses a hill somebody has settled on, and a second tower', () => {
    expect(() => buildHill(before, { world_chest: [{ id: 1, spaceId: 0, tileX: 470, tileY: 408 }] }, registry, art, 'test')).toThrow('somebody has settled on the hill');
    expect(() => buildHill(after, {}, registry, art, 'test')).toThrow('already there');
  });
  it('knows its own door, which the content brings before the map, from the door of somebody else', () => {
    const door = (id: unknown) => ({ space_portal: [{ id, fromSpace: 0, fromTileX: DOORSTEP[0], fromTileY: DOORSTEP[1] - 1, toSpace: 9, toTileX: 1, toTileY: 1 }] });
    const own = [...registry.spaces.values()].flatMap(space => space.portals ?? []).find(({ portalKind }) => portalKind === 'mage_tower_enter')!;
    expect(() => buildHill(before, door(BigInt(own.runtimeId)), registry, art, 'test')).not.toThrow();
    expect(() => buildHill(before, door(12n), registry, art, 'test')).toThrow('somebody has settled on the hill');
  });
});
