import { beforeAll, describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, createLiveIslandMapDocument, createMapDocumentDelta, createTileWalker, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type MapDocumentV3, type MapDocumentV3CellOverride } from '../packages/sim/src/index.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { blockTiles, buildWall, newEdges, TOP, TRAIL, WALL_FOOT } from './main-island/moor-wall.js';
import { trailTiles } from './main-island/ramps.js';

/** The flat ground of the moor, as wide as this test looks. */
const moor = (): MapDocumentV3 => {
  const cells: Record<string, MapDocumentV3CellOverride> = {};
  for (let y = 328; y <= 360; y += 1) for (let x = 442; x <= 484; x += 1) cells[`${x},${y}`] = { surface: 'grass', biome: 'plains', elevation: 0 };
  return parseMapDocumentV3(JSON.stringify({ ...createLiveIslandMapDocument(), cells, objects: [], resourcePlacements: [], transitions: [] }));
};
/** Tiles one walks to from the open moor, there and back. */
const reach = (document: MapDocumentV3): Set<string> => {
  const { walk } = createTileWalker(mapCollision(document)), seen = new Set(['450,352']), queue: (readonly [number, number])[] = [[450, 352]];
  for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const to = `${x + a},${y + b}`; if (!seen.has(to) && x + a > 443 && x + a < 483 && y + b > 329 && y + b < 359 && walk(x, y, a, b) && walk(x + a, y + b, -a, -b)) { seen.add(to); queue.push([x + a, y + b]); } }
  return seen;
};

describe('the head of the moor', () => {
  let before: MapDocumentV3, after: MapDocumentV3, made: ReturnType<typeof buildWall>;
  const trees = [{ id: 7, kind: 'tree_oak', spaceId: 0, tileX: 467, tileY: 344 }, { id: 8, kind: 'tree_birch', spaceId: 0, tileX: 446, tileY: 332 }];
  beforeAll(() => { before = moor(); made = buildWall(before, { world_resource: trees }); after = parseMapDocumentV3(JSON.stringify(made.document)); }, 60_000);

  it('stands alone, with a sheer face of five steps beside the way up', () => {
    const face = Array.from({ length: 6 }, (_, i) => 470 + i);
    expect(face.map(x => made.plan.level(x, WALL_FOOT))).toEqual(face.map(() => TOP));
    expect(face.map(x => made.plan.level(x, WALL_FOOT + 1))).toEqual(face.map(() => 0));
  });
  it('has one way up, all along the trail, a step at a time', () => {
    const walked = reach(after), trail = trailTiles(TRAIL);
    expect(trail.filter(tile => !walked.has(tile.join(',')))).toEqual([]);
    expect([...new Set(trail.map(([x, y]) => made.plan.level(x, y)))]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(new Set(after.transitions.map(({ contourLevel }) => contourLevel))).toEqual(new Set([1, 2, 3, 4, 5]));
  });
  it('leaves nobody on ground that cannot be reached: only the edges are shut', () => {
    const walked = reach(after), edges = new Set(newEdges(made.plan).map(tile => tile.join(',')));
    expect(made.plan.changed().map(tile => tile.join(',')).filter(tile => !walked.has(tile) && !edges.has(tile))).toEqual([]);
    expect(blockTiles().filter(tile => walked.has(tile.join(','))).length).toBeGreaterThan(200);
  });
  it('moves only the trees that stand in the way', () => { expect(made.moved.map(({ id, from }) => [id, from])).toEqual([['7', [467, 344]]]); });
  it('is a change the world takes, and so is the way back', () => {
    for (const [a, b] of [[before, after], [after, before]] as const) {
      expect(terrainPlacementRefusal(a, b)).toBeNull();
      expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(a, createMapDocumentDelta(a, b))))).toBe(mapDocumentSemanticHash(b));
    }
  });
  it('refuses ground that is not flat, such as a second time', () => { expect(() => buildWall(after, {})).toThrow('is not flat'); });
});
