import { describe, expect, it } from 'vitest';
import { createMapChangeGround, createTileWalker, groundWithoutWayOut, mapChangeRefusal, MAP_CHANGE_TABLES, readMapChangeRefusal, rowsOnChangedGround, type MapChangeRowTables } from './map-change.js';
import { movementPositionAllowed, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { FIXED_UNITS_PER_PIXEL, TILE_SIZE_FIXED, type CollisionMap, type CollisionObstacle } from './state.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';

const SIZE = 24, T = TILE_SIZE_FIXED;
function land(closed: readonly (readonly [number, number])[] = [], more: Partial<CollisionMap> = {}): CollisionMap {
  const blocked = new Uint8Array(SIZE * SIZE); for (const [x, y] of closed) blocked[y * SIZE + x] = 1;
  return { width: SIZE, height: SIZE, blocked, elevations: new Uint8Array(SIZE * SIZE), terrainTransitions: [], obstacles: [], ...more };
}
const ring = (x: number, y: number) => [-1, 0, 1].flatMap(dy => [-1, 0, 1].flatMap(dx => dx === 0 && dy === 0 ? [] : [[x + dx, y + dy] as const]));
const all = { minX: 0, minY: 0, maxX: SIZE - 1, maxY: SIZE - 1 };
const fates = (before: CollisionMap, after: CollisionMap, tables: MapChangeRowTables, floats?: [(x: number, y: number) => boolean, (x: number, y: number) => boolean]) => rowsOnChangedGround({
  before: createMapChangeGround(before, () => 'grass', undefined, floats?.[0]), after: createMapChangeGround(after, () => 'grass', undefined, floats?.[1]), tables, box: all, starts: [[2, 2]], lamps: [],
}).rows.map(({ key, fate }) => `${key} ${fate}`);

describe('the tile walker', () => {
  it('takes no short cut that the movement rules would not take', () => {
    let seed = 7; const next = (below: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % below; };
    for (let round = 0; round < 6; round += 1) {
      const obstacles: CollisionObstacle[] = Array.from({ length: 14 }, () => { const left = next(SIZE * T), top = next(SIZE * T); return { left, top, right: left + 40 + next(2 * T), bottom: top + 40 + next(2 * T) }; });
      const elevations = new Uint8Array(SIZE * SIZE); for (let y = 6; y < 12; y += 1) for (let x = 6 + round; x < 15; x += 1) elevations[y * SIZE + x] = 1;
      const map = land(Array.from({ length: 40 }, () => [next(SIZE), next(SIZE)] as const), { obstacles, elevations }), { walk } = createTileWalker(map);
      for (let y = 1; y < SIZE - 1; y += 1) for (let x = 1; x < SIZE - 1; x += 1) for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        let from = { x: x * T + T / 2, y: y * T + T / 2 + PLAYER_HITBOX_FOOT_OFFSET + 1 }, open = movementPositionAllowed(from, from, map);
        for (let pixel = 0; open && pixel < T / FIXED_UNITS_PER_PIXEL; pixel += 1) { const to = { x: from.x + dx * FIXED_UNITS_PER_PIXEL, y: from.y + dy * FIXED_UNITS_PER_PIXEL }; open = movementPositionAllowed(from, to, map); from = to; }
        if (walk(x, y, dx, dy) !== open) expect.unreachable(`round ${round}: ${x},${y} by ${dx},${dy} should be ${open}`);
      }
    }
  });
});

describe('ground nobody gets out of', () => {
  /** Two steps high in the west, level ground in the east, and between them whatever a test wants. */
  const world = (level: (x: number, y: number) => number, more: Partial<CollisionMap> = {}, closed: readonly (readonly [number, number])[] = []) => {
    const elevations = Int16Array.from({ length: SIZE * SIZE }, (_, at) => level(at % SIZE, Math.floor(at / SIZE)));
    return land(closed, { elevations, terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, elevations, more.terrainTransitions ?? [], 'stone_1'), terrainMinimumElevation: 0, ...more });
  };
  const stuck = (map: CollisionMap, starts: readonly (readonly [number, number])[] = [[3, 3]]) => groundWithoutWayOut(map, createTileWalker(map), starts).map(({ level, entered, tiles }) => ({ level, entered, tiles: tiles.length }));
  const pit = (x: number, y: number) => x >= 10 && x < 16 && y >= 10 && y < 16 ? 0 : 2;

  it('finds the hollow one can climb down into, and no hill one can climb down from', () => {
    const [hollow, ...others] = stuck(world(pit));
    expect(hollow).toMatchObject({ level: 0, entered: true }); expect(hollow!.tiles).toBeGreaterThan(15); expect(others).toEqual([]);
    expect(stuck(world((x, y) => 2 - pit(x, y)))).toEqual([]);
  });
  it('is content with a way up, and with one more step down that leads out', () => {
    const terrainTransitions = [12, 13].flatMap((x): TerrainTransition[] => [[1, 16], [2, 17]].map(([contourLevel, upper]) => ({ contourLevel: contourLevel!, kind: 'slope', direction: 'down', lowerTileX: x, lowerTileY: upper! - 1, upperTileX: x, upperTileY: upper! })));
    expect(stuck(world((x, y) => x >= 12 && x < 14 && y === 16 ? 1 : pit(x, y), { terrainTransitions }))).toEqual([]);
    // The start lies on the lowest ground, the ledge in the middle has no stairs at all.
    expect(stuck(world((x) => x < 8 ? 4 : x < 14 ? 2 : 0), [[3, 3], [20, 3]])).toEqual([]);
  });
  it('knows ground that nobody can reach either', () => {
    const moat = Array.from({ length: SIZE }, (_, y) => [12, y] as const);
    expect(stuck(world(() => 0, {}, moat))).toEqual([{ level: 0, entered: false, tiles: expect.any(Number) as number }]);
  });
});

describe('what a new map does to what stands on it', () => {
  it('knows water, a wall, a lost way and a boat on dry land', () => {
    const chest = (id: string, tileX: number, tileY: number, extra: object = {}) => ({ id, tileX, tileY, ...extra });
    expect(fates(land(), land([[8, 8], ...ring(14, 14)]), { world_chest: [chest('water', 8, 8), chest('free', 9, 8), chest('shut in', 14, 14), chest('elsewhere', 8, 8, { spaceId: 4 })] }))
      .toEqual(['water blocked', 'free stays', 'shut in cut-off']);
    const wall = { obstacles: [{ left: 5 * T, right: 6 * T - 1, top: 5 * T, bottom: 6 * T - 1 }] };
    expect(fates(land(), land([], wall), { world_chest: [chest('a', 5, 5)] })).toEqual(['a blocked']);
    const wet = (x: number, y: number) => x === 20 && y === 20, dry = () => false, boat = { id: 'boat', x: 20.5 * T, y: 20.5 * T };
    expect(fates(land([[20, 20]]), land(), { world_npc: [boat] }, [wet, dry])).toEqual(['boat blocked']);
    expect(fates(land([[20, 20]]), land([[20, 20]]), { world_npc: [boat] }, [wet, wet])).toEqual(['boat stays']);
  });

  it('counts every tile a thing covers, and lets an animal walk out of a new wall', () => {
    const tables = { world_placeable: [{ id: 'house', tileX: 8, tileY: 8, tiles: [[8, 8], [9, 8]] }], world_npc: [{ id: 'hen', x: 9.5 * T, y: 8.5 * T, wild: true }, { id: 'person', x: 9.5 * T, y: 8.5 * T }] };
    expect(fates(land(), land([[9, 8]]), tables)).toEqual(['house blocked', 'hen stays', 'person blocked']);
    expect(fates(land(), land([[9, 8], ...ring(9, 8)]), { world_npc: tables.world_npc })).toEqual(['hen blocked', 'person blocked']);
  });

  it('looks at both ends of a door, at the way back from a delve, and names what was not handed over', () => {
    const { rows, missingTables } = rowsOnChangedGround({ before: createMapChangeGround(land(), () => ''), after: createMapChangeGround(land([[6, 6], [7, 7], [8, 8]]), () => ''), box: all, starts: [[2, 2]], lamps: [], tables: {
      space_portal: [{ id: 1, fromSpace: 0, fromTileX: 6, fromTileY: 6, toSpace: 9, toTileX: 1, toTileY: 1 }, { id: 2, fromSpace: 9, fromTileX: 1, fromTileY: 1, toSpace: 0, toTileX: 7, toTileY: 7 }],
      rogue_run_member: [{ returnSpaceId: 0, returnX: 8 * T + 5, returnY: 8 * T + 5 }] } });
    expect(rows.map(({ label, tileX, fate }) => [label, tileX, fate])).toEqual([['place a player comes back to', 8, 'blocked'], ['door', 6, 'blocked'], ['place in front of a door', 7, 'blocked']]);
    expect(missingTables).toHaveLength(Object.keys(MAP_CHANGE_TABLES).length - 2);
  });

  it('says a refusal so that Studio can read it', () => {
    const rows = Array.from({ length: 55 }, (_, id) => ({ table: 'world_chest' as const, label: 'chest', key: String(id), what: 'Oak chest', owner: 'secret', tileX: id, tileY: 3, fate: 'blocked' as const, because: 'something solid' }));
    const read = readMapChangeRefusal(`Error: ${mapChangeRefusal(rows)}`)!;
    expect(read.total).toBe(55); expect(read.rows).toHaveLength(40); expect(read.rows[1]).toEqual({ label: 'chest', what: 'Oak chest', tileX: 1, tileY: 3, fate: 'blocked', because: 'something solid' });
    expect(JSON.stringify(read)).not.toContain('secret');
    expect(readMapChangeRefusal('live_map_revision_conflict')).toBeNull(); expect(readMapChangeRefusal('map_change_refused:{')).toBeNull();
  });
});
