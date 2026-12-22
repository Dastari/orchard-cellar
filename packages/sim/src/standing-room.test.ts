import { describe, expect, it } from 'vitest';
import { positionCollides } from './movement.js';
import { standingRoomRescue } from './standing-room.js';
import { TILE_SIZE_FIXED as T, type CollisionMap, type CollisionObstacle } from './state.js';

const box = (left: number, top: number, right: number, bottom: number): CollisionObstacle => ({ left: left * 16, top: top * 16, right: right * 16 - 1, bottom: bottom * 16 - 1 });
const ground = (...obstacles: CollisionObstacle[]): CollisionMap => ({ width: 20, height: 20, blocked: new Uint8Array(400), obstacles });
const here = { x: 10 * T, y: 10 * T };

describe('standing room after objects have grown', () => {
  it('leaves an actor alone who can walk, also out of one object', () => {
    expect(standingRoomRescue(here, ground())).toBeNull();
    expect(standingRoomRescue(here, ground(box(150, 145, 166, 156)))).toBeNull();
  });
  it('moves an actor out of a gap between two walls', () => {
    // Free ground 12 wide and 10 deep, closed all round.
    const map = ground(box(140, 120, 180, 146), box(140, 156, 180, 180), box(130, 120, 154, 180), box(166, 120, 190, 180));
    const next = standingRoomRescue(here, map)!;
    expect(next).not.toBeNull();
    expect(positionCollides(next, map)).toBe(false);
    expect(Math.hypot(next.x - here.x, next.y - here.y)).toBeLessThanOrEqual(3 * T);
  });
  it('does not open a small pen or lift anyone off the water', () => {
    const pen = ground(box(136, 126, 184, 130), box(136, 170, 184, 174), box(136, 126, 140, 174), box(180, 126, 184, 174));
    expect(standingRoomRescue(here, pen)).toBeNull();
    expect(standingRoomRescue(here, { ...ground(box(150, 145, 166, 156)), blocked: new Uint8Array(400).fill(1) })).toBeNull();
  });
});
