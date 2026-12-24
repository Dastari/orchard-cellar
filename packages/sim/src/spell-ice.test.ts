import { describe, expect, it } from 'vitest';
import type { CollisionMap } from './state.js';
import { collisionTileIsBlocked, positionCollides, PLAYER_HITBOX_FOOT_OFFSET } from './movement.js';
import { iceCollision, icePath, nearestBank, readIce, standsByIce, writeIce } from './spell-ice.js';

/** Eight by three: land on x 0-1 and 6-7, a river of four tiles between. */
const river = (): CollisionMap => ({ width: 8, height: 3, blocked: Uint8Array.from({ length: 24 }, (_, i) => i % 8 >= 2 && i % 8 <= 5 ? 1 : 0) });
const wet = (map: CollisionMap) => (x: number, y: number) => x >= 0 && collisionTileIsBlocked(map, x, y);

describe('paths of ice', () => {
  it('runs straight on, starts at most two tiles away and ends at the far bank', () => {
    const freezes = wet(river());
    expect(icePath({ x: 1, y: 1 }, { x: 300, y: 40 }, 5, freezes)).toEqual([2, 3, 4, 5].map(x => ({ x, y: 1 })));
    expect(icePath({ x: 0, y: 1 }, { x: 300, y: 40 }, 3, freezes)).toEqual([2, 3, 4].map(x => ({ x, y: 1 })));
    expect(icePath({ x: 7, y: 0 }, { x: -9, y: 2 }, 5, freezes)).toEqual([5, 4, 3, 2].map(x => ({ x, y: 0 })));
    expect(icePath({ x: -1, y: 1 }, { x: 300, y: 0 }, 5, freezes)).toEqual([]);
    expect(icePath({ x: 1, y: 1 }, { x: -300, y: 0 }, 5, freezes)).toEqual([]);
    expect(icePath({ x: 1, y: 1 }, { x: 0, y: 0 }, 5, freezes)).toEqual([]);
  });
  it('opens its own tiles for people and leaves the map as it was', () => {
    const map = river(), path = icePath({ x: 1, y: 1 }, { x: 1, y: 0 }, 5, wet(map)), text = writeIce(path);
    expect(readIce(text)).toEqual(path); expect(readIce('')).toEqual([]);
    const over = iceCollision(map, [text]);
    expect([2, 3, 4, 5].map(x => collisionTileIsBlocked(over, x, 1))).toEqual([false, false, false, false]);
    expect(positionCollides({ x: 3.5 * 256, y: 0.9 * 256 }, over)).toBe(true); expect(collisionTileIsBlocked(map, 3, 1)).toBe(true);
    expect(iceCollision(map, [])).toBe(map);
    // One copy for each ground and set of paths, and a new one when a path has gone.
    expect(iceCollision(map, [text]).blocked).toBe(over.blocked); expect(iceCollision(map, [text]).obstacles).toBe(over.obstacles);
    const post = { left: 0, right: 9, top: 0, bottom: 9 };
    expect(iceCollision({ ...map, obstacles: [post] }, [text]).obstacles).toEqual([post, ...over.obstacles!]);
    expect(collisionTileIsBlocked(iceCollision(map, ['2:0']), 3, 1)).toBe(true);
    expect(() => iceCollision(map, ['99:99,-4:1'])).not.toThrow();
  });
  it('knows who stands on it and where the nearest bank is', () => {
    const map = river(), at = (x: number, y = 1) => ({ x: (x + 0.5) * 256, y: (y + 0.5) * 256 + PLAYER_HITBOX_FOOT_OFFSET }), tiles = readIce('3:1,4:1');
    expect([at(0), at(2), at(3), at(3, -1), at(7)].map(place => standsByIce(place, tiles))).toEqual([false, true, true, false, false]);
    expect([nearestBank(map, at(3)), nearestBank(map, at(4))]).toEqual([at(1), at(6)]);
    // A one-tile-tall bank bordered by water north and south still receives feet cleanly.
    const narrow: CollisionMap = { width: 8, height: 3, blocked: Uint8Array.from({ length: 24 }, (_, i) => Math.floor(i / 8) !== 1 || (i % 8 >= 2 && i % 8 <= 5) ? 1 : 0) };
    expect(nearestBank(narrow, at(3))).toEqual(at(1));
    expect(nearestBank({ ...map, blocked: new Uint8Array(24).fill(1) }, at(3))).toBeNull();
  });
  it('carries feet that stand on two rows across the water, from bank to bank', () => {
    const map = river(), feet = (y: number) => y + PLAYER_HITBOX_FOOT_OFFSET, over = iceCollision(map, ['2:1,3:1,4:1,5:1']);
    const crosses = (y: number) => { for (let x = 1.5 * 256; x <= 6.5 * 256; x += 16) if (positionCollides({ x, y }, over)) return false; return true; };
    // The middle of the feet is anywhere on the row of the ice; the map has a row above and below.
    expect([256 + 48, 256 + 128, 512 + 40].map(y => crosses(feet(y)))).toEqual([true, true, true]);
    expect([256 - 32, 512 + 128].map(y => crosses(feet(y)))).toEqual([false, false]);
  });
});
