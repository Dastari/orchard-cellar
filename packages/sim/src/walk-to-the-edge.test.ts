import { describe, expect, it } from 'vitest';
import { movementPositionAllowed, movePlayer, playerHitboxBounds, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { FIXED_UNITS_PER_PIXEL as PIXEL, TILE_SIZE_FIXED as TILE, type CollisionMap, type Direction, type Vec2Fixed } from './state.js';
import { expandStairRun, type TerrainTransition } from './terrain-elevation.js';
import { terrainPlaneCollisionBytesForElevationGrid } from './terrain-plane-collision.js';

type Level = (x: number, y: number) => number;
/** In the south the grass ends half a tile before its border: there the wall is drawn already. */
const LIP = 8;
/** `ring` closes the tiles along the top of every wall, as chunks published before this rule still do. */
function ground(size: number, level: Level, terrainTransitions: readonly TerrainTransition[] = [], ring = false, family: 'stone_1' | 'volcanic' = 'stone_1'): CollisionMap & { readonly level: Level } {
  const elevations = Int16Array.from({ length: size * size }, (_, i) => level(i % size, Math.floor(i / size)));
  const terrainPlaneBlocked = terrainPlaneCollisionBytesForElevationGrid(size, size, elevations, terrainTransitions, family), terrainMinimumElevation = Math.min(...elevations);
  const at: Level = (x, y) => x < 0 || y < 0 || x >= size || y >= size ? 0 : elevations[y * size + x]!;
  if (ring) for (let i = 0; i < elevations.length; i += 1) {
    const x = i % size, y = Math.floor(i / size);
    if (terrainTransitions.some(({ lowerTileX, lowerTileY, upperTileX, upperTileY }) => (x === lowerTileX && y === lowerTileY) || (x === upperTileX && y === upperTileY))) continue;
    if ([-1, 0, 1].some(dy => [-1, 0, 1].some(dx => at(x + dx, y + dy) < elevations[i]!))) terrainPlaneBlocked[(elevations[i]! - terrainMinimumElevation) * size * size + i] = 1;
  }
  return { width: size, height: size, blocked: new Uint8Array(size * size), elevations, terrainMinimumElevation, terrainTransitions, terrainPlaneBlocked, level: at };
}
/** Walks until something stops the player, and gives the foot box in pixels. */
function walk(map: CollisionMap, tileX: number, tileY: number, way: Direction) {
  let player = { position: { x: tileX * TILE + TILE / 2, y: tileY * TILE + TILE / 2 + PLAYER_HITBOX_FOOT_OFFSET }, facing: way, moving: false, location: 'estate' } as Parameters<typeof movePlayer>[0];
  for (let step = 0; step < 500; step += 1) player = movePlayer(player, way, map);
  const { left, right, top, bottom } = playerHitboxBounds(player.position);
  return { left: left / PIXEL, right: (right + 1) / PIXEL, top: top / PIXEL, bottom: (bottom + 1) / PIXEL };
}
/** The levels under the corners of the foot box. */
const levelsUnder = (map: { readonly level: Level }, position: Vec2Fixed) => {
  const { left, right, top, bottom } = playerHitboxBounds(position), tile = (value: number) => Math.floor(value / TILE);
  return [map.level(tile(left), tile(top)), map.level(tile(right), tile(top)), map.level(tile(left), tile(bottom)), map.level(tile(right), tile(bottom))];
};
/** Every place the player gets to from a tile, a pixel at a time. */
function reach(map: CollisionMap, tileX: number, tileY: number): Set<number> {
  const wide = map.width * 16, start = (tileY * 16 + 14) * wide + tileX * 16 + 8, seen = new Set([start]), list = [start];
  for (let next = list.pop(); next !== undefined; next = list.pop()) {
    const x = next % wide, y = Math.floor(next / wide);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const to = (y + dy) * wide + x + dx;
      if (x + dx < 0 || x + dx >= wide || seen.has(to) || !movementPositionAllowed({ x: x * PIXEL, y: y * PIXEL }, { x: (x + dx) * PIXEL, y: (y + dy) * PIXEL }, map)) continue;
      seen.add(to); list.push(to);
    }
  }
  return seen;
}
const positions = (map: CollisionMap, seen: Iterable<number>) => [...seen].map(at => ({ x: at % (map.width * 16) * PIXEL, y: Math.floor(at / (map.width * 16)) * PIXEL }));
const hill = (steps: number): Level => (x, y) => x >= 6 && x < 16 && y >= 6 && y < 16 ? steps : 0;

describe('the footprint of a hill', () => {
  it.each([1, 2, 5])('a hill of %i steps: on top to the real edge, and from outside up to its foot, on all four sides', (steps) => {
    const map = ground(22, hill(steps));
    expect(walk(map, 11, 11, 'up').top).toBe(6 * 16);
    expect(walk(map, 11, 11, 'down').bottom).toBe(16 * 16 - LIP);
    expect(walk(map, 11, 11, 'left').left).toBe(6 * 16);
    expect(walk(map, 11, 11, 'right').right).toBe(16 * 16);
    expect(walk(map, 11, 2, 'down').bottom).toBe(6 * 16);
    expect(walk(map, 11, 20, 'up').top).toBe(16 * 16);
    expect(walk(map, 2, 11, 'right').right).toBe(6 * 16);
    expect(walk(map, 20, 11, 'left').left).toBe(16 * 16);
  });

  it('a rim that is drawn inside its tile keeps the tile closed', () => {
    const map = ground(22, hill(2), [], false, 'volcanic');
    expect([walk(map, 11, 11, 'up').top, walk(map, 11, 11, 'down').bottom, walk(map, 11, 11, 'left').left, walk(map, 11, 11, 'right').right]).toEqual([7 * 16, 15 * 16, 7 * 16, 15 * 16]);
    expect([walk(map, 11, 2, 'down').bottom, walk(map, 11, 20, 'up').top]).toEqual([6 * 16, 16 * 16]);
  });

  it('a pit is the same the other way round', () => {
    const map = ground(22, (x, y) => -hill(2)(x, y));
    expect(walk(map, 11, 2, 'down').bottom).toBe(6 * 16 - LIP);
    expect(walk(map, 11, 20, 'up').top).toBe(16 * 16);
    expect(walk(map, 11, 11, 'up').top).toBe(6 * 16);
    expect(walk(map, 11, 11, 'down').bottom).toBe(16 * 16);
  });

  it.each([1, 2, 3, 4, 5, 6])('any shape of hills and pits (%i): the shoes stand on one level only, and wherever they fit they may stand', (seed) => {
    let state = seed * 7919;
    const random = () => { state = (state * 1103515245 + 12345) % 2147483648; return state / 2147483648; };
    const size = 12, lumps = Array.from({ length: 7 }, () => ({ x: 1 + Math.floor(random() * 8), y: 1 + Math.floor(random() * 8), w: 1 + Math.floor(random() * 4), h: 1 + Math.floor(random() * 4), up: random() < 0.7 ? 1 : -1 }));
    const map = ground(size, (x, y) => lumps.reduce((sum, { x: left, y: top, w, h, up }) => sum + (x >= left && x < left + w && y >= top && y < top + h ? up : 0), 0));
    const wrong: string[] = [];
    for (let tileY = 1; tileY < size - 1; tileY += 3) for (let tileX = 1; tileX < size - 1; tileX += 3) {
      const start = { x: (tileX * 16 + 8) * PIXEL, y: (tileY * 16 + 14) * PIXEL };
      if (!movementPositionAllowed(start, start, map)) continue;
      for (const at of positions(map, reach(map, tileX, tileY))) if (new Set(levelsUnder(map, at)).size > 1) wrong.push(`hangs over at ${at.x / PIXEL},${at.y / PIXEL}`);
    }
    for (let y = 22; y < size * 16; y += 1) for (let x = 4; x <= size * 16 - 4; x += 1) {
      const at = { x: x * PIXEL, y: y * PIXEL }, under = levelsUnder(map, at), overLip = levelsUnder(map, { x: at.x, y: at.y + LIP * PIXEL });
      if (new Set(under).size === 1 && overLip.every(level => level >= under[0]!) && !movementPositionAllowed(at, at, map)) wrong.push(`closed at ${x},${y}`);
    }
    expect(wrong.slice(0, 10)).toEqual([]);
  });
});

describe('stairs and the edge', () => {
  /** A plateau of two levels with a stair three tiles wide in its south side. */
  const stairs = expandStairRun({ x: 8, y: 14, direction: 'up', fromLevel: 0, toLevel: 2, width: 3 });
  const plateau: Level = (_, y) => Math.max(0, Math.min(2, 14 - y));

  it.each([false, true])('is the only way up and down, also over chunks that still have the closed ring (%s)', (ring) => {
    const open = ground(22, plateau, stairs, ring), shut = ground(22, plateau, [], ring);
    const levels = (map: CollisionMap & { readonly level: Level }, from: number) => new Set(positions(map, reach(map, 9, from)).flatMap(at => levelsUnder(map, at)));
    expect([...levels(open, 18)].sort()).toEqual([0, 1, 2]);
    expect([...levels(open, 5)].sort()).toEqual([0, 1, 2]);
    expect([...levels(shut, 18)]).toEqual([0]);
    expect([...levels(shut, 5)]).toEqual([2]);
  });

  it('walks up and down the middle of the stair', () => {
    const map = ground(22, plateau, stairs);
    expect(walk(map, 9, 18, 'up').top).toBeLessThan(12 * 16);
    expect(walk(map, 9, 5, 'down').bottom).toBeGreaterThan(15 * 16);
  });
});

it('somebody who already hangs over the back edge may only come back', () => {
  const map = ground(22, hill(1)), over = { x: 11 * TILE + TILE / 2, y: 6 * TILE + 8 * PIXEL }, step = (dy: number, dx = 0) => movementPositionAllowed(over, { x: over.x + dx * PIXEL, y: over.y + dy * PIXEL }, map);
  expect(levelsUnder(map, over)).toEqual([0, 0, 1, 1]);
  expect([step(1), step(-1), step(0, 1)]).toEqual([true, false, false]);
  // In a corner over two edges at once: off either of them.
  const corner = { x: 6 * TILE + 2 * PIXEL, y: over.y }, out = (dx: number, dy: number) => movementPositionAllowed(corner, { x: corner.x + dx * PIXEL, y: corner.y + dy * PIXEL }, map);
  expect([out(1, 0), out(0, 1), out(1, 1), out(-1, 1), out(1, -1), out(0, 0)]).toEqual([true, true, true, false, false, false]);
});
