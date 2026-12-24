import { beforeAll, describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, collisionTileIsBlocked, createLiveIslandMapDocument, createMapDocumentDelta, createTileWalker, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type CollisionMap, type MapDocumentV3, type MapDocumentV3CellOverride } from '../packages/sim/src/index.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { blockTiles, buildWall, LAST_ROW, TOP, WALL_FOOT } from './main-island/red-wall.js';

/** The ground there as the map has it, from 298,422: grass, dry grass, bare desert, beach and sea. */
const GROUND = [
  '~~~~~~~~~~~:::,,,,,,""""""""""""', '~~~~~~~~~~~::::,,,,,,"""""""""""', '~~~~~~~~~~~~:::,,,,,,,""""""""""', '~~~~~~~~~~~~:::,,,,,,,""""""""""', '~~~~~~~~~~~~:::,,,,,,,""""""""""',
  '~~~~~~~~~:::::,,,,,,,,""""""""""', '~~~~~~~~::::::,,,,,,,,""""""""""', '~~~~~~~::::::,,,,,,,,,""""""""""', '~~~~~~::::,,,,,,,,,,,,""""""""""', '~~~~~~:::,,,,,,,,,,,,,""""""""""', '~~~~~:::,,,,......,,,,,"""""""""',
  '~~~:::::,,,.......,,,,,"""""""""', ':::::::,,,........,,,,""""""""""', '::::::,,,,........,,,,""""""""""', '::::,,,,,.......,,,,,,""""""""""', '::,,,,,,........,,,,,"""""""""""', ',,,,,,..........,,""""""""""""""', ',,,,..........,,,,""""""""""""""',
];
const KIND: Readonly<Record<string, MapDocumentV3CellOverride>> = { '"': { surface: 'grass', biome: 'plains', elevation: 0 }, ',': { surface: 'grass', biome: 'savanna', elevation: 0 }, '.': { surface: 'grass', biome: 'desert', elevation: 0 }, ':': { surface: 'sand', biome: 'beach', elevation: 0 }, '~': { surface: 'water', biome: 'water', elevation: 0 } };
const desert = (): MapDocumentV3 => {
  const cells: Record<string, MapDocumentV3CellOverride> = {}; GROUND.forEach((line, y) => [...line].forEach((kind, x) => { cells[`${298 + x},${422 + y}`] = KIND[kind]!; }));
  return parseMapDocumentV3(JSON.stringify({ ...createLiveIslandMapDocument(), cells, objects: [], resourcePlacements: [], transitions: [] }));
};
const around = ([x, y]: readonly [number, number]) => [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]] as const;

describe('the red wall in the desert', () => {
  let before: MapDocumentV3, after: MapDocumentV3, made: ReturnType<typeof buildWall>, ground: CollisionMap;
  const all = blockTiles(), block = new Set(all.map(tile => tile.join(','))), rim = all.filter(tile => around(tile).some(next => !block.has(next.join(',')))), inside = all.filter(tile => !rim.includes(tile));
  const trees = [{ id: 7, kind: 'tree_acacia', spaceId: 0, tileX: 315, tileY: 431 }, { id: 8, kind: 'tree_oak', spaceId: 0, tileX: 326, tileY: 424 }];
  beforeAll(() => { before = desert(); made = buildWall(before, { world_resource: trees }); after = parseMapDocumentV3(JSON.stringify(made.document)); ground = mapCollision(after); }, 60_000);

  it('is one sheer face of six steps, fourteen tiles long, and nothing leads up', () => {
    const face = Array.from({ length: 14 }, (_, i) => 308 + i);
    expect(face.map(x => [made.plan.level(x, WALL_FOOT), made.plan.level(x, WALL_FOOT + 1)])).toEqual(face.map(() => [TOP, 0]));
    expect(after.transitions).toEqual([]);
  });
  it('is shut: its whole rim is blocked, which stops climbers and ropes, and nobody walks in', () => {
    expect(rim.filter(([x, y]) => !collisionTileIsBlocked(ground, x, y))).toEqual([]);
    const { walk } = createTileWalker(ground);
    expect(rim.filter(([x, y]) => around([x, y]).some(([a, b]) => !block.has(`${a},${b}`) && walk(a, b, x - a, y - b)))).toEqual([]);
    // Open ground inside is not blocked: the map check takes that for a mistake.
    expect(inside.filter(([x, y]) => collisionTileIsBlocked(ground, x, y))).toEqual([]); expect(inside.length).toBeGreaterThan(20);
  });
  it('keeps the ground south of row 436 as it is, and the beach', () => {
    expect(made.plan.changed().filter(([x, y]) => y > LAST_ROW || made.plan.groundBefore(x, y) === 'beach' || made.plan.groundBefore(x, y) === 'sea')).toEqual([]);
  });
  it('moves the trees off its top, where nobody could fell them', () => {
    expect(made.moved.map(({ id }) => id)).toEqual(['7']); expect(block.has(made.moved[0]!.to.join(','))).toBe(false);
  });
  it('sends no tree to the ground south of it, and leaves trees already moved by an earlier step where they stand', () => {
    const dense = Array.from({ length: 14 }, (_, i) => ({ id: 20 + i, kind: 'tree_acacia', spaceId: 0, tileX: 308 + i, tileY: WALL_FOOT }));
    const withOasis: MapDocumentV3 = { ...before, cells: { ...before.cells, '500,490': { surface: 'water', biome: 'oasis_water', elevation: 0 } }, resourcePlacements: [{ id: '99', originTileX: 501, originTileY: 490, tileX: 504, tileY: 490 }] };
    const { moved } = buildWall(withOasis, { world_resource: [...dense, { id: 99, kind: 'tree_palm', spaceId: 0, tileX: 501, tileY: 490 }] });
    expect(moved).toHaveLength(14); expect(moved.filter(({ to }) => to[1] > LAST_ROW)).toEqual([]);
  });
  it('is a change the world takes, and so is the way back', () => {
    for (const [a, b] of [[before, after], [after, before]] as const) {
      expect(terrainPlacementRefusal(a, b)).toBeNull();
      expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(a, createMapDocumentDelta(a, b))))).toBe(mapDocumentSemanticHash(b));
    }
  });
  it('refuses ground that is not flat, such as a second time', () => { expect(() => buildWall(after, {})).toThrow('is not flat'); });
});
