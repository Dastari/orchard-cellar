import { beforeAll, describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, createLiveIslandMapDocument, createMapDocumentDelta, createTileWalker, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type MapDocumentV3, type MapDocumentV3CellOverride, type TerrainTransition } from '../packages/sim/src/index.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { blockTiles, buildWall, RAMPS, TOP, TRAIL, WALL_FOOT } from './main-island/quarry-wall.js';
import { layRamps, RAMP_ISLANDS, trailTiles } from './main-island/ramps.js';

/** The heights of the hill as the map has them, from 348,319. */
const HILL = [
  '000000000000000000000000000000000000000000000', '000000000000000000000000000000000000000000000', '000000000000001111000000000000000000000000000',
  '000000001111111111111110000000000000000000000', '000000111111111111111111100000000000000000000', '000011111111111111111111111111110000000000000',
  '000111111111111111111111111111111111100000000', '001111111111222222211111111111111111111000000', '001111111122222222222111111111111111111110000',
  '001111111222222222222222222211111111111111000', '000111111222222222222222222222222111111111000', '000011111222222222222222222222222221111111100',
  '000001111222223332222222222222222221111111100', '000001111222233333333333222222221111111111000', '000001111222233333333333333222211111111110000',
  '000001111222222233333333333322211111111100000', '000001111222222222222233333322211111111000000', '000001111222222222222222222222211111000000000',
  '000011111222222222222222222222211110000000000', '000111111111222222222222222222211110000000000', '000111111111111111112222222222111111000000000',
  '000111111111111111111122222221111111000000000', '000001111111111111111122222211111111000000000', '000000001111111111111111111111111110000000000',
  '111000000000000011111111111111111100000000000', '111000000000000000111111111111111000000000000', '111000000000000000111111111111100000000000000',
  '111000000000000000000000000000000000000000000', '111000000000000000000000000000000000000000000', '111000000000000000000000000000000000000000000',
];
const hill = (): MapDocumentV3 => {
  const live = createLiveIslandMapDocument(), cells: Record<string, MapDocumentV3CellOverride> = {};
  HILL.forEach((line, y) => [...line].forEach((level, x) => { cells[`${348 + x},${319 + y}`] = { surface: 'grass', biome: 'highland', elevation: Number(level) }; }));
  const stair = (contourLevel: number, x: number, y: number) => [x, x + 1].map((tileX): TerrainTransition => ({ contourLevel, kind: 'slope', direction: 'up', lowerTileX: tileX, lowerTileY: y, upperTileX: tileX, upperTileY: y - 1 }));
  return parseMapDocumentV3(JSON.stringify({ ...live, cells, objects: [], resourcePlacements: [], transitions: [...stair(1, 368, 346), ...stair(2, 372, 342), ...stair(3, 372, 336)] }));
};
const quarry = { ramps: RAMP_ISLANDS.main.ramps.slice(0, 1), trails: RAMP_ISLANDS.main.trails.slice(0, 1) };
/** Tiles of the hill one walks to from the foot of the built stairs, there and back. */
const reach = (document: MapDocumentV3): Set<string> => {
  const { walk } = createTileWalker(mapCollision(document)), seen = new Set(['368,346']), queue: (readonly [number, number])[] = [[368, 346]];
  for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const to = `${x + a},${y + b}`; if (!seen.has(to) && x + a > 349 && x + a < 392 && y + b > 325 && y + b < 349 && walk(x, y, a, b) && walk(x + a, y + b, -a, -b)) { seen.add(to); queue.push([x + a, y + b]); } }
  return seen;
};

describe('the cut wall of the quarry', () => {
  let before: MapDocumentV3, after: MapDocumentV3, made: ReturnType<typeof buildWall>;
  const tree = { id: 7, kind: 'tree_oak', spaceId: 0, tileX: 371, tileY: 331 };
  beforeAll(() => {
    before = parseMapDocumentV3(JSON.stringify(layRamps(hill(), quarry)));
    made = buildWall(before, { world_resource: [tree] }); after = parseMapDocumentV3(JSON.stringify(made.document));
  }, 60_000);

  it('is one sheer face of four steps, thirteen tiles long', () => {
    const face = Array.from({ length: 13 }, (_, i) => 373 + i);
    expect(face.map(x => made.plan.level(x, WALL_FOOT))).toEqual(face.map(() => TOP));
    expect(face.map(x => made.plan.level(x, WALL_FOOT + 1))).toEqual(face.map(() => 0));
  });
  it('lets everybody walk to the top, by the stairs and three ramps', () => {
    const walked = reach(after);
    for (const [x, y] of RAMPS) expect([walked.has(`${x},${y}`), walked.has(`${x},${y - 1}`)]).toEqual([true, true]);
    expect(walked.has('380,343')).toBe(true);
    expect(trailTiles(TRAIL).filter(tile => !walked.has(tile.join(',')))).toEqual([]);
    expect(blockTiles().filter(([, , level]) => level === TOP).length).toBeGreaterThan(200);
  });
  it('moves the trail with the way, and the trees that stand in it', () => {
    const marked = Object.keys(after.cells).filter(key => after.cells[key]!.parts?.some(({ slot }) => slot === 'path:trodden')).sort();
    expect(marked).toEqual([...new Set(trailTiles(TRAIL).map(tile => tile.join(',')))].sort());
    expect(made.moved.map(({ id, from }) => [id, from])).toEqual([['7', [371, 331]]]);
    // Trees already moved away from an oasis by an earlier step are not moved again.
    const withOasis: MapDocumentV3 = { ...before, cells: { ...before.cells, '500,490': { surface: 'water', biome: 'oasis_water', elevation: 0 } }, resourcePlacements: [{ id: '99', originTileX: 501, originTileY: 490, tileX: 504, tileY: 490 }] };
    expect(buildWall(withOasis, { world_resource: [tree, { id: 99, kind: 'tree_palm', spaceId: 0, tileX: 501, tileY: 490 }] }).moved.map(({ id }) => id)).toEqual(['7']);
  });
  it('is a change the world takes, and so is the way back', () => {
    for (const [a, b] of [[before, after], [after, before]] as const) {
      expect(terrainPlacementRefusal(a, b)).toBeNull();
      expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(a, createMapDocumentDelta(a, b))))).toBe(mapDocumentSemanticHash(b));
    }
  });
  it('refuses a hill that is not as it was drawn, such as a second time', () => { expect(() => buildWall(after, {})).toThrow('is not as it was drawn'); });
});
