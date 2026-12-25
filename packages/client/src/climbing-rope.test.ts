import { describe, expect, it, vi } from 'vitest';
import { deckLayer } from '@orchard/sim/deck';
import { bootstrapContentRegistry, PLAYER_HITBOX_FOOT_OFFSET as FOOT, runtimeTilesetResolver, SURVIVAL_BIOMES, terrainPlaneCollisionBytesForElevationGrid, TILE_SIZE_FIXED as TILE, type ClimbDirection, type CollisionMap, type RopePlace } from '@orchard/sim';
import type { GroundChunkCache } from '@orchard/engine/ground-cache';
import type { OverworldArt } from '@orchard/engine/overworld-art';
import { enqueueRaisedTerrainDepth } from '@orchard/engine/raised-terrain-depth';
import type { TerrainArray } from '@orchard/engine/terrain-array';
import type { LoadedAsset } from '@orchard/ui';
import { ClimbingRopes, ropeOnWall, ropeParts, type ClimbStrength, type RopeRow } from './climbing-rope.js';
import { createGameplayPainter, sortGameplayWorldDepthItems } from './gameplay-painter.js';

const SIZE = 32, me = { toHexString: () => 'me' }, other = { toHexString: () => 'other' };
/** A hill: columns 6 to 23, rows 12 to 19, on ground of the given height. */
const heights = (steps: number, ground = 0) => Int16Array.from({ length: SIZE * SIZE }, (_, index) => { const x = index % SIZE, y = Math.floor(index / SIZE); return x >= 6 && x < 24 && y >= 12 && y < 20 ? ground + steps : ground; });
const terrain = (steps: number, ground = 0) => ({ spaceId: 0, seed: 1, version: 1, width: SIZE, height: SIZE, biomes: new Uint8Array(SIZE * SIZE).fill(SURVIVAL_BIOMES.indexOf('meadow')), blocked: new Uint8Array(SIZE * SIZE),
  horseJumpableTerrain: new Uint8Array(SIZE * SIZE), elevations: heights(steps, ground), dirtTerraces: new Uint8Array(SIZE * SIZE), dirtCliffRoles: new Uint8Array(SIZE * SIZE), defaultCliffFamily: 'stone_1',
  tilesets: runtimeTilesetResolver(bootstrapContentRegistry().tilesets), terrainTransitions: [] }) as unknown as TerrainArray;
const land = (steps: number): CollisionMap => ({ width: SIZE, height: SIZE, blocked: new Uint8Array(SIZE * SIZE), elevations: heights(steps), terrainTransitions: [], terrainMinimumElevation: 0, obstacles: [],
  terrainPlaneBlocked: terrainPlaneCollisionBytesForElevationGrid(SIZE, SIZE, heights(steps), [], 'stone_1') });
const row = (tileX: number, tileY: number, direction: string, steps: number, owner = me): RopeRow => ({ id: 7n, owner, spaceId: 0, tileX, tileY, direction, steps });
const at = (x: number, y: number) => ({ x: x * TILE + TILE / 2, y: y * TILE + TILE / 2 + FOOT });
/** The rows of the screen that a piece fills, by its name, counted from the row of the tile on top. */
const drawn = (place: RopePlace, level = 0) => ropeParts(place, level).flatMap(part => part.pieces.map(({ frame, bottom }) => [frame, bottom / 16 - 1 - part.level - place.tileY]));

describe('the pictures of a rope', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('fill a wall of %i steps without a gap', steps => {
    const place = { tileX: 10, tileY: 19, steps };
    const front = drawn({ ...place, direction: 'up' }), side = drawn({ ...place, direction: 'left' });
    // Before the wall from the edge down to the ground of the next tile; beside the hill down to the ground of the same row.
    expect(front).toEqual([['edge', -steps], ...Array.from({ length: steps }, (_, step) => ['middle', step + 1 - steps]), ['foot', 1]]);
    expect(side).toEqual([['edge_right', -steps], ...Array.from({ length: steps - 1 }, (_, step) => ['middle', step + 1 - steps]), ['foot', 0]]);
    expect(drawn({ ...place, direction: 'right' }).map(([, at]) => at)).toEqual(side.map(([, at]) => at));
    expect(drawn({ ...place, direction: 'down' })).toEqual([['edge_back', -steps]]);
    // On high ground everything lies as much higher.
    expect(drawn({ ...place, direction: 'up' }, 2)).toEqual(front.map(([frame, at]) => [frame, Number(at) - 2]));
  });
  it('hang outside the hill, the same way on both sides', () => {
    const place = { tileX: 10, tileY: 19, steps: 4 }, [right, left] = (['left', 'right'] as const).map(direction => ropeParts({ ...place, direction }, 0)[0]!.pieces.map(({ x }) => x - 168));
    expect(right).toEqual(left!.map(x => -x)); expect(right!.at(-1)).toBeGreaterThan(8);
  });
  it('hang before the parapet of a deck, and behind whoever stands at their foot', () => {
    const place = { tileX: 10, tileY: 19, steps: 2 }, foot = 20 * 16;
    for (const direction of ['up', 'down'] as const) for (const { footY } of ropeParts({ ...place, direction }, 0, true)) { expect(footY).toBeGreaterThan(foot); expect(footY).toBeLessThan(foot + 6); }
    for (const direction of ['left', 'right'] as const) expect(ropeParts({ ...place, direction }, 0, true)).toEqual(ropeParts({ ...place, direction }, 0));
    expect(ropeParts({ ...place, direction: 'up' }, 0, true).map(({ level, pieces }) => [level, pieces])).toEqual(ropeParts({ ...place, direction: 'up' }, 0).map(({ level, pieces }) => [level, pieces]));
  });
  it('are gone with the wall', () => {
    expect(ropeOnWall(terrain(4), row(10, 19, 'up', 4))).toEqual({ place: { tileX: 10, tileY: 19, direction: 'up', steps: 4 }, level: 0 });
    expect(ropeOnWall(terrain(4, 1), row(10, 19, 'up', 4))!.level).toBe(1);
    for (const gone of [row(10, 19, 'up', 5), row(10, 15, 'up', 4), row(10, 19, 'sideways', 4)]) expect(ropeOnWall(terrain(4), gone)).toBeNull();
  });
});

describe('a rope among everything else', () => {
  const context = new Proxy({} as Record<string, unknown>, { get: (target, key) => target[key as string] ?? (() => undefined), set: (target, key, value) => { target[key as string] = value; return true; } }) as unknown as CanvasRenderingContext2D;
  const art = { name: 'prop_climbing_rope' } as LoadedAsset;
  const SIDES: readonly (readonly [ClimbDirection, number, number, number, number])[] = [['up', 12, 19, 12, 20], ['left', 23, 16, 24, 16], ['right', 6, 16, 5, 16]];
  it.each([1, 4, 8].flatMap(steps => SIDES.map(side => [steps, ...side] as const)))('%i steps, climbed %s: before the wall and behind whoever stands at its foot', async (steps, direction, x, y, footX, footY) => {
    const map = terrain(steps), projectionAt = () => 0;
    const painter = createGameplayPainter({ terrain: map, context, scale: 1, seasonalDynamic: false, projectionAt, projectionFromElevation: level => level * 16, drawWorldReceiver: (_x, _y, draw) => draw() });
    enqueueRaisedTerrainDepth(painter.worldDepthItems, context, {} as OverworldArt, map, {} as GroundChunkCache, 0, -SIZE * 16, 1, SIZE * 16, SIZE * 32);
    const ropes = new ClimbingRopes({ rows: () => [row(x, y, direction, steps)], hang: () => undefined, take: () => undefined, climb: () => undefined }, async () => art);
    const scene = { context, terrain: map, spaceId: 0, cameraX: 0, cameraY: 0, scale: 1, visible: () => true, enqueue: painter.enqueueWorldDepth };
    ropes.enqueue(scene); await Promise.resolve(); ropes.enqueue(scene);
    for (const [name, tileX, tileY] of [['top', x, y], ['foot', footX, footY]] as const) painter.enqueueWorldDepth(tileX * 16 + 8, tileY * 16 + 6, { footY: tileY * 16 + 6, tie: `player:${name}`, draw: () => undefined });
    const order = sortGameplayWorldDepthItems(painter.worldDepthItems).map(item => item.debugTie!), hangs = order.map((tie, place) => tie.startsWith('rope:') ? place : -1).filter(place => place >= 0);
    expect(hangs).toHaveLength(direction === 'up' ? 2 : 1);
    expect(order.indexOf('player:foot')).toBeGreaterThan(Math.max(...hangs));
    expect(order.indexOf('player:top')).toBeGreaterThan(Math.min(...hangs));
    // The rock of this column, up to the row of the rope.
    const rock = order.flatMap((tie, place) => { const [kind, , part, tileY, tileX] = tie.split(':'); return kind === '0-terrain' && Number(tileX) === x && Number(tileY) <= y + (part === 'cap' ? 0 : direction === 'up' ? 1 : 0) ? [place] : []; });
    expect(rock.length).toBeGreaterThan(0);
    expect(Math.max(...rock)).toBeLessThan(Math.max(...hangs));
  });
  it('asks for its picture once, and only when a rope is in sight', async () => {
    const load = vi.fn(async () => art), rows: RopeRow[] = [], ropes = new ClimbingRopes({ rows: () => rows, hang: () => undefined, take: () => undefined, climb: () => undefined }, load);
    const scene = { context, terrain: terrain(3), spaceId: 0, cameraX: 0, cameraY: 0, scale: 1, visible: () => true, enqueue: vi.fn() };
    ropes.enqueue(scene); expect(load).not.toHaveBeenCalled();
    rows.push(row(12, 19, 'up', 3)); ropes.enqueue({ ...scene, visible: () => false }); ropes.enqueue({ ...scene, spaceId: 5 }); expect(load).not.toHaveBeenCalled();
    ropes.enqueue(scene); ropes.enqueue(scene); expect(load).toHaveBeenCalledTimes(1);
    await Promise.resolve(); ropes.enqueue(scene); expect(scene.enqueue).toHaveBeenCalledTimes(2);
  });
});

/** A new player, well rested. */
const NEW: ClimbStrength = { throwSteps: 2, stepCostCenti: 3500, vigourCenti: 10_000, skill: 0 };
describe('the keys', () => {
  const make = (rows: readonly RopeRow[] = []) => { const host = { rows: () => rows, hang: vi.fn(), take: vi.fn(), climb: vi.fn() }; return { host, ropes: new ClimbingRopes(host, async () => ({}) as LoadedAsset) }; };
  it('E takes back what is one\'s own and in reach, at both ends', () => {
    const { host, ropes } = make([row(12, 19, 'up', 4)]);
    for (const y of [19, 20]) { const found = ropes.interactions('me', 0, at(12, y)); expect(found.map(({ prompt }) => prompt)).toEqual(['[E] Take the rope back']); found[0]!.activate(); }
    expect(host.take.mock.calls).toEqual([[7n], [7n]]);
    expect([ropes.interactions('me', 0, at(12, 23)), ropes.interactions('me', 3, at(12, 19)), ropes.interactions('other', 0, at(12, 19)), ropes.interactions(null, 0, at(12, 19))]).toEqual([[], [], [], []]);
    expect(make([row(12, 19, 'up', 4, other)]).ropes.interactions('me', 0, at(12, 19))).toEqual([]);
  });
  it('says before a wall whether the strength will do, by the rope that hangs there or by skill', () => {
    const says = (steps: number, able: Partial<ClimbStrength> = {}, rows: readonly RopeRow[] = [row(12, 19, 'up', steps)], x = 12, y = 20, facing = 'up') => make(rows).ropes.wallHint(0, { position: at(x, y), facing }, () => land(steps), () => ({ ...NEW, ...able }));
    expect([says(2), says(4), says(4, { vigourCenti: 100 }), says(4, { stepCostCenti: 2000 })]).toEqual(['Push on to climb, 2 steps high', 'Push on to climb, 4 steps high. You would tire after 2',
      'Push on to climb, 4 steps high. You are too tired to climb it now', 'Push on to climb, 4 steps high']);
    // Without a rope only for whoever has the skill, and never beside the rope, at a slant or on top.
    expect([says(2, {}, []), says(2, { skill: 1 }, []), says(2, { skill: 2 }, [])]).toEqual([null, null, 'Push on to climb, 2 steps high']);
    expect([says(2, {}, undefined, 13), says(2, {}, undefined, 12, 20, 'upLeft'), says(2, {}, undefined, 12, 19, 'down'), says(2, {}, undefined, 12, 21)]).toEqual([null, null, null, null]);
  });
  it('F says what the rope can do here, and does it', () => {
    const { host, ropes } = make(), says = (selected: string, x: number, y: number, facing: string, steps = 3, able: Partial<ClimbStrength> = {}) => ropes.prompt(selected, 0, { position: at(x, y), facing }, () => land(steps), () => ({ ...NEW, ...able }));
    expect(says('climbing_rope', 12, 19, 'down')).toBe('[F] Let the rope down, 3 steps high');
    expect(says('climbing_rope', 12, 20, 'up', 1)).toBe('[F] Throw the rope up, 1 step high');
    expect(says('climbing_rope', 12, 20, 'up')).toBe('This wall is 3 steps high. You can throw a rope 2');
    expect(says('climbing_rope', 12, 20, 'up', 3, { throwSteps: 3 })).toBe('[F] Throw the rope up, 3 steps high. You would tire after 2');
    expect(says('climbing_rope', 12, 20, 'up', 2, { vigourCenti: 3000 })).toBe('[F] Throw the rope up, 2 steps high. You are too tired to climb it now');
    expect([says('climbing_rope', 12, 20, 'up', 9), says('climbing_rope', 12, 16, 'down'), says('rope', 12, 19, 'down'), ropes.prompt('climbing_rope', 0, null, () => land(3), () => NEW), ropes.prompt('climbing_rope', 0, { position: at(12, 19), facing: 'down' }, () => null, () => NEW)]).toEqual([null, null, null, null, null]);
    // Where a rope hangs already, nobody is asked to hang another one: from below nor from above, but next to it and in another land.
    const beside = make([row(12, 19, 'up', 2, other)]).ropes, asks = (x: number, y: number, facing: string, spaceId = 0) => beside.prompt('climbing_rope', spaceId, { position: at(x, y), facing }, () => land(2), () => NEW);
    expect([asks(12, 20, 'up'), asks(12, 19, 'down')]).toEqual([null, null]);
    expect([asks(13, 20, 'up'), asks(12, 20, 'up', 5)]).toEqual(['[F] Throw the rope up, 2 steps high', '[F] Throw the rope up, 2 steps high']);
    expect([ropes.use('axe'), host.hang.mock.calls.length, ropes.use('climbing_rope'), host.hang.mock.calls.length]).toEqual([false, 0, true, 1]);
  });
  it('says at the edge of a deck what the rope does there, over a parapet as well, and why it does nothing over water', () => {
    const { ropes, host } = make([row(13, 6, 'up', 2, other)]), wet = land(3), flat = { ...wet, elevations: new Int16Array(SIZE * SIZE), blocked: Uint8Array.from(wet.blocked, (_, index) => index === 7 * SIZE + 15 ? 1 : 0),
      decks: deckLayer([{ id: 'bridge', tileX: 10, tileY: 4, height: 2, rows: ['......', '......', '######'], ends: [] }])! }, map = () => flat, stands = (x: number, y: number, deck: boolean) => ({ ...at(x, y), deck });
    const says = (x: number, y: number, deck: boolean, facing: string) => ropes.prompt('climbing_rope', 0, { position: stands(x, y, deck), facing }, map, () => ({ ...NEW, throwSteps: 2 }));
    expect([says(12, 5, true, 'down'), says(12, 4, true, 'up'), says(12, 7, false, 'up'), says(15, 5, true, 'down'), says(13, 5, true, 'down')])
      .toEqual(['[F] Let the rope down, 2 steps high', '[F] Let the rope down, 2 steps high', '[F] Throw the rope up, 2 steps high', 'No dry, open ground below: no place for a rope', null]);
    expect(ropes.wallHint(0, { position: stands(13, 5, true), facing: 'down' }, map, () => NEW)).toBe('Push on to climb down the rope, 2 steps high');
    // Up again with the key, from the foot only.
    const up = ropes.interactions('me', 0, stands(13, 7, false), map, () => NEW); expect(up.map(({ prompt }) => prompt)).toEqual(['[E] Climb the rope, 2 steps high']); up[0]!.activate!(); expect(host.climb).toHaveBeenCalledWith(7n);
    expect(ropes.interactions('me', 0, stands(12, 7, false), map, () => NEW)).toEqual([]);
  });
});
