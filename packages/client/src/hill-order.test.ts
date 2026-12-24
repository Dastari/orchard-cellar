import { describe, expect, it } from 'vitest';
import { raisedTerrainDepthEntries, raisedTerrainDepthLayers, raisedTerrainLayerMapY, raisedTerrainSurfaceRuns } from '@orchard/engine/raised-terrain-depth';
import { sortWorldDepthItems, type WorldDepthItem } from '@orchard/engine/renderer';
import type { TerrainArray } from '@orchard/engine/terrain-sampling';
import { bootstrapMachineCatalogue, createWorks, emptyMachine, type LandHeights } from '@orchard/sim/automation';
import { Railway, type RailWorld } from '@orchard/sim/railway';
import { RailwayClient } from './railway.js';
import { workshopDepthItems, workshopWorldItems } from './workshop-render.js';

/** A hill three steps high, from 4, 6 to 11, 19: deeper than the ground of a hill is laid ahead. */
const BACK = 6, FRONT = 19, SIZE = 26, X = 7;
const heights: LandHeights = { top: 3, level: ({ tileX, tileY }) => (tileX >= 4 && tileX <= 11 && tileY >= BACK && tileY <= FRONT ? 3 : 0) };
const each = <T extends Uint8Array | Int16Array>(list: T, value: (tile: { tileX: number; tileY: number }) => number): T => {
  list.forEach((_, i) => { list[i] = value({ tileX: i % SIZE, tileY: Math.floor(i / SIZE) }); });
  return list;
};
const cells = SIZE * SIZE;
const terrain: TerrainArray = {
  spaceId: 1, seed: 1, version: 1, width: SIZE, height: SIZE, biomes: new Uint8Array(cells).fill(4), blocked: new Uint8Array(cells), horseJumpableTerrain: new Uint8Array(cells),
  elevations: each(new Int16Array(cells), heights.level), dirtCliffRoles: new Uint8Array(cells), dirtTerraces: new Uint8Array(cells),
};
/** The ground of the hill as the game lays it, its rims included, by the tiles it covers. */
const ground: (WorldDepthItem & { covers: (x: number, y: number) => boolean })[] = [
  ...raisedTerrainSurfaceRuns(terrain, 0, 0, SIZE - 1, SIZE - 1).map(({ footY, mapY, elevation, tileY, firstTileX, lastTileX }) => ({
    tie: `ground:${tileY}:${firstTileX}`, footY, mapY, elevationLayer: elevation, depthPhase: 'surface' as const, draw: () => {}, covers: (x: number, y: number) => y === tileY && x >= firstTileX && x <= lastTileX,
  })),
  ...raisedTerrainDepthEntries(terrain, 0, 0, SIZE - 1, SIZE - 1).flatMap((entry) => raisedTerrainDepthLayers(entry).filter(({ stratum }) => stratum === 'cap').map((layer) => ({
    tie: `rim:${entry.tileY}:${entry.tileX}`, footY: entry.footY, depthOffset: entry.depthOffset, mapY: raisedTerrainLayerMapY(terrain, entry, layer), elevationLayer: layer.elevationLayer,
    depthPhase: layer.depthPhase, draw: () => {}, covers: (x: number, y: number) => x === entry.tileX && y === entry.tileY,
  }))),
];
const context = {} as CanvasRenderingContext2D, tile = (tileX: number, tileY: number) => ({ spaceId: 1, tileX, tileY });
/** A track right across the hill from back to front with a train on one row, and a belt beside it. */
function lying(row: number): WorldDepthItem[] {
  const world: RailWorld = { land: () => ({ kind: 'route', authorized: true }), loaded: () => true, clear: () => true, level: heights.level, travel: () => true, canBoard: () => true, canStand: () => true, waterSource: () => true };
  const rail = new Railway(world), client = new RailwayClient(() => {});
  for (let y = BACK; y <= FRONT; y++) expect(rail.place('a', tile(X, y))).toBe(true);
  expect(rail.spawn('a', 't', tile(X, row), row === BACK ? 'south' : 'north', 'locomotive')).toBe(true);
  client.heights = heights;
  client.update({ state: rail.state, revision: 1, spaceId: 1, actor: 'a', terrain: world }, 0);
  const belt = emptyMachine({ ...tile(X + 1, row), kind: 'belt_straight', direction: 'east', id: 1 });
  const works = { ...createWorks('a'), machines: [belt] }, camera = { spaceId: 1, scale: 1, cameraX: 0, cameraY: 0 };
  const items = [...workshopDepthItems({ camera, works, catalogue: bootstrapMachineCatalogue(), art: {}, items: {}, ms: 0, heights }), ...client.depthItems({ x: 0, y: 0, scale: 1 }, 0, () => {})];
  return workshopWorldItems(items.filter(({ on }) => on?.tileY === row), terrain, context);
}

describe('what lies on a hill, in the order of the world', () => {
  it('comes after its own ground and before whoever stands on it, from the back row to the front row', () => {
    for (let row = BACK; row <= FRONT; row++) {
      const things = lying(row);
      // The belt, its goods, the rail and the engine.
      expect(things, String(row)).toHaveLength(4);
      const somebody: WorldDepthItem = { tie: 'somebody', footY: row * 16 + 1 - 48, mapY: row * 16 + 1, elevationLayer: 3, depthPhase: 'entity', draw: () => {} };
      const order = sortWorldDepthItems<WorldDepthItem>([somebody, ...things, ...ground]), at = (item: WorldDepthItem) => order.findIndex(({ tie }) => tie === item.tie);
      const below = ground.filter(({ covers }) => covers(X, row) || covers(X + 1, row));
      expect(below.length, String(row)).toBeGreaterThan(0);
      for (const thing of things) {
        for (const piece of below) expect(at(thing), `row ${row}: ${thing.tie} over ${piece.tie}`).toBeGreaterThan(at(piece));
        expect(at(thing), `row ${row}: ${thing.tie} under somebody`).toBeLessThan(at(somebody));
      }
    }
  });

  it('draws tracks, belts, and trains in front of cliff-edge rocks standing north of their row (BUG-210)', () => {
    const row = BACK + 2;
    const things = lying(row);
    // A cliff-edge rock standing on the row north of the track and belt.
    const rockNorth: WorldDepthItem = {
      tie: '0-painted:3:stand:north',
      footY: (row - 1) * 16 + 12 - 48,
      mapY: (row - 1) * 16 + 12,
      elevationLayer: 3,
      depthPhase: 'entity',
      draw: () => {},
    };
    const order = sortWorldDepthItems<WorldDepthItem>([rockNorth, ...things, ...ground]);
    const at = (item: WorldDepthItem) => order.findIndex(({ tie }) => tie === item.tie);
    for (const thing of things) {
      expect(at(thing), `${thing.tie} in front of rockNorth`).toBeGreaterThan(at(rockNorth));
    }
  });
});
