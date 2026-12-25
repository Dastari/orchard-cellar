import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { movePlayer, movementPositionAllowed, playerHitboxBounds, positionCollides } from './movement.js';
import {
  boundaryObstacles, fixtureObstacles, footObstacles, homesteadTentObstacles, interiorFixtureObstacles, JOIN_BOUNDS, joinFeet,
  OBJECT_BOUNDS, placedObjectObstacles, type PlacedObjectRow,
} from './object-bounds.js';
import { homesteadBoundaryTiles } from './spaces.js';
import { FIXED_UNITS_PER_PIXEL as U, type CollisionMap, type PlayerState, type Vec2Fixed } from './state.js';

const registry = bootstrapContentRegistry();
const open = (obstacles: CollisionMap['obstacles'], size = 32): CollisionMap => ({ width: size, height: size, blocked: new Uint8Array(size * size), obstacles: [...obstacles ?? []] });
const row = (kind: string, tileX: number, tileY: number, gateOpen = false): PlacedObjectRow => ({ kind, definitionId: `object:${kind}`, tileX, tileY, open: gateOpen, stateJson: JSON.stringify(kind === 'fence_gate' ? { open: gateOpen } : {}) });
const at = (x: number, y: number): Vec2Fixed => ({ x: x * U, y: y * U });
/** Can a player get from one point to another, one pixel at a time? */
function reaches(map: CollisionMap, from: Vec2Fixed, to: Vec2Fixed): boolean {
  const seen = new Set<string>(), queue = [from], key = (p: Vec2Fixed) => `${p.x}:${p.y}`;
  seen.add(key(from));
  for (let i = 0; i < queue.length; i += 1) {
    const p = queue[i]!;
    if (Math.abs(p.x - to.x) < U && Math.abs(p.y - to.y) < U) return true;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const next = { x: p.x + dx * U, y: p.y + dy * U };
      if (next.x < 8 * U || next.y < 16 * U || next.x > 248 * U || next.y > 248 * U || seen.has(key(next)) || !movementPositionAllowed(p, next, map)) continue;
      seen.add(key(next)); queue.push(next);
    }
  }
  return false;
}

describe('object bounds', () => {
  it('keeps a player who stands against any object on the right side of its drawing', () => {
    for (const [asset, bounds] of Object.entries(OBJECT_BOUNDS)) if (!bounds.flat) for (const [left, top, right, bottom] of bounds.feet) {
      expect(right, asset).toBeGreaterThan(left);
      expect(top, `${asset}: a player to the north must be behind it`).toBeLessThanOrEqual(bounds.line - 7);
      expect(bottom, `${asset}: a player to the south must be in front of it`).toBeGreaterThanOrEqual(bounds.line - 12);
    }
  });

  it.each(Object.keys(JOIN_BOUNDS))('joins %s pieces without a slit, in rows, columns and corners', family => {
    const pieces = (tiles: readonly (readonly [number, number])[]) => {
      const keys = new Set(tiles.map(String));
      return open(tiles.flatMap(([x, y]) => footObstacles(joinFeet(family, (keys.has(`${x},${y - 1}`) ? 1 : 0) | (keys.has(`${x + 1},${y}`) ? 2 : 0)
        | (keys.has(`${x},${y + 1}`) ? 4 : 0) | (keys.has(`${x - 1},${y}`) ? 8 : 0))!, x, y)), 16);
    };
    const ring: readonly (readonly [number, number])[] = [...[4, 5, 6, 7, 8].flatMap(x => [[x, 4], [x, 8]] as const), ...[5, 6, 7].flatMap(y => [[4, y], [8, y]] as const)];
    expect(reaches(pieces(ring), at(6 * 16 + 8, 7 * 16), at(2 * 16, 2 * 16))).toBe(false);
    expect(reaches(pieces(ring.filter(([x, y]) => x !== 6 || y !== 8)), at(6 * 16 + 8, 7 * 16), at(2 * 16, 2 * 16))).toBe(true);
  });

  it('lets everybody step into the mouth of a Delve from the south, and nobody through it', () => {
    const mouths = Object.entries(OBJECT_BOUNDS).filter(([asset]) => asset.startsWith('prop_delve_mouth_')); expect(mouths).toHaveLength(7);
    for (const [asset, bounds] of mouths) {
      const map = open(footObstacles(bounds.feet, 7, 7), 16), step = at(7 * 16 + 8, 8 * 16);
      expect(reaches(map, at(3 * 16, 12 * 16), step), asset).toBe(true);
      // It stands between the shoulders there, and the back lets nobody through.
      for (const side of [-8, 8]) expect(positionCollides(at(7 * 16 + 8 + side, 8 * 16), map), asset).toBe(true);
      expect(positionCollides(at(7 * 16 + 8, 7 * 16 + 8), map), asset).toBe(true);
    }
  });

  it('shuts a pen with its gate and leaves the open gate free', () => {
    const pen = (gateOpen: boolean) => {
      const rows = [4, 5, 6, 7, 8].flatMap(x => [row('fence', x, 4), x === 6 ? row('fence_gate', x, 8, gateOpen) : row('fence', x, 8)])
        .concat([5, 6, 7].flatMap(y => [row('fence', 4, y), row('fence', 8, y)]));
      return open(placedObjectObstacles(registry, rows).flat(), 16);
    };
    const inside = at(6 * 16 + 8, 7 * 16), outside = at(2 * 16, 2 * 16);
    expect(reaches(pen(false), inside, outside)).toBe(false);
    expect(reaches(pen(true), inside, outside)).toBe(true);
  });

  it('leaves no gap between a fence and something solid that it does not join', () => {
    // Walls of the pen: a fence row whose ends meet barrels, chests and whole blocked tiles.
    for (const kind of ['barrel', 'chest', 'furnace', 'hearth_streetlamp']) {
      const line = Array.from({ length: 16 }, (_, x) => row(x === 7 ? kind : 'fence', x, 7));
      expect(reaches(open(placedObjectObstacles(registry, line).flat(), 16), at(120, 90), at(120, 160)), kind).toBe(false);
      const column = Array.from({ length: 16 }, (_, y) => row(y === 7 ? kind : 'fence', 7, y));
      expect(reaches(open(placedObjectObstacles(registry, column).flat(), 16), at(90, 120), at(160, 120)), kind).toBe(false);
    }
  });

  it('stops a player at the drawn foot of a barrel instead of its tile', () => {
    const map = open(placedObjectObstacles(registry, [row('barrel', 5, 5)]).flat());
    expect(positionCollides(at(5 * 16 + 8 + 9, 6 * 16), map)).toBe(true);
    expect(positionCollides(at(5 * 16 + 8 + 10, 6 * 16), map)).toBe(false);
    let player: PlayerState = { position: at(5 * 16 + 8, 7 * 16 + 8), facing: 'up', moving: false, location: 'overworld' as PlayerState['location'] };
    for (let step = 0; step < 120; step += 1) player = movePlayer(player, 'up', map);
    // The barrel's front edge is its foot line, so the player stops with their body against it.
    expect(playerHitboxBounds(player.position).top).toBe(6 * 16 * U);
  });

  it('lets a player out of every object whose new foot covers where they stood', () => {
    for (const [asset, bounds] of Object.entries(OBJECT_BOUNDS)) {
      const map = open(footObstacles(bounds.feet, 16, 16)), [left, top, right, bottom] = bounds.feet[0]!;
      for (const [px, py] of [[left, top], [right, top], [left, bottom], [right, bottom], [(left + right) >> 1, bottom], [(left + right) >> 1, (top + bottom) >> 1]] as const) {
        const start = at(16 * 16 + 8 + px, 17 * 16 + py + 9);
        const seen = new Set<string>(), queue = [start];
        let free = false;
        for (let i = 0; i < queue.length && !free; i += 1) {
          free = !positionCollides(queue[i]!, map);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const next = { x: queue[i]!.x + dx * U, y: queue[i]!.y + dy * U }, key = `${next.x}:${next.y}`;
            if (!seen.has(key) && movementPositionAllowed(queue[i]!, next, map)) { seen.add(key); queue.push(next); }
          }
        }
        expect(free, `${asset} from ${px},${py} ${JSON.stringify(playerHitboxBounds(start))}`).toBe(true);
      }
    }
  });

  it('gives rooms, tents and the homestead boundary their drawn feet', () => {
    expect(interiorFixtureObstacles('island')).toEqual([]);
    expect(interiorFixtureObstacles('marlow_tent').length).toBeGreaterThan(0);
    expect(fixtureObstacles('no_such_kind', 1, 1)).toBeNull();
    const tent = homesteadTentObstacles(20, 20, true);
    expect(Math.min(...tent.map(o => o.left))).toBe((20 * 16 + 8 - 37) * U);
    expect(Math.max(...tent.map(o => o.bottom)) + 1).toBe((21 * 16 - 14) * U);
    const tiles = homesteadBoundaryTiles(), gate = tiles.find(tile => tile.kind === 'gate')!;
    const covers = (gateOpen: boolean) => boundaryObstacles(tiles, gateOpen).some(o => o.left <= (gate.tileX * 16 + 8) * U && o.right >= (gate.tileX * 16 + 8) * U
      && o.top <= (gate.tileY * 16 + 10) * U && o.bottom >= (gate.tileY * 16 + 10) * U);
    expect(covers(false)).toBe(true);
    expect(covers(true)).toBe(false);
  });
});
