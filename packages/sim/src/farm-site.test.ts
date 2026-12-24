import { describe, expect, it } from 'vitest';
import { FARM_BLOCK, farmKindAt, farmLevelAt, type FarmIsland } from './farm-land.js';
import { drawnIsland, liveIsland, northStair } from './farm-land-island.fixture.js';
import { farmBuildRefusal, farmPlotRefusal, type FarmPlotPlace } from './farm-land-plots.js';
import { farmLandRule } from './farm-land-rules.js';
import { farmArrival, farmCollision, farmDoor, farmEdgeWalls, farmFeetTile, farmOwnsTile, farmReturn, farmShift, farmTilesBeyond, planFarm, type FarmPlan } from './farm-site.js';
import { movePlayer, positionCollides } from './movement.js';
import { homesteadBoundaryTiles, homesteadPathTiles, homesteadPlayableTile, homesteadPlotBounds, homesteadTentTile, instanceSpaceDefinitionFor, FARM_LAND_TIER, HOMESTEAD_TENT_TILE } from './spaces.js';
import { TILE_SIZE_FIXED as T, type CollisionMap, type Direction, type PlayerState } from './state.js';

const middle = (tileX: number, tileY: number) => ({ x: (tileX + .5) * T, y: (tileY + .5) * T });
/** Walks with the game's own steps until the next tile is reached or nothing moves any more. */
function walk(map: CollisionMap, tileX: number, tileY: number, direction: Direction, tiles = 1): { readonly tileX: number; readonly tileY: number } {
  let player: PlayerState = { position: middle(tileX, tileY), facing: direction, moving: true, location: 'estate' };
  const goal = middle(tileX + (direction === 'right' ? tiles : direction === 'left' ? -tiles : 0), tileY + (direction === 'down' ? tiles : direction === 'up' ? -tiles : 0));
  for (let n = 0; n < 40 * tiles; n += 1) {
    const { x, y } = player.position;
    if (Math.abs(goal.x - x) + Math.abs(goal.y - y) < T / 8) break;
    player = movePlayer(player, direction, map);
    if (player.position.x === x && player.position.y === y) break;
  }
  return farmFeetTile(player.position);
}
const WAYS = [['down', 0, 1], ['right', 1, 0], ['left', -1, 0], ['up', 0, -1]] as const;
const live = liveIsland();
const plan = (island: FarmIsland, plot: FarmPlotPlace): FarmPlan => { const made = planFarm(island, plot, [], []); if (typeof made === 'string') throw new Error(made); return made; };
/** On the live island: a hill with stairs, a river bank, a wood. */
const HILLS: readonly FarmPlotPlace[] = [{ tileX: 186, tileY: 355 }, { tileX: 440, tileY: 479 }, { tileX: 434, tileY: 497 }];

describe('a farm on the land of the island', () => {
  it('has a space of its own without fence, path and gate, and old farms keep theirs', () => {
    const space = instanceSpaceDefinitionFor(10_000, { spaceId: 10_000, sizeTier: FARM_LAND_TIER, homeTileX: 97, homeTileY: 101 })!;
    expect([space.generator, space.sizeTiles, space.homesteadTent]).toEqual(['homestead', 208, { tileX: 97, tileY: 101 }]);
    expect(homesteadBoundaryTiles(208)).toEqual([]);
    expect(homesteadPathTiles(208)).toEqual([]);
    const own = Array.from({ length: 208 * 208 }, (_, n) => [n % 208, Math.floor(n / 208)] as const).filter(([x, y]) => homesteadPlayableTile(x, y, 208));
    expect(own).toHaveLength(1_600);
    expect(own.every(([x, y]) => farmOwnsTile(x, y))).toBe(true);
    expect(homesteadTentTile({ homeTileX: 0, homeTileY: 0 })).toEqual(HOMESTEAD_TENT_TILE);
    expect(homesteadPlotBounds()).toEqual({ minimumX: 48, maximumX: 79, minimumY: 48, maximumY: 79 });
  });

  it('gives the house level ground that one can walk to', () => {
    for (const plot of HILLS) {
      const { land, house } = plan(live, plot), shift = farmShift(plot), tiles = Array.from({ length: 35 }, (_, n) => ({ x: house.tileX + shift.x + n % 5 - 2, y: house.tileY + shift.y + Math.floor(n / 5) - 5 }));
      expect(farmBuildRefusal(land, [plot], tiles)).toBeNull();
      expect(farmDoor(farmCollision(land, plot, 'ground'), farmCollision(land, plot, 'ground'), plot, house)).toBeDefined();
    }
  });
  it('is refused where a house has no room', () => {
    // A rock without a stair, and one low corner that is too small.
    const rocks = drawnIsland(Array.from({ length: 24 }, () => 'g'.repeat(24)), { g: 'meadow' }, Array.from({ length: 24 }, (_, y) => Array.from({ length: 24 }, (_, x) => x > 9 && x < 15 && y > 9 && y < 15 && x + y > 20 ? 1 : 0).join('')));
    const plot = { tileX: 10, tileY: 10 };
    expect(farmPlotRefusal(rocks, plot, [])).toBeNull();
    expect(planFarm(rocks, plot, [], [])).toBe('no_house');
  });

  it('walks as its land says: on the level, over stairs, never through rock or water', () => {
    for (const plot of HILLS.slice(0, 2)) {
      const { land } = plan(live, plot), map = farmCollision(land, plot, 'ground'), shift = farmShift(plot);
      let wrong = 0, climbed = 0, seen = 0;
      const walks = (x: number, y: number) => farmLandRule(farmKindAt(land, x + shift.x, y + shift.y))!.walk, level = (x: number, y: number) => farmLevelAt(land, x + shift.x, y + shift.y);
      const stair = new Set(map.terrainTransitions!.map(s => `${s.lowerTileX},${s.lowerTileY}>${s.upperTileX},${s.upperTileY}`));
      const lanes = new Set(map.terrainTransitions!.flatMap(s => [`${s.lowerTileX},${s.lowerTileY}`, `${s.upperTileX},${s.upperTileY}`]));
      for (let y = 80; y < 120; y += 1) for (let x = 80 + y % 2; x < 120; x += 2) {
        if (positionCollides(middle(x, y), map)) continue;
        for (const [way, dx, dy] of WAYS) {
          const nx = x + dx, ny = y + dy, up = stair.has(`${x},${y}>${nx},${ny}`) || stair.has(`${nx},${ny}>${x},${y}`);
          if (!up && (lanes.has(`${x},${y}`) || lanes.has(`${nx},${ny}`))) continue;
          const arrives = walk(map, x, y, way), there = arrives.tileX === nx && arrives.tileY === ny, may = walks(nx, ny) && (level(nx, ny) === level(x, y) || up);
          seen += 1;
          if (up && there) climbed += 1;
          if (there && !may) wrong += 1;
          // Right behind a wall and at its foot the shoes stop early, as on the island. Anywhere else the way is open.
          if (!there && may && [-1, 0, 1].every(j => [-1, 0, 1].every(i => walks(nx + i, ny + j) && level(nx + i, ny + j) === level(x, y)))) wrong += 1;
        }
      }
      expect(wrong).toBe(0);
      expect(seen).toBeGreaterThan(2_000);
      expect(climbed > 0 || stair.size === 0).toBe(true);
    }
  });

  it('lets everybody out over the line on every side where the ground goes on, and closes what lies beyond', () => {
    const plot = { tileX: 434, tileY: 497 }, { land } = plan(live, plot), map = farmCollision(land, plot, 'ground');
    let out = 0;
    for (const { tileX, tileY } of farmTilesBeyond()) {
      const side = WAYS.find(([, dx, dy]) => farmOwnsTile(tileX - dx, tileY - dy));
      if (side === undefined || positionCollides(middle(tileX, tileY), map)) continue;
      const [way, dx, dy] = side, arrives = walk(map, tileX - dx, tileY - dy, way, 6);
      expect(Math.max(Math.abs(arrives.tileX - tileX), Math.abs(arrives.tileY - tileY))).toBeLessThanOrEqual(1);
      if (!farmOwnsTile(arrives.tileX, arrives.tileY)) out += 1;
    }
    expect(out).toBeGreaterThan(80);
    expect(farmCollision(land, plot, 'water').blocked[79 * 208 + 90]).toBe(1);
  });

  const meadow = drawnIsland(Array.from({ length: 40 }, () => 'g'.repeat(40)), { g: 'meadow' });
  it('comes in at the same place of the larger land, on the same height, never into a shut corner', () => {
    const plot = { tileX: 12, tileY: 12 }, { land } = plan(meadow, plot), map = farmCollision(land, plot, 'ground');
    const at = farmArrival(map, plot, { x: 13.5 * T, y: 15.5 * T }, 0)!;
    expect(farmFeetTile(at).tileX).toBe(80 + 12);
    expect(Math.abs(farmFeetTile(at).tileY - (80 + 28))).toBeLessThanOrEqual(6);
    // A pen of walls round that place: one comes out beside it.
    const tile = farmFeetTile(at), pen = Array.from({ length: 25 }, (_, n) => [n % 5 - 2, Math.floor(n / 5) - 2] as const).filter(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) === 2)
      .map(([x, y]) => ({ left: (tile.tileX + x) * T, right: (tile.tileX + x + 1) * T - 1, top: (tile.tileY + y) * T, bottom: (tile.tileY + y + 1) * T - 1 }));
    const beside = farmFeetTile(farmArrival({ ...map, obstacles: pen }, plot, { x: 13.5 * T, y: 15.5 * T }, 0)!);
    expect(Math.max(Math.abs(beside.tileX - tile.tileX), Math.abs(beside.tileY - tile.tileY))).toBeGreaterThan(2);
  });

  it('puts everybody back where they came from, or beside it, never across a cliff or a river', () => {
    const width = 30, blocked = new Uint8Array(width * width), elevations = new Int16Array(width * width);
    for (let y = 0; y < width; y += 1) { blocked[y * width + 12] = 1; for (let x = 0; x < width; x += 1) if (y < 9) elevations[y * width + x] = 1; }
    const box = (x: number, y: number) => ({ left: x * T, right: (x + 1) * T - 1, top: y * T, bottom: (y + 1) * T - 1 }), island = (obstacles: ReturnType<typeof box>[]): CollisionMap => ({ width, height: width, blocked, elevations, terrainTransitions: [], obstacles });
    expect(farmReturn(island([]), middle(11, 10))).toEqual(middle(11, 10));
    const beside = farmFeetTile(farmReturn(island([box(11, 10), box(11, 9), box(11, 11)]), middle(11, 10))!);
    expect(beside.tileX).toBeLessThanOrEqual(11);
    expect(beside.tileY).toBeGreaterThanOrEqual(9);
    expect(farmReturn({ ...island([]), blocked: new Uint8Array(width * width).fill(1) }, middle(11, 10))).toBeNull();
  });

  it('has a door for the people of the island, from the south where it can', () => {
    const plot = { tileX: 12, tileY: 12 }, { land, house } = plan(meadow, plot), farm = farmCollision(land, plot, 'ground');
    const island: CollisionMap = { width: 40, height: 40, blocked: new Uint8Array(1_600), elevations: new Int16Array(1_600), terrainTransitions: [], obstacles: [] };
    const door = farmDoor(island, farm, plot, house)!;
    expect(door.island.tileY).toBe(17);
    expect(door.farm.tileY).toBe(119);
    expect(farmDoor({ ...island, blocked: new Uint8Array(1_600).fill(1) }, farm, plot, house)).toBeNull();
  });

  it('shows the edges of its cliffs as walls, open at the stairs', () => {
    const rows = Array.from({ length: 40 }, () => 'g'.repeat(40)), heights = Array.from({ length: 40 }, (_, y) => (y < 14 ? '1' : '0').repeat(40)), plot = { tileX: 12, tileY: 12 };
    const without = plan(drawnIsland(rows, { g: 'meadow' }, heights), plot), stairs = plan(drawnIsland(rows, { g: 'meadow' }, heights, northStair(1, 14, 14)), plot);
    const walls = (made: FarmPlan) => farmEdgeWalls(farmCollision(made.land, plot, 'ground')).filter(({ top, bottom }) => bottom - top < 2).length;
    expect(walls(without)).toBe(42);
    expect(walls(stairs)).toBe(39);
    expect(FARM_BLOCK).toBe(8);
  });
});
