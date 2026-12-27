import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { roomHolds, type RoomPlan } from '@orchard/sim/room-plan';
import { darkRooms, roomCover } from './room-dark.js';

const room = (id: string, shape: RoomPlan['rooms'][number]['shapes'][number]) => ({ id, shapes: [shape], height: 48, wall: 'panelled', floor: 'boards' }) as const;
/** A passage, with one room above it and one below. */
const plan: RoomPlan = { dark: true, arrival: [4, 12], exit: [4, 12], rooms: [room('passage', [32, 176, 192, 216]), room('above', [32, 80, 128, 128]), room('below', [32, 280, 192, 340])],
  doors: [{ bounds: [64, 128, 96, 176], floor: 'boards', posts: 'front' }, { bounds: [64, 216, 96, 280], floor: 'boards', posts: 'front' }] };
const black = (...seen: string[]) => {
  const { left, top, width, height, black: cover } = roomCover(plan, new Set(seen));
  return (x: number, y: number) => { expect(x >= left && y >= top && x < left + width && y < top + height, `${x}, ${y}`).toBe(true); return cover[(y - top) * width + x - left]; };
};

describe('the dark over rooms nobody has been in', () => {
  it('covers the whole house at first', () => { expect([...new Set(roomCover(plan, new Set()).black)]).toEqual([255]); });
  it('leaves a known room free with its wall and the rim round it, and nothing of its neighbours', () => {
    const at = black('passage');
    for (const [x, y] of [[33, 177], [191, 215], [110, 175], [150, 129], [27, 200], [196, 200], [150, 221]] as const) expect(at(x, y), `${x}, ${y}`).toBe(0);
    for (const [x, y] of [[100, 100], [100, 300], [25, 200], [150, 100], [150, 230], [150, 279]] as const) expect(at(x, y), `${x}, ${y}`).toBe(255);
  });
  it('lets the dark begin softly in the doorway of a room that is still dark, and shows no wall beside it', () => {
    const at = black('passage'), way = Array.from({ length: 15 }, (_, down) => at(80, 265 + down)!);
    expect(way[0]).toBe(0); expect(way.at(-1)).toBeGreaterThan(200); expect(way.toSorted((a, b) => a - b)).toEqual(way);
    expect(at(61, 260)).toBe(255); expect(at(99, 260)).toBe(255);
    expect(black('passage', 'below')(80, 279)).toBe(0); expect(black('passage', 'below')(61, 260)).toBe(0);
    // A side doorway also fades the post rising above its dark end so no bright stone sticks into the black.
    const side: RoomPlan = { dark: true, arrival: [4, 12], exit: [4, 12], rooms: [room('left', [32, 160, 144, 240]), room('right', [176, 160, 288, 240])],
      doors: [{ bounds: [144, 184, 176, 216], floor: 'boards', posts: 'side' }] };
    const { left, top, width, black: sideBlack } = roomCover(side, new Set(['left']));
    const sideAt = (x: number, y: number) => sideBlack[(y - top) * width + x - left]!;
    expect(sideAt(175, 190)).toBeGreaterThan(200);
    expect(sideAt(175, 175)).toBeGreaterThan(200);
  });
  it('keeps every pixel of an unseen round wall black beyond the doorway', () => {
    const tower = bootstrapContentRegistry().spaces.get('space:mage_tower_ground')!.roomPlan!;
    for (const entered of [new Set(['hall']), new Set(['hall', 'passages', 'library'])]) {
      const cover = roomCover({ ...tower, dark: true }, entered);
      const visible = (x: number, y: number) => cover.black[(y - cover.top) * cover.width + x - cover.left] !== 255;
      for (const room of tower.rooms) for (const shape of room.shapes) {
        if (entered.has(room.id) || shape.length !== 3) continue;
        const [cx, cy, radius] = shape;
        for (let x = cx - radius; x < cx + radius; x++) {
          let foot = cy - radius;
          while (foot < cy && !roomHolds(room, x + .5, foot + .5)) foot++;
          for (let y = foot - room.height; y < foot; y++) {
            if (tower.doors.some(({ bounds: [l, t, r, b] }) => x >= l && x < r && y >= t && y < b)) continue;
            if (visible(x, y)) throw new Error(`Wall visible at ${x},${y}`);
          }
        }
      }
      expect(visible(488, 156)).toBe(false);
      expect(visible(488, 201)).toBe(false);
      expect(visible(467, 180)).toBe(true);
    }
  });
  it('tells what stands in the dark, including things on a dark wall', () => {
    const { hides, plan: shown } = darkRooms(plan, new Set(['passage']));
    expect(hides(100, 100)).toBe(true); expect(hides(100, 60)).toBe(true);
    expect(hides(100, 200)).toBe(false); expect(hides(100, 160)).toBe(false); expect(hides(80, 150)).toBe(false); expect(hides(400, 400)).toBe(false);
    expect(shown.rooms.map(({ id }) => id)).toEqual(['passage']);
    expect(darkRooms({ ...plan, dark: undefined } as unknown as RoomPlan, new Set()).hides(100, 100)).toBe(false);
  });
});
