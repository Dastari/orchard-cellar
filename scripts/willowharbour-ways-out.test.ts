import { describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, createLiveIslandMapDocument, createMapDocumentDelta, createTileWalker, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type MapDocumentV3, type MapDocumentV3CellOverride } from '../packages/sim/src/index.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { GROUND, openShores, TRAIL_STEP, TRODDEN } from './willowharbour-village/ways-out.js';

/** The end of the hill beside the long shore as the map has it, from 143,340: digits are heights, `~` is water. */
const HILL = [
  '00000000~~~~~~~~~~~~00000000000000', '000000000~~00~~~~~~000000000000000', '00000000000000~~~~0000000000000000', '0000000000000000000111111100000000',
  '0000000000000000111111111111100000', '0000000000000111111111111111111100', '~~00000000011111111111111111111111', '~~~~~00011111111111111111111111111',
  '~~~~~01111111111111111111111111111', '~~~~~~1111111111111111111111111111', '~~~~~~1111111111111111111111111111',
];
const cell = (elevation: number, biome: 'meadow' | 'beach' = 'meadow'): MapDocumentV3CellOverride => ({ ...(elevation > 0 ? { elevation, cliffFamily: 'stone_1' } : {}), surface: biome === 'beach' ? 'sand' : 'grass', biome });
const map = ((): MapDocumentV3 => {
  const live = createLiveIslandMapDocument(), cells: Record<string, MapDocumentV3CellOverride> = {};
  HILL.forEach((line, y) => [...line].forEach((sign, x) => { cells[`${143 + x},${340 + y}`] = sign === '~' ? { surface: 'water', biome: 'water' } : cell(Number(sign)); }));
  for (const { tiles, from, to } of GROUND) if (from === 0) for (const [x, y] of tiles) { cells[`${x},${y}`] = cell(0, 'beach'); cells[`${x - 1},${y}`] ??= cell(to); }
  return parseMapDocumentV3(JSON.stringify({ ...live, cells, objects: [], transitions: [], resourcePlacements: [] }));
})();

describe('ways out of the low shores of Willowharbour', () => {
  const next = openShores(map);
  /** Tiles of the hill's end one walks to from a tile, there and back. */
  const reach = (document: MapDocumentV3, start: readonly [number, number]) => {
    const { walk } = createTileWalker(mapCollision(document)), seen = new Set([start.join(',')]), queue: (readonly [number, number])[] = [start];
    for (const [x, y] of queue) for (const [a, b] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) { const to = `${x + a},${y + b}`; if (!seen.has(to) && x + a > 142 && x + a < 177 && y + b > 339 && y + b < 351 && walk(x, y, a, b) && walk(x + a, y + b, -a, -b)) { seen.add(to); queue.push([x + a, y + b]); } }
    return seen;
  };

  it('lets people walk from the hill to both halves of the shore, which nobody could', () => {
    expect(reach(map, [160, 347]).has('145,342')).toBe(false);
    const from = reach(next, [160, 347]);
    expect(from.has('145,342')).toBe(true);
    expect(from.has('170,342')).toBe(true);
    // Feet have worn the whole trail, so all of it can be walked.
    expect(TRODDEN.filter(tile => !from.has(tile.join(',')))).toEqual([]);
  });
  it('is a change the world takes, and so is its undo', () => {
    expect(terrainPlacementRefusal(map, next)).toBeNull();
    expect(terrainPlacementRefusal(next, map)).toBeNull();
    for (const [a, b] of [[map, next], [next, map]] as const) expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(a, createMapDocumentDelta(a, b))))).toBe(mapDocumentSemanticHash(b));
  });
  it('changes the named tiles and nothing else', () => {
    const changed = Object.keys(next.cells).filter(key => JSON.stringify(next.cells[key]) !== JSON.stringify(map.cells[key])).sort(), named = new Set([...GROUND.flatMap(({ tiles }) => tiles), ...TRODDEN].map(tile => tile.join(',')));
    expect(changed).toEqual([...named].sort());
    expect(next.transitions).toEqual(TRAIL_STEP);
  });
  it('refuses ground that is not as it was drawn, such as a second time', () => { expect(() => openShores(next)).toThrow('is not as it was drawn'); });
});
