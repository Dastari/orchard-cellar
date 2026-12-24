import { describe, expect, it } from 'vitest';
import { climbFacing, climbPose, climbPush, climbTicks, CLIMB_PUSH_TICKS, findClimbDownLanding, findClimbUpLanding, isClimbDirection } from './climb.js';
import { movePlayer, PLAYER_HITBOX_FOOT_OFFSET as FOOT, terrainPlaneAtPosition } from './movement.js';
import { TILE_SIZE_FIXED as TILE, type CollisionMap, type CollisionObstacle, type Direction, type PlayerState, type Vec2Fixed } from './state.js';
import type { TerrainTransition } from './terrain-elevation.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';

const SIZE = 40;
interface More { readonly transitions?: readonly TerrainTransition[]; readonly water?: (x: number, y: number) => boolean; readonly obstacles?: readonly CollisionObstacle[] }
function land(level: (x: number, y: number) => number, { transitions = [], water = () => false, obstacles = [] }: More = {}): CollisionMap {
  const at = <T>(read: (x: number, y: number) => T): T[] => Array.from({ length: SIZE * SIZE }, (_, index) => read(index % SIZE, Math.floor(index / SIZE)));
  const elevations = Int16Array.from(at(level));
  return { width: SIZE, height: SIZE, blocked: Uint8Array.from(at((x, y) => water(x, y) ? 1 : 0)), elevations, terrainTransitions: transitions, terrainMinimumElevation: 0, obstacles,
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, elevations, transitions, 'stone_1') };
}
const middle = (tileX: number, tileY: number): Vec2Fixed => ({ x: tileX * TILE + TILE / 2, y: tileY * TILE + TILE / 2 + FOOT });
const tileOf = ({ x, y }: Vec2Fixed): string => `${Math.floor(x / TILE)},${Math.floor((y - FOOT - 1) / TILE)}`;
/** Walks until nothing moves any more. */
function push(from: Vec2Fixed, direction: Direction, map: CollisionMap): Vec2Fixed {
  let player = { position: from, facing: direction, moving: true, location: 'overworld' } as unknown as PlayerState;
  for (let step = 0; step < 600; step += 1) player = movePlayer(player, direction, map);
  return player.position;
}
/** A hill in the middle: columns and rows 10 to 29. */
const hill = (steps: number) => (x: number, y: number): number => x >= 10 && x < 30 && y >= 10 && y < 30 ? steps : 0;
const EDGES = [['down', '20,29', '20,30'], ['up', '20,10', '20,9'], ['left', '10,20', '9,20'], ['right', '29,20', '30,20']] as const;

describe('climbing down', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8].flatMap(steps => EDGES.map(([direction, edge, below]) => ({ steps, direction, edge, below }))))('goes $direction from $steps steps, right to the foot of the wall', ({ steps, direction, edge, below }) => {
    const map = land(hill(steps)), stands = push(middle(20, 20), direction, map);
    expect(tileOf(stands)).toBe(edge);
    const landing = findClimbDownLanding(stands, direction, map)!;
    expect(tileOf(landing)).toBe(below);
    expect(terrainPlaneAtPosition(landing, map)).toBe(0);
    // From there one walks away as from any other place.
    expect(push(landing, direction, map)).not.toEqual(landing);
  });

  it('does not begin on open ground, before a wall that goes up, or at a slant', () => {
    const map = land(hill(3));
    for (const direction of ['up', 'down', 'left', 'right', 'idle', 'downLeft'] as const) expect(findClimbDownLanding(middle(20, 20), direction, map)).toBeNull();
    expect(findClimbDownLanding(push(middle(20, 36), 'up', map), 'up', map)).toBeNull();
    expect(findClimbDownLanding(push(middle(20, 20), 'down', map), 'downLeft', map)).toBeNull();
  });

  it('needs dry and free ground below', () => {
    const wet = land(hill(3), { water: (_, y) => y >= 30 }), stands = push(middle(20, 20), 'down', wet);
    expect(findClimbDownLanding(stands, 'down', wet)).toBeNull();
    // A brook right at the foot is no place to land, and nobody jumps over it.
    const brook = land(hill(3), { water: (_, y) => y === 30 });
    expect(findClimbDownLanding(push(middle(20, 20), 'down', brook), 'down', brook)).toBeNull();
    const box = (top: number, bottom: number): CollisionObstacle => ({ left: 19 * TILE, right: 22 * TILE, top: top * TILE, bottom: bottom * TILE });
    const full = land(hill(3), { obstacles: [box(30, 34)] });
    expect(findClimbDownLanding(push(middle(20, 20), 'down', full), 'down', full)).toBeNull();
  });

  it('stops on a ledge on the way, and goes on from there', () => {
    const wide = land((x, y) => hill(5)(x, y) || (y >= 30 && y < 33 && x >= 10 && x < 30 ? 2 : 0));
    const ledge = findClimbDownLanding(push(middle(20, 20), 'down', wide), 'down', wide)!;
    expect([tileOf(ledge), terrainPlaneAtPosition(ledge, wide)]).toEqual(['20,30', 2]);
    const ground = findClimbDownLanding(push(ledge, 'down', wide), 'down', wide)!;
    expect(terrainPlaneAtPosition(ground, wide)).toBe(0);
  });

  it('does not cross a ditch to ground as high as before', () => {
    const map = land((x, y) => y === 20 ? 0 : 3);
    const landing = findClimbDownLanding(push(middle(20, 15), 'down', map), 'down', map);
    expect(landing === null || terrainPlaneAtPosition(landing, map) === 0).toBe(true);
  });

  it('is not for rooms, whose walls are heights too', () => {
    const map = land(hill(3)), stands = push(middle(20, 20), 'down', map);
    expect(findClimbDownLanding(stands, 'down', { ...map, fixedTerrainPlane: 0 })).toBeNull();
  });
});

describe('climbing up', () => {
  const WALLS = [['up', 20, 36, '20,30', '20,29'], ['down', 20, 3, '20,9', '20,10'], ['left', 36, 20, '30,20', '29,20'], ['right', 3, 20, '9,20', '10,20']] as const;
  it.each([1, 2, 3].flatMap(steps => WALLS.map(([direction, x, y, foot, top]) => ({ steps, direction, x, y, foot, top }))))('goes $direction a wall of $steps steps and back', ({ steps, direction, x, y, foot, top }) => {
    const map = land(hill(steps)), stands = push(middle(x, y), direction, map);
    expect(tileOf(stands)).toBe(foot);
    expect(findClimbUpLanding(stands, direction, map, () => steps - 1)).toBeNull();
    const landing = findClimbUpLanding(stands, direction, map, () => steps)!;
    expect(tileOf(landing)).toBe(top);
    expect(terrainPlaneAtPosition(landing, map)).toBe(steps);
    expect(push(landing, direction, map)).not.toEqual(landing);
    const back = findClimbDownLanding(push(landing, climbFacing(direction), map), climbFacing(direction), map)!;
    expect(tileOf(back)).toBe(foot);
  });
  it('asks for the skill only before a wall, and needs room on top', () => {
    let asked = 0; const steps = () => { asked += 1; return 3; }, map = land(hill(2));
    expect(findClimbUpLanding(middle(20, 20), 'up', map, steps)).toBeNull();
    expect(findClimbUpLanding(push(middle(20, 20), 'down', map), 'down', map, steps)).toBeNull();
    expect(asked).toBe(0);
    const tree = land(hill(2), { obstacles: [{ left: 19 * TILE, right: 22 * TILE, top: 27 * TILE, bottom: 30 * TILE - 1 }] });
    expect(findClimbUpLanding(push(middle(20, 36), 'up', tree), 'up', tree, steps)).toBeNull();
    const pond = land(hill(2), { water: (_, y) => y === 29 });
    expect(findClimbUpLanding(push(middle(20, 36), 'up', pond), 'up', pond, steps)).toBeNull();
  });
});

describe('pushing over an edge', () => {
  /** The world's own order of things, for one player who holds one key. */
  function hold(map: CollisionMap, keys: (tick: number) => Direction | null, ticks: number) {
    let position = middle(20, 27), actionKind = 'none', actionStartedTick = 0n; const went: number[] = [];
    for (let tick = 1; tick <= ticks; tick += 1) {
      const key = keys(tick), now = BigInt(tick), pushes = key !== null && isClimbDirection(key) ? key : null, before = position;
      const climb = pushes !== null && climbPush({ actionKind, actionStartedTick }, now) === 'go' ? findClimbDownLanding(position, pushes, map) : null;
      if (climb !== null) { went.push(tick); position = climb; actionKind = 'jump'; actionStartedTick = now; continue; }
      for (let step = 0; step < 3; step += 1) position = movePlayer({ position, facing: 'down', moving: true, location: 'overworld' } as unknown as PlayerState, key, map).position;
      const atEdge = position.x === before.x && position.y === before.y && pushes !== null && climbPush({ actionKind, actionStartedTick }, now) !== 'busy' && findClimbDownLanding(position, pushes, map) !== null;
      const next = atEdge ? 'edge' : 'none';
      if (next !== actionKind) { actionKind = next; actionStartedTick = now; }
    }
    return { went, position };
  }
  const map = land(hill(6));
  it('takes half a second of standing at the edge', () => {
    const stop = (() => { let position = middle(20, 27), tick = 0; for (;;) { tick += 1; const before = position; for (let step = 0; step < 3; step += 1) position = movePlayer({ position, facing: 'down', moving: true, location: 'overworld' } as unknown as PlayerState, 'down', map).position; if (position.y === before.y) return tick; } })();
    const { went, position } = hold(map, () => 'down', stop + CLIMB_PUSH_TICKS + 2);
    expect(went).toEqual([stop + CLIMB_PUSH_TICKS]);
    expect(terrainPlaneAtPosition(position, map)).toBe(0);
  });
  it('is called off by letting go, and by walking along the edge', () => {
    expect(hold(map, tick => tick % 9 === 0 ? null : 'down', 300).went).toEqual([]);
    expect(hold(map, tick => tick % 2 === 0 ? 'downLeft' : 'down', 60).went).toEqual([]);
  });
  it('waits for the work in hand', () => {
    expect(climbPush({ actionKind: 'swing_axe', actionStartedTick: 100n }, 105n)).toBe('busy');
    expect(climbPush({ actionKind: 'swing_axe', actionStartedTick: 100n }, 110n)).toBe('wait');
    expect(climbPush({ actionKind: 'edge', actionStartedTick: 100n }, 109n)).toBe('wait');
    expect(climbPush({ actionKind: 'edge', actionStartedTick: 100n }, 110n)).toBe('go');
    expect((['up', 'down', 'left', 'right'] as const).map(climbFacing)).toEqual(['down', 'up', 'right', 'left']);
  });
});

describe('the way of a climber', () => {
  const top = { x: 100, y: 200, level: 5 }, foot = { x: 100, y: 500, level: 0 }, ticks = climbTicks(5, 0);
  it('takes a second for each step and ends where the world put them', () => {
    expect(ticks).toBe(100);
    expect(climbPose(top, foot, 1_100, 1_000)).toEqual({ x: 100, footY: 200, level: 5, facing: 'up', progress: 0 });
    expect(climbPose(top, foot, 1_100, 1_100)).toEqual({ x: 100, footY: 500, level: 0, facing: 'up', progress: 1 });
    expect(climbPose(top, foot, 1_100, 1_100.5)).toBeNull();
    expect(climbPose(top, foot, 1_100, 990)!.progress).toBe(0);
  });
  it('goes over the edge first and then evenly along the wall, the same way up as down', () => {
    let before = climbPose(top, foot, 1_100, 1_000)!;
    for (let tick = 1_001; tick <= 1_100; tick += 1) {
      const now = climbPose(top, foot, 1_100, tick)!, up = climbPose(foot, top, 1_100, 2_100 - tick)!;
      expect(now.level).toBeLessThanOrEqual(before.level);
      expect(before.level - now.level).toBeLessThan(.06);
      expect([up.footY, up.level]).toEqual([expect.closeTo(now.footY, 6), expect.closeTo(now.level, 6)]);
      before = now;
    }
    expect(climbPose(top, foot, 1_100, 1_020)!.footY).toBe(500);
  });
  it('looks at the wall on every side, and is no climb on level ground', () => {
    const sides = [[-160, 0, 'right'], [160, 0, 'left'], [0, -160, 'down'], [0, 160, 'up']] as const;
    for (const [dx, dy, facing] of sides) expect(climbPose(top, { x: top.x + dx, y: top.y + dy, level: 1 }, 80, 40)!.facing).toBe(facing);
    expect(climbPose(top, { ...foot, level: 5 }, 80, 40)).toBeNull();
  });
});
