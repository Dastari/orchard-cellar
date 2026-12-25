import { describe, expect, it } from 'vitest';
import { movePlayer, stairPacedPosition } from './movement.js';
import { stepNpcTowardPoint, type WanderingNpcState } from './npc.js';
import { FIXED_UNITS_PER_PIXEL as UNIT, TILE_SIZE_FIXED as TILE, type CollisionMap, type PlayerState } from './state.js';
import { expandStairRun } from './terrain-elevation.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';
import { USUAL_TRAVEL_PACE } from './travel-pace.js';
import { stepFollowingWildlife, stepPanickedWildlife, type AmbientWildlifeState } from './wildlife.js';

/** The stair stands on ground where sheep live, for animals that ask whether they do: X and Y are its corner of the map. */
const X = 340, Y = 300, SIZE = 360;
/** Level ground, a plateau of two levels behind it, and between them a stair three tiles wide whose bottom tile is row 14. */
function ground(stair = true): CollisionMap {
  const elevations = new Int16Array(SIZE * SIZE);
  if (stair) for (let y = 0; y < SIZE; y += 1) for (let x = 0; x < SIZE; x += 1) elevations[y * SIZE + x] = Math.max(0, Math.min(2, Y + 14 - y));
  const terrainTransitions = stair ? expandStairRun({ x: X + 10, y: Y + 14, direction: 'up', fromLevel: 0, toLevel: 2, width: 3 }) : [];
  return { width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), elevations, terrainTransitions, terrainMinimumElevation: 0,
    terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, elevations, terrainTransitions, 'stone_1') };
}
const at = (row: number) => ({ x: (X + 11) * TILE + TILE / 2, y: (Y + row) * TILE + TILE / 2 });
type Step = (position: { x: number; y: number }, tick: number, map: CollisionMap) => { x: number; y: number };
/** Steps from one row to the other. */
function crossing(step: Step, from: number, to: number, map: CollisionMap): number {
  let position = at(from), steps = 0;
  while ((to - from) * (at(to).y - position.y) > 0 && steps < 5_000) { position = step(position, steps, map); steps += 1; }
  return steps;
}
const goal = (down: boolean) => at(down ? 22 : 1);
const npc = (position: { x: number; y: number }, down: boolean): WanderingNpcState => ({ id: 1n, position, home: at(12), facing: down ? 'down' : 'up', moving: true, wanderDirection: null, nextDecisionTick: 0 });
const animal = (position: { x: number; y: number }): AmbientWildlifeState => ({ id: 1n, position, home: position, facing: 'up', moving: true, activity: 'up', nextDecisionTick: 10_000 } as unknown as AmbientWildlifeState);
const walkers = (down: boolean): Readonly<Record<string, Step>> => ({
  player: (position, _, map) => movePlayer({ position, facing: 'up', moving: true, location: 'overworld' } as unknown as PlayerState, down ? 'down' : 'up', map).position,
  enemy: (position, tick, collision) => stepNpcTowardPoint(npc(position, down), goal(down), tick, collision, 0).position,
  'animal that follows its friend': (position, authorityTick, collision) => stepFollowingWildlife(animal(position), { authorityTick, collision, friend: { x: position.x, y: position.y + (down ? 3 : -3) * TILE }, pace: USUAL_TRAVEL_PACE }).position,
});

describe('creatures on stairs', () => {
  it.each([['up', 17, 9], ['down', 9, 17]] as const)('take as much longer over a stair as players do, %s', (way, from, to) => {
    const extra = Object.entries(walkers(way === 'down')).map(([name, step]) => [name, crossing(step, from, to, ground()) / crossing(step, from, to, ground(false))] as const);
    const player = extra[0]![1]; expect(player).toBeGreaterThan(1.1);
    for (const [name, ratio] of extra) expect(ratio, name).toBeCloseTo(player, 1);
  });

  it('never hold anybody on a step, however slow, and leave level ground and sideways steps alone', () => {
    const map = ground();
    for (let y = at(16).y; y > at(10).y; y -= 1) expect(stairPacedPosition({ x: at(0).x, y }, { x: at(0).x, y: y - 1 }, map).y).toBe(y - 1);
    const level = { x: at(0).x, y: at(20).y - UNIT }; expect(stairPacedPosition(at(20), level, map)).toBe(level);
    const aside = { x: at(13).x + UNIT, y: at(13).y }; expect(stairPacedPosition(at(13), aside, map)).toBe(aside);
  });

  it('hold back an animal in panic, and none that flies', () => {
    const map = ground(), threat = { x: at(0).x, y: at(20).y }, run = (species: 'sheep' | 'butterfly', position = at(13)) => position.y - stepPanickedWildlife(animal(position), { species, authorityTick: 1, collision: map, threat }).position.y;
    expect(run('sheep')).toBeGreaterThan(0); expect(run('sheep')).toBeLessThan(run('sheep', at(19))); expect(run('butterfly')).toBe(run('butterfly', at(19)));
  });
});
