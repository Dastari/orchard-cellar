import { describe, expect, it } from 'vitest';
import { drawnIsland, liveIsland } from './farm-land-island.fixture.js';
import type { FarmIsland, FarmLand } from './farm-land.js';
import { farmBuildRefusal, type FarmPlotPlace } from './farm-land-plots.js';
import { farmCollision, farmFeetTile, farmGroundOf, farmShift, type FarmTile } from './farm-site.js';
import { FARM_STAIRS, farmLandWithStairs, farmShutsIn, farmStairAt, farmStairPrice, farmStairRefusal, farmStairSteps, farmStairTiles, type FarmStair, type FarmStairClimb, type FarmStairKind } from './farm-stairs.js';
import { movePlayer, PLAYER_HITBOX_FOOT_OFFSET as FOOT } from './movement.js';
import { TILE_SIZE_FIXED as T, type CollisionMap, type Direction, type PlayerState } from './state.js';

/** With the shoes in the middle of the tile. */
const middle = (tileX: number, tileY: number) => ({ x: (tileX + .5) * T, y: (tileY + .5) * T + FOOT });
/** Walks with the game's own steps until nothing moves any more or so many tiles are done. */
function walk(map: CollisionMap, { tileX, tileY }: FarmTile, direction: Direction, tiles: number): FarmTile {
  let player: PlayerState = { position: middle(tileX, tileY), facing: direction, moving: true, location: 'estate' };
  const goal = middle(tileX + (direction === 'right' ? tiles : direction === 'left' ? -tiles : 0), tileY + (direction === 'down' ? tiles : direction === 'up' ? -tiles : 0));
  for (let n = 0; n < 60 * tiles; n += 1) {
    const { x, y } = player.position;
    if (Math.abs(goal.x - x) + Math.abs(goal.y - y) < T / 8) break;
    player = movePlayer(player, direction, map);
    if (player.position.x === x && player.position.y === y) break;
  }
  return farmFeetTile(player.position);
}
const AHEAD = { up: [0, -1], right: [1, 0], left: [-1, 0] } as const, BACK = { up: 'down', right: 'left', left: 'right' } as const, CLIMBS = ['up', 'right', 'left'] as const;
const go = ({ tileX, tileY }: FarmTile, climb: FarmStairClimb, tiles: number): FarmTile => ({ tileX: tileX + AHEAD[climb][0] * tiles, tileY: tileY + AHEAD[climb][1] * tiles });

/** A square hill of so many steps in the middle of a meadow; the farm lies over it. */
const PLOT: FarmPlotPlace = { tileX: 10, tileY: 10 };
const hill = (steps: number, west = 11): FarmLand => {
  const heights = Array.from({ length: 24 }, (_, y) => Array.from({ length: 24 }, (_, x) => x >= west && x < 14 && y > 10 && y < 14 ? steps : 0).join(''));
  return farmGroundOf(drawnIsland(Array.from({ length: 24 }, () => 'g'.repeat(24)), { g: 'meadow' }, heights), PLOT);
};
const WEST = 12;
const every = (land: FarmLand, plot: FarmPlotPlace, kind: FarmStairKind, climb: FarmStairClimb): FarmStair[] => Array.from({ length: 1_600 }, (_, n) => ({ kind, climb, tileX: 80 + n % 40, tileY: 80 + Math.floor(n / 40) })).filter(stair => farmStairRefusal({ land, plot }, stair) === null);

describe('stairs an owner builds', () => {
  it.each([1, 2, 4].flatMap(steps => CLIMBS.map(climb => [steps, climb] as const)))('carry feet up and down over %i steps, climbing %s', (steps, climb) => {
    for (const kind of ['wood', 'stone'] as const) {
      // Edges bend, so a wide stair on the western side finds its straight piece on another hill.
      const land = hill(steps, kind === 'stone' && climb === 'right' ? WEST : 11), before = farmCollision(land, PLOT, 'ground');
      const places = every(land, PLOT, kind, climb);
      expect(places.length, kind).toBeGreaterThan(0);
      for (const stair of places) {
        const built = farmLandWithStairs(land, PLOT, [stair]), map = farmCollision(built, PLOT, 'ground');
        expect(farmStairSteps(land, PLOT, stair)).toBe(steps);
        const from = go(stair, climb, -1), to = go(stair, climb, steps + 1);
        expect(walk(before, from, climb, steps + 2)).not.toEqual(to);
        expect(walk(map, from, climb, steps + 2)).toEqual(to);
        expect(walk(map, to, BACK[climb], steps + 2)).toEqual(from);
      }
    }
  });

  it('lie on tiles nobody builds on afterwards, and never on another stair', () => {
    const land = hill(2), stair = every(land, PLOT, 'wood', 'right')[3]!, built = farmLandWithStairs(land, PLOT, [stair]), shift = farmShift(PLOT);
    const tiles = farmStairTiles(stair, 2);
    expect(tiles).toHaveLength(3);
    for (const { tileX, tileY } of tiles) expect(farmBuildRefusal(built, [PLOT], [{ x: tileX + shift.x, y: tileY + shift.y }])).toBe('stair');
    expect(farmStairRefusal({ land: built, plot: PLOT }, stair)).not.toBeNull();
    // The land itself is never touched, and side by side they make a wider one.
    expect(land.stairs).toEqual([]);
    expect(farmStairRefusal({ land: built, plot: PLOT }, { ...stair, tileY: stair.tileY + 1 })).toBeNull();
  });

  it('need a straight edge: one tile for wood, seven for stone; and none goes up from the north', () => {
    const land = hill(1), wood = every(land, PLOT, 'wood', 'up'), stone = every(land, PLOT, 'stone', 'up');
    expect(FARM_STAIRS.stone.wide + 2 * FARM_STAIRS.stone.beside).toBe(7);
    expect(wood.length).toBeGreaterThan(stone.length);
    for (const { tileX, tileY } of stone) for (let x = tileX - 1; x <= tileX + 1; x += 1) expect(wood).toContainEqual({ kind: 'wood', climb: 'up', tileX: x, tileY });
    const top = wood[0]!, north = { ...top, tileY: 85 };
    expect(farmStairAt({ land, plot: PLOT }, 'wood', north, 'down').refusal).toBe('no_cliff');
  });

  it('are found from the foot and from the edge above, the way one looks first', () => {
    const land = hill(1), stair = every(land, PLOT, 'wood', 'left')[2]!;
    expect(farmStairAt({ land, plot: PLOT }, 'wood', stair, 'left')).toEqual({ stair, refusal: null });
    expect(farmStairAt({ land, plot: PLOT }, 'wood', go(stair, 'left', 1), 'left')).toEqual({ stair, refusal: null });
  });

  it('keep clear of the line and of the house', () => {
    const land = hill(1), stair = every(land, PLOT, 'wood', 'up')[0]!;
    expect(farmStairRefusal({ land, plot: PLOT }, { ...stair, tileY: 130 })).toBe('line');
    expect(farmStairRefusal({ land, plot: PLOT }, stair, { tileX: stair.tileX, tileY: stair.tileY })).toBe('house');
  });

  it('cost by the step of height', () => {
    expect(farmStairPrice('wood', 1)).toEqual([{ itemKind: 'beam', quantity: 2 }, { itemKind: 'plank', quantity: 4 }]);
    expect(farmStairPrice('stone', 3)).toEqual([{ itemKind: 'cut_stone', quantity: 36 }]);
  });

  it('must stay while somebody on the hill has no other way down', () => {
    const land = hill(1), [first, second] = [every(land, PLOT, 'wood', 'up')[0]!, every(land, PLOT, 'wood', 'left')[0]!], map = (...stairs: FarmStair[]) => farmCollision(farmLandWithStairs(land, PLOT, stairs), PLOT, 'ground');
    const top = go(first, 'up', 3), above = middle(top.tileX, top.tileY), below = middle(first.tileX, first.tileY + 2);
    expect(farmShutsIn(map(first), map(), [above])).toBe(true);
    expect(farmShutsIn(map(first), map(), [below])).toBe(false);
    expect(farmShutsIn(map(first, second), map(second), [above])).toBe(false);
    // Whoever is up there without a stair is held by nobody.
    expect(farmShutsIn(map(), map(), [above])).toBe(false);
  });

  it('reach every larger piece of high ground on the hills of the island', () => {
    const live: FarmIsland = liveIsland();
    for (const plot of [{ tileX: 186, tileY: 355 }, { tileX: 440, tileY: 479 }, { tileX: 434, tileY: 497 }]) {
      const land = farmGroundOf(live, plot), found = CLIMBS.map(climb => every(land, plot, 'wood', climb));
      for (const [n, places] of found.entries()) for (const stair of places) {
        const steps = farmStairSteps(land, plot, stair), climb = CLIMBS[n]!, map = farmCollision(farmLandWithStairs(land, plot, [stair]), plot, 'ground');
        expect(walk(map, go(stair, climb, -1), climb, steps + 2), JSON.stringify(stair)).toEqual(go(stair, climb, steps + 1));
        expect(walk(map, go(stair, climb, steps + 1), BACK[climb], steps + 2), JSON.stringify(stair)).toEqual(go(stair, climb, -1));
      }
      expect(found.flat().length).toBeGreaterThan(0);
    }
  });
});
