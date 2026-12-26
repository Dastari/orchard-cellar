import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, positionCollides } from '@orchard/sim';
import { PLAYER_HITBOX_FOOT_OFFSET } from '@orchard/sim/movement';
import { HOME_SEAT, roomPlanHomes, seatSide } from '@orchard/sim/living/room-homes';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import { villagers } from './gameplay-residents.js';
import { onTheirFeet, residentSeating, residentSeats, seatResidents, seenAt } from './resident-seats.js';

const registry = bootstrapContentRegistry(), INN = registry.spaces.get('space:willow_inn')!.spaceId, homes = roomPlanHomes(registry);
/** Where residents stand on a tile. */
const on = (tileX: number, tileY: number) => ({ x: (tileX * 16 + 8) * U, y: (tileY * 16 + 8) * U + PLAYER_HITBOX_FOOT_OFFSET });
const somebody = (id: bigint, at: { x: number; y: number }, activity = 'sit', moving = false) => ({ id, ...at, activity, moving });

describe('seats of residents', () => {
  it('finds what one can sit on, and to which side it looks', () => {
    const seats = residentSeats(registry, INN);
    expect(seats.filter(({ facing }) => facing === 'up')).toHaveLength(3);
    expect(seats).toContainEqual({ x: 284, foot: 352, depth: 352.5, facing: 'right' });
    expect(residentSeats(registry, 0)).toEqual([]);
    const barn = registry.spaces.get('space:willow_barn')!;
    expect(residentSeats(registry, barn.spaceId), 'a stool, and no joiner\'s bench').toHaveLength(1);
  });
  it('finds the seats of a castle, and keeps the throne and the high chair beside it', () => {
    const hall = registry.spaces.get('space:castle_ground')!, seats = residentSeats(registry, hall.spaceId);
    expect(seats.filter(({ x, facing }) => x === 246 && facing === 'right'), 'along the left wall').toHaveLength(4);
    expect(seats.filter(({ x, facing }) => x === 506 && facing === 'left'), 'along the right wall').toHaveLength(3);
    // The council table: three chairs behind it, and three before it that show their backs.
    expect(seats.filter(({ foot, facing }) => foot === 202 && facing === 'up')).toHaveLength(3);
    expect(seats.filter(({ x, foot, facing }) => x < 130 && foot === 154 && facing === 'down')).toHaveLength(3);
    expect(['castle_council_chair_red', 'castle_council_chair_back_plain', 'castle_bench'].map(seatSide)).toEqual(['down', 'up', 'down']);
    expect(['castle_throne', 'castle_high_chair', 'willow_joiner_bench', 'castle_banner'].map(seatSide)).toEqual([null, null, null, null]);
    const [throne] = hall.roomPlan!.things!.filter(({ object }) => object === 'object:castle_throne'), [x, foot] = throne!.at;
    for (const beside of [-24, 0, 24]) {
      const given = seatResidents(seats, [somebody(1n, { x: (x + beside) * U, y: (foot + 8) * U + PLAYER_HITBOX_FOOT_OFFSET })]);
      expect(given.size, `${beside} beside the throne`).toBe(0);
    }
  });
  it('has a place for everybody who rests beside a seat of a house', () => {
    let places = 0;
    for (const { spaceId, furniture } of homes) for (const { kind, tileX, tileY } of furniture.filter(piece => HOME_SEAT.test(piece.kind))) for (const [x, y] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
      const at = on(tileX + x, tileY + y); if (positionCollides(at, roomPlanCollisionForSpace(registry, spaceId)!)) continue;
      expect(seatResidents(residentSeats(registry, spaceId), [somebody(1n, at)]).size, `${kind} ${tileX},${tileY} in ${spaceId} from ${x},${y}`).toBe(1); places++;
    }
    expect(places).toBeGreaterThan(60);
  });
  it('gives nobody the seat of somebody else, in whatever order they come', () => {
    const seats = residentSeats(registry, INN), people = [somebody(1n, on(18, 23)), somebody(2n, on(19, 23)), somebody(3n, on(20, 23)), somebody(4n, on(22, 23), 'eat')];
    const given = seatResidents(seats, people);
    // Three chairs stand on that side of the long table, and the one between two of them comes too late.
    expect([...given.keys()].sort()).toEqual([1n, 3n, 4n]);
    expect(new Set(given.values()).size).toBe(3);
    expect([...seatResidents(seats, [...people].reverse())].sort()).toEqual([...given].sort());
  });
  it('lets nobody sit on the floor of a house, only outside', () => {
    const look = { figure: villagers.get('npc:willow_cook')!.work.figure, task: 'sit' } as const;
    expect(onTheirFeet(registry, INN, look)).toEqual({ figure: look.figure });
    expect(onTheirFeet(registry, 0, look)).toBe(look);
    expect(onTheirFeet(registry, INN, { ...look, task: 'work' }).task).toBe('work');
  });
  it('leaves those on their feet who walk, work or stand far from a seat', () => {
    const seats = residentSeats(registry, INN), beside = on(18, 23);
    expect(seatResidents(seats, [somebody(1n, beside, 'sit', true), somebody(2n, beside, 'working'), somebody(3n, on(16, 12))]).size).toBe(0);
  });
  it('reads what the world says of a resident', () => {
    const npc = { id: 7n, spaceId: INN, ...on(18, 23), moving: false, wanderDirection: 'break', residentAction: 'meal' };
    expect(residentSeating(registry, [npc]).has(7n)).toBe(true);
    expect(residentSeating(registry, [{ ...npc, wanderDirection: 'working', residentAction: '' }]).size).toBe(0);
    expect(residentSeating(registry, [{ ...npc, spaceId: 0 }]).size).toBe(0);
    // What they say hangs over the chair, and over their head when they stand.
    expect(seenAt(registry, [npc], npc)).toEqual({ x: 296 * U, y: 394 * U });
    expect(seenAt(registry, [npc], { ...npc, id: 8n })).toMatchObject({ x: npc.x, y: npc.y });
  });
});
