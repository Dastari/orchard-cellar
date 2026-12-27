import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseSpaceContentDefinition } from './content/world-definition.js';
import { newRoomAt, roomsBehindDoors, seenPlan } from './room-dark.js';
import type { RoomPlan } from './room-plan.js';

const room = (id: string, shape: RoomPlan['rooms'][number]['shapes'][number]) => ({ id, shapes: [shape], height: 48, wall: 'panelled', floor: 'boards' }) as const;
/** A hall with a way out, a round room behind it, and a store that only the round room leads to. */
const plan: RoomPlan = { dark: true, arrival: [4, 8], exit: [4, 9], rooms: [room('hall', [32, 96, 128, 160]), room('round', [208, 128, 40]), room('store', [176, 208, 240, 256])],
  doors: [{ bounds: [128, 112, 176, 144], floor: 'boards', posts: 'side' }, { bounds: [192, 160, 224, 208], floor: 'boards', posts: 'front' }, { bounds: [56, 160, 88, 192], floor: 'boards', posts: 'front' }],
  things: [{ object: 'object:hall', at: [60, 110] }, { object: 'object:way', at: [150, 130] }, { object: 'object:round', at: [208, 120] }, { object: 'object:store', at: [200, 240] }],
  lamps: [{ at: [60, 80], radius: 60, light: 'warm' }, { at: [208, 70], radius: 60, light: 'warm' }] };
const seen = (...rooms: string[]) => new Set(rooms), shown = (...rooms: string[]) => seenPlan(plan, seen(...rooms));

describe('rooms that stay dark until somebody has been in them', () => {
  it('opens a room when somebody stands in it, and not from its doorway', () => {
    expect(newRoomAt(plan, seen(), 60, 130)).toBe('hall');
    expect(newRoomAt(plan, seen('hall'), 60, 130)).toBeNull();
    for (const x of [130, 150, 166]) expect(newRoomAt(plan, seen('hall'), x, 130)).toBeNull();
    expect(newRoomAt(plan, seen('hall'), 190, 130)).toBe('round');
    expect(newRoomAt(plan, seen('hall'), 300, 300)).toBeNull();
  });
  it('knows which rooms a doorway joins, also a round one and the way out', () => {
    expect([...roomsBehindDoors(plan).values()].map(rooms => rooms.map(({ id }) => id))).toEqual([['hall', 'round'], ['round', 'store'], ['hall']]);
  });
  it('shows known rooms, their doorways, and the things and lamps in them', () => {
    expect(shown()).toMatchObject({ rooms: [], doors: [], things: [], lamps: [] });
    const hall = shown('hall');
    expect(hall.rooms.map(({ id }) => id)).toEqual(['hall']); expect(hall.doors).toEqual([plan.doors[0], plan.doors[2]]);
    expect(hall.things?.map(({ object }) => object)).toEqual(['object:hall', 'object:way']); expect(hall.lamps).toEqual([plan.lamps![0]]);
    expect(shown('hall', 'round').things).toHaveLength(3); expect(shown('hall', 'round', 'store')).toEqual(plan);
  });
  it('changes nothing in a place that does not ask for it', () => {
    const { arrival, exit, rooms, doors } = plan, plain: RoomPlan = { arrival, exit, rooms, doors };
    expect(seenPlan(plain, seen())).toBe(plain); expect(newRoomAt(plain, seen(), 60, 130)).toBeNull();
    const dark = [...bootstrapContentRegistry().spaces.values()].filter(space => space.roomPlan?.dark === true);
    expect(dark).toHaveLength(6);
    expect(dark.every(space => space.id.startsWith('space:country_house_'))).toBe(true);
  });
  it('is switched on in the content of a place', () => {
    const tower = [...bootstrapContentRegistry().spaces.values()].find(space => space.spaceId === 65_518)!, change = (dark: unknown) => ({ ...tower, roomPlan: { ...tower.roomPlan, dark } });
    const parse = (value: unknown) => parseSpaceContentDefinition(JSON.parse(JSON.stringify(value)));
    expect(parse(change(true)).roomPlan?.dark).toBe(true); expect(parse(tower).roomPlan).not.toHaveProperty('dark');
    expect(() => parse(change(false))).toThrow(/expected true/u);
  });
});
