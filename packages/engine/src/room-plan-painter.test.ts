import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim/content/bootstrap-registry';
import { ROOM_FLOORS, ROOM_LONG_INLAYS, ROOM_ROUND_INLAYS, ROOM_WALLS, type RoomInlay, type RoomPlan } from '@orchard/sim/room-plan';
import { roomPlanCollisionForSpace, roomPlanForSpace } from '@orchard/sim/room-plan-space';
import { nativeRoomPicture, paintRoomPlan } from './room-plan-painter.js';
import { spaceTerrain } from './space-terrain.js';

const OUTSIDE = 0x13101a;
const registry = bootstrapContentRegistry(), tower = roomPlanForSpace(registry, 65_518)!.plan;
const small = (part: Partial<RoomPlan['rooms'][number]> = {}): RoomPlan => ({ arrival: [5, 6], exit: [5, 6], doors: [],
  rooms: [{ id: 'room', shapes: [[80, 104, 40]], height: 48, wall: 'panelled', floor: 'boards', ...part }] });

describe('painted rooms', () => {
  it('paints the same picture in pieces as in one', () => {
    const whole = paintRoomPlan(tower, 128, 64, 256, 256);
    let different = 0;
    for (const [dx, dy] of [[0, 0], [128, 0], [0, 128], [128, 128]] as const) {
      const part = paintRoomPlan(tower, 128 + dx, 64 + dy, 128, 128);
      part.pixels.forEach((colour, index) => { if (colour !== whole.pixels[(dy + Math.floor(index / 128)) * 256 + dx + index % 128]) different += 1; });
    }
    expect(different).toBe(0);
  });

  it('closes the rim round a round room: the floor never touches the dark', () => {
    const { pixels, width, height } = paintRoomPlan(small(), 0, 0, 320, 320), floor = (x: number, y: number) => Math.hypot(x / 2 - 80, y / 2 - 104) < 39;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) if (floor(x, y))
      for (const at of [y * width + x, y * width + x + 1, y * width + x - 1, (y + 1) * width + x, (y - 1) * width + x]) expect(pixels[at]).not.toBe(OUTSIDE);
    expect(pixels[0]).toBe(OUTSIDE);
  });

  it.each(ROOM_WALLS)('paints the wall %s in many tones', wall => {
    const { pixels } = paintRoomPlan(small({ wall }), 120, 48, 80, 60);
    expect(new Set(pixels).size).toBeGreaterThan(4);
  });
  it.each(ROOM_FLOORS)('paints the floor %s in a round and in a square room', floor => {
    for (const shape of [[80, 104, 40], [40, 64, 120, 144]] as const) {
      const colours = new Set(paintRoomPlan(small({ floor, shapes: [shape] }), 130, 180, 60, 60).pixels);
      expect(colours.size).toBeGreaterThan(1); expect(colours.has(OUTSIDE)).toBe(false);
    }
  });
  it.each<RoomInlay>([...ROOM_ROUND_INLAYS.map(look => ({ look, shape: [80, 104, 30] as const })), ...ROOM_LONG_INLAYS.map(look => ({ look, shape: [70, 60, 90, 150] as const }))])('lays $look into the floor', inlay => {
    const plain = paintRoomPlan(small(), 80, 140, 160, 130).pixels, laid = paintRoomPlan(small({ inlays: [inlay] }), 80, 140, 160, 130).pixels;
    expect(laid.filter((colour, index) => colour !== plain[index]).length).toBeGreaterThan(200);
  });

  it('keeps the size and the dark lines when the world is drawn at one pixel', () => {
    const native = nativeRoomPicture(paintRoomPlan(small(), 0, 0, 320, 320));
    expect([native.width, native.height, native.pixels.length]).toEqual([160, 160, 25_600]);
    expect(native.pixels[0]).toBe(OUTSIDE);
  });

  it('shows the very walls the server blocks', () => {
    const space = registry.spaces.get('space:mage_tower_ground')!, terrain = spaceTerrain(space, 1, 1, registry);
    expect(terrain.roomPlan).toBe(space.roomPlan);
    expect(terrain.blocked).toEqual(roomPlanCollisionForSpace(registry, space.spaceId)!.blocked);
  });
});
