import { describe, expect, it } from 'vitest';
import { applyMapDocumentDelta, createLiveIslandMapDocument, createMapDocumentDelta, createTileWalker, mapDocumentSemanticHash, parseMapDocumentV3, terrainPlacementRefusal, type MapDocumentV3, type MapDocumentV3CellOverride, type TerrainTransition } from '../packages/sim/src/index.js';
import { mapCollision } from '../packages/engine/src/island-walker.js';
import { layRamps, RAMP_ISLANDS, trailTiles, type Ramp, type RampIsland } from './main-island/ramps.js';

/** A bare island with one straight cliff behind each of these ramps and the stairs of today in it, on the levels the hills have. */
const map = ({ ramps }: RampIsland): MapDocumentV3 => {
  const live = createLiveIslandMapDocument(), cells: Record<string, MapDocumentV3CellOverride> = {}, transitions: TerrainTransition[] = [];
  const hill = ({ foot: [x, y], stairs: [first, lanes] }: Ramp): void => {
    for (let b = y - 2; b <= y + 1; b += 1) for (let a = x - 4; a <= x + 6; a += 1) cells[`${a},${b}`] = { surface: 'grass', biome: 'meadow', ...(b < y ? { elevation: 1, cliffFamily: 'stone_1' } : {}), ...(a === first ? { parts: [{ slot: 'surface', family: 'village_trail' }] } : {}) };
    for (let lane = first; lane < first + lanes; lane += 1) transitions.push({ contourLevel: 1, kind: 'slope', direction: 'up', lowerTileX: lane, lowerTileY: y, upperTileX: lane, upperTileY: y - 1 });
  };
  ramps.forEach(hill);
  return parseMapDocumentV3(JSON.stringify({ ...live, cells, objects: [], transitions, resourcePlacements: [] }));
};
const inTheSea = (foot: Ramp['foot'], width: 1 | 2, stairs: Ramp['stairs']): RampIsland => ({ ramps: [{ foot, width, stairs }], trails: [[[foot[0], foot[1] + 1], [foot[0], foot[1] - 2]]] });

describe('natural ramps instead of built stairs', () => {
  const narrow = inTheSea([84, 415], 1, [83, 3]), wide = inTheSea([84, 415], 2, [84, 2]), before = map(narrow), after = layRamps(before, narrow);
  const up = (document: MapDocumentV3, x: number): boolean => { const { walk } = createTileWalker(mapCollision(document)); return walk(x, 415, 0, -1) && walk(x, 414, 0, 1); };

  it('lead up where the stairs did, and the cliff closes beside them', () => {
    expect([83, 84, 85].map(x => up(before, x))).toEqual([true, true, true]);
    expect([83, 84, 85].map(x => up(after, x))).toEqual([false, true, false]);
    expect([84, 85].map(x => up(layRamps(map(wide), wide), x))).toEqual([true, true]);
  });
  it('take the old path away where it would run into the cliff, and lay the trail', () => {
    const parts = (x: number, y: number) => (after.cells[`${x},${y}`]?.parts ?? []).map(({ slot }) => slot);
    expect([parts(83, 414), parts(83, 415), parts(83, 416)]).toEqual([[], [], ['surface']]);
    expect([413, 414, 415, 416].map(y => parts(84, y))).toEqual(Array.from({ length: 4 }, () => ['path:trodden']));
  });
  it('are a change the world takes, and so is the way back', () => {
    for (const [a, b] of [[before, after], [after, before]] as const) {
      expect(terrainPlacementRefusal(a, b)).toBeNull();
      expect(mapDocumentSemanticHash(parseMapDocumentV3(applyMapDocumentDelta(a, createMapDocumentDelta(a, b))))).toBe(mapDocumentSemanticHash(b));
    }
  });
  it('refuse a way up that is not as it was drawn, such as a second time', () => { expect(() => layRamps(after, narrow)).toThrow('is not as it was drawn'); });

  it('have a trail over every ramp of the main island, tile beside tile', () => {
    const { ramps, trails } = RAMP_ISLANDS.main, tiles = trails.map(trailTiles), marked = new Set(tiles.flat().map(tile => tile.join(',')));
    expect(marked.size).toBe(tiles.flat().length);
    for (const trail of tiles) for (const [i, [x, y]] of trail.entries()) if (i > 0) expect(Math.abs(x - trail[i - 1]![0]) + Math.abs(y - trail[i - 1]![1])).toBe(1);
    for (const { foot: [x, y] } of ramps) expect([marked.has(`${x},${y}`), marked.has(`${x},${y - 1}`)]).toEqual([true, true]);
  });
});
