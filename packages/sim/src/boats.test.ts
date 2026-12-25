import { sailingShip } from './sailing.js';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { runtimeNpcMount } from './content/npc-runtime.js';
import { isMountWithinReach } from './npc.js';
import { tileTargetInReach } from './tile-targeting.js';
import { movePlayerAtSpeed } from './movement.js';
import { movePlayerMounted } from './sailing-skills.js';
import { describe, expect, it } from 'vitest';
import { boardingTiles, boatPlacementClear, launchBerth, mountedSpeed, shipClearOf, vesselCollision, BOAT_MAX_HEALTH, boatFacingForDirection, boatProjectileBounds, findBoatDismountPosition, projectileTraversalCollision } from './boats.js';
import { DIRECTIONS, TILE_SIZE_FIXED, type CollisionMap, type Direction, type PlayerState, type Vec2Fixed } from './state.js';
import { cellFlags } from './cell-flags.js';

const sloopClear = (position: { readonly x: number; readonly y: number }, water: CollisionMap): boolean => shipClearOf('orchard_sloop', position, water);

/** Open water with a jetty that comes from the left, two tiles wide, as far as `head`. */
const jetty = (head: number, more: readonly (readonly [number, number])[] = []): CollisionMap => {
  const size = 40, blocked = Array.from({ length: size * size }, (_, at) => at % size <= head && [19, 20].includes(Math.floor(at / size))); for (const [x, y] of more) blocked[y * size + x] = true;
  return { width: size, height: size, blocked: cellFlags(blocked) };
};
const middle = (tileX: number, tileY: number) => ({ x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED });
describe('where a boat is launched', () => {
  const head = middle(10, 20), pointed = { tileX: 13, tileY: 20 };
  it('takes every ship from the head of a jetty, however much room it needs, near enough to step aboard', () => {
    const water = jetty(10); expect(tileTargetInReach(head.x, head.y, pointed)).toBe(true); expect(boatPlacementClear(middle(13, 20), water, 'trading_ketch')).toBe(false);
    for (const kind of ['orchard_sloop', 'fishing_smack', 'trading_ketch', 'mail_cutter']) {
      const berth = launchBerth(head, pointed, water, kind)!; expect(berth, kind).not.toBeNull(); expect(boatPlacementClear(berth, water, kind)).toBe(true);
      expect(isMountWithinReach(head, berth, bootstrapContentRegistry().npcs.get(`npc:${kind}`)!.mount!), kind).toBe(true);
    }
    expect(launchBerth(head, pointed, water, 'orchard_sloop')).toEqual(middle(13, 20));
  });
  it('goes round what lies moored at the head, and round other boats, but never past land', () => {
    const moored = jetty(10, [[11, 20], [12, 20]]), taken = (tileX: number, tileY: number) => tileX === 13 && tileY === 20;
    expect(launchBerth(head, pointed, moored, 'orchard_sloop')).not.toBeNull(); expect(launchBerth(head, pointed, jetty(10), 'orchard_sloop', taken)).not.toEqual(middle(13, 20));
    // a basin too small to turn in, with open water behind its wall
    const wall = Array.from({ length: 40 }, (_, at) => [[14, at], [at, 17], [at, 22]] as const).flat().filter(([x]) => x <= 14); expect(launchBerth(head, pointed, jetty(10, wall), 'orchard_sloop')).toBeNull();
  });
  it('leaves a rowing boat where one points, and nothing on land', () => {
    const water = jetty(10); expect(launchBerth(head, { tileX: 11, tileY: 20 }, water, 'boat')).toEqual(middle(11, 20)); expect(launchBerth(head, { tileX: 9, tileY: 20 }, water, 'orchard_sloop')).toBeNull();
    expect(launchBerth(head, { tileX: 11, tileY: 20 }, water, 'boat', () => true)).toBeNull();
  });
});

describe('boats', () => {
  it('preserves eight-way steering for directional boat presentation', () => {
    expect(boatFacingForDirection('upLeft')).toBe('upLeft');
    expect(boatFacingForDirection('downRight')).toBe('downRight');
    expect(boatFacingForDirection('left')).toBe('left');
  });

  it('lets arrows cross land or water but not terrain blocked to both', () => {
    const ground: CollisionMap = { width: 3, height: 1, blocked: cellFlags([false, true, true]) };
    const water: CollisionMap = { width: 3, height: 1, blocked: cellFlags([true, false, true]) };
    expect(projectileTraversalCollision(ground, water).blocked).toEqual(cellFlags([false, false, true]));
  });

  it('uses a long hull hitbox matching its cardinal orientation', () => {
    const horizontal = boatProjectileBounds({ x: 0, y: 0, facing: 'right' });
    const vertical = boatProjectileBounds({ x: 0, y: 0, facing: 'up' });
    const diagonal = boatProjectileBounds({ x: 0, y: 0, facing: 'upRight' });
    expect(horizontal.right - horizontal.left).toBeGreaterThan(horizontal.bottom - horizontal.top);
    expect(vertical.bottom - vertical.top).toBeGreaterThan(vertical.right - vertical.left);
    expect(diagonal).toEqual(horizontal);
    expect(BOAT_MAX_HEALTH).toBe(3);
  });

  it('only offers collision-free ground as a dismount location', () => {
    const ground: CollisionMap = {
      width: 7,
      height: 7,
      blocked: cellFlags(Array.from({ length: 49 }, (_, index) => ![2 * 7 + 5, 3 * 7 + 5].includes(index))),
    };
    expect(findBoatDismountPosition(
      { x: 3 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: 3 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 },
      'right',
      ground,
    )).toEqual({ x: 5 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2, y: 3 * TILE_SIZE_FIXED + TILE_SIZE_FIXED / 2 });
  });
});

it('launches off the pier, clears the swept bow on each substep and can reboard after landing', () => {
  const at = (x: number, y: number) => ({ x: (x + 0.5) * TILE_SIZE_FIXED, y: (y + 0.5) * TILE_SIZE_FIXED });
  const map = { width: 11, height: 11, originX: 216, originY: 396 };
  const pier = Array.from({ length: 121 }, (_, i) => i % 11 <= 3 && [4, 5].includes(Math.floor(i / 11)));
  const water = { ...map, blocked: cellFlags(pier) };
  const ground = { ...map, blocked: cellFlags(pier.map(value => !value)) };
  const position = at(222, 401);
  expect(sloopClear(position, water)).toBe(true);
  expect(sloopClear(at(221, 401), water)).toBe(false);
  expect(sloopClear(position, { ...water, obstacles: [{
    left: position.x + 400, right: position.x + 410, top: position.y, bottom: position.y + 10,
  }] })).toBe(false);
  const kind = 'orchard_sloop';
  expect(findBoatDismountPosition({ ...position, kind }, 'upRight', ground)).toEqual(at(219, 401));
  const collision = vesselCollision(water, kind);
  let player = { position, facing: 'left' as const, moving: false, location: 'estate' as const };
  for (let step = 0; step < 15; step++) {
    const next = movePlayerAtSpeed(player, 'left', collision, mountedSpeed(kind));
    player = { ...player, position: next.position };
  }
  expect(player.position.x).toBeLessThan(position.x);
  expect(sloopClear(player.position, water)).toBe(true);
  expect(vesselCollision(water, 'boat')).toBe(water);
  expect(mountedSpeed('boat')).toBe(1.4);
  expect(mountedSpeed('horse')).toBe(2);
  expect(mountedSpeed(kind)).toBe(3);
});

it.each(['boat', 'orchard_sloop'])('lets the player board a newly launched %s at maximum placement reach, and the long sloop from a tile further', kind => {
  const registry = bootstrapContentRegistry();
  const tile = { tileX: 222, tileY: 401 };
  const centre = { x: (tile.tileX + 0.5) * TILE_SIZE_FIXED, y: (tile.tileY + 0.5) * TILE_SIZE_FIXED };
  const mount = runtimeNpcMount(registry, { id: 100n, kind })!;
  const shore = { x: centre.x - 3 * TILE_SIZE_FIXED, y: centre.y };
  expect(tileTargetInReach(shore.x, shore.y, tile)).toBe(true);
  expect(isMountWithinReach(shore, centre, mount)).toBe(true);
  const furthest = centre.x - (kind === 'orchard_sloop' ? boardingTiles(sailingShip('orchard_sloop')!) : 3) * TILE_SIZE_FIXED;
  expect([furthest, furthest - 1].map(x => isMountWithinReach({ x, y: centre.y }, centre, mount))).toEqual([true, false]);
});

describe('a ship that lies close to something (BUG-196)', () => {
  const SIZE = 30, PIXEL = TILE_SIZE_FIXED / 16, REACH = 38;
  const chart = (land: (x: number, y: number) => boolean): CollisionMap => ({ width: SIZE, height: SIZE, blocked: cellFlags(Array.from({ length: SIZE * SIZE }, (_, i) => land(i % SIZE, Math.floor(i / SIZE)))) });
  const open = chart(() => false), middle = 15 * TILE_SIZE_FIXED;
  const box = (left: number, top: number, right: number, bottom: number) => ({ left: left * PIXEL + middle, top: top * PIXEL + middle, right: right * PIXEL + middle, bottom: bottom * PIXEL + middle });
  /** Each lies with one side along x = 15 tiles; the ship is east of it. */
  const things: readonly (readonly [string, CollisionMap])[] = [
    ['the land', chart(x => x < 15)],
    ['a pier', chart((x, y) => (x === 13 || x === 14) && y > 5 && y < 24)],
    ['the head of a pier', chart((x, y) => x < 15 && (y === 14 || y === 15))],
    ['a jetty of planks', { ...open, obstacles: [box(-6, -120, 0, 120)] }],
    ['a rope as thin as nothing', { ...open, obstacles: [box(0, -120, 0, 120)] }],
  ];
  /** The same place seen from another side: turned by quarters round the middle of the map. */
  const turned = ({ x, y }: Vec2Fixed, quarters: number): Vec2Fixed => quarters === 0 ? { x, y } : turned({ x: 2 * middle - y, y: x }, quarters - 1);
  const turnedMap = (map: CollisionMap, quarters: number): CollisionMap => quarters === 0 ? map : turnedMap({
    ...map, blocked: cellFlags(Array.from({ length: SIZE * SIZE }, (_, i) => map.blocked[(SIZE - 1 - i % SIZE) * SIZE + Math.floor(i / SIZE)] !== 0)),
    ...(map.obstacles === undefined ? {} : { obstacles: map.obstacles.map(({ left, top, right, bottom }) => ({ left: 2 * middle - bottom, right: 2 * middle - top, top: left, bottom: right })) }),
  }, quarters - 1);
  /** In pixels, to the nearest solid thing. */
  const distance = ({ x, y }: Vec2Fixed, map: CollisionMap): number => {
    let nearest = Infinity; const see = (left: number, top: number, right: number, bottom: number) => { nearest = Math.min(nearest, Math.hypot(Math.max(0, left - x, x - right), Math.max(0, top - y, y - bottom)) / PIXEL); };
    map.blocked.forEach((land, i) => { if (land !== 0) see(i % SIZE * TILE_SIZE_FIXED, Math.floor(i / SIZE) * TILE_SIZE_FIXED, (i % SIZE + 1) * TILE_SIZE_FIXED, (Math.floor(i / SIZE) + 1) * TILE_SIZE_FIXED); });
    for (const { left, top, right, bottom } of map.obstacles ?? []) see(left, top, right, bottom);
    return nearest;
  };
  const aboard = (position: Vec2Fixed): PlayerState => ({ position, facing: 'right', moving: false, location: 'estate' });
  const sail = (from: Vec2Fixed, direction: Direction, map: CollisionMap, steps: number, kind = 'orchard_sloop', watch?: (position: Vec2Fixed) => void) => {
    let player = aboard(from);
    for (let step = 0; step < steps; step += 1) { player = movePlayerMounted(player, direction, vesselCollision(map, kind), kind, 1000); watch?.(player.position); }
    return player.position;
  };
  const AWAY: readonly (readonly Direction[])[] = [['right', 'upRight', 'downRight'], ['down', 'downRight', 'downLeft'], ['left', 'upLeft', 'downLeft'], ['up', 'upLeft', 'upRight']];

  it.each(things)('sails away from %s, on every side, and in no direction any nearer', (_, plain) => {
    for (let side = 0; side < 4; side += 1) for (let gap = 30; gap <= 37; gap += 1) {
      const map = turnedMap(plain, side), from = turned({ x: middle + gap * PIXEL, y: middle }, side), start = distance(from, map);
      expect(start).toBe(gap); expect(sloopClear(from, map)).toBe(false);
      for (const direction of DIRECTIONS) {
        let last = start;
        const end = sail(from, direction, map, 60, 'orchard_sloop', position => { const now = distance(position, map); expect(now).toBeGreaterThanOrEqual(Math.min(last, REACH)); last = now; });
        if (AWAY[side]!.includes(direction)) { expect(sloopClear(end, map), `${side} ${gap} ${direction}`).toBe(true); expect(Math.hypot(end.x - from.x, end.y - from.y)).toBeGreaterThan(REACH * PIXEL); }
      }
    }
  });
  it('never gets through anything or over land, however it is steered', () => {
    let seed = 7; const next = () => { seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; return ((seed ^ (seed >>> 12)) >>> 0) / 2 ** 32; };
    const across: CollisionMap = { ...chart((x, y) => y === 9 || x === 0 || y === 0 || x === SIZE - 1), obstacles: [{ left: 0, right: SIZE * TILE_SIZE_FIXED, top: 14 * TILE_SIZE_FIXED, bottom: 14 * TILE_SIZE_FIXED }] };
    // Between the pier on row 9 and the rope at row 14 there is room for the ship; it starts close to one of them.
    for (let trip = 0; trip < 24; trip += 1) {
      const gap = (30 + trip % 8) * PIXEL, from = { x: middle, y: trip % 2 === 0 ? 10 * TILE_SIZE_FIXED + gap : 14 * TILE_SIZE_FIXED - gap };
      let at: Vec2Fixed = from, nearest = distance(from, across);
      for (let leg = 0; leg < 60; leg += 1) at = sail(at, DIRECTIONS[Math.floor(next() * DIRECTIONS.length)]!, across, 12, 'orchard_sloop', position => {
        const now = distance(position, across); expect(now).toBeGreaterThanOrEqual(Math.min(nearest, REACH)); nearest = now;
        expect(position.y).toBeGreaterThan(10 * TILE_SIZE_FIXED); expect(position.y).toBeLessThan(14 * TILE_SIZE_FIXED);
      });
    }
  });
  it('comes no nearer than its whole length lets it once it is in open water', () => {
    const quay = chart(x => x < 15), end = sail({ x: middle + 80 * PIXEL, y: middle }, 'left', quay, 200);
    expect(distance(end, quay)).toBeGreaterThanOrEqual(REACH); expect(distance(end, quay)).toBeLessThan(REACH + 1);
  });
  it('leaves a sloop that lies on land where it is', () => {
    const land = chart(() => true), from = { x: middle, y: middle };
    for (const direction of DIRECTIONS) expect(sail(from, direction, land, 30)).toEqual(from);
  });
  it('does not change a rowing boat: it lies right at the pier, gets away, and not through', () => {
    const pier = things[1]![1];
    expect(vesselCollision(pier, 'boat')).toBe(pier);
    const beside = sail({ x: middle + 60 * PIXEL, y: middle }, 'left', pier, 200, 'boat');
    expect(beside.x).toBeGreaterThan(middle); expect(beside.x).toBeLessThan(middle + 12 * PIXEL);
    for (const direction of AWAY[0]!) expect(sail(beside, direction, pier, 60, 'boat').x, direction).toBeGreaterThan(beside.x + 40 * PIXEL);
    expect(sail(beside, 'left', pier, 60, 'boat')).toEqual(beside);
  });
});
