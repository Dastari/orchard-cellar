import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry, FIXED_UNITS_PER_PIXEL as U, positionCollides } from '@orchard/sim';
import { HOME_SEAT, roomPlanHomes } from '@orchard/sim/living/room-homes';
import { roomPlanCollisionForSpace } from '@orchard/sim/room-plan-space';
import { residentSeating, residentSeats, seatResidents } from './resident-seats.js';

const registry = bootstrapContentRegistry(), INN = registry.spaces.get('space:willow_inn')!.spaceId, homes = roomPlanHomes(registry);
/** Where residents stand on a tile. */
const on = (tileX: number, tileY: number) => ({ x: (tileX * 16 + 8) * U, y: (tileY * 16 + 6) * U });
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
  it('has a place for everybody who rests beside a seat of a house', () => {
    let places = 0;
    for (const { spaceId, furniture } of homes) for (const { kind, tileX, tileY } of furniture.filter(piece => HOME_SEAT.test(piece.kind))) for (const [x, y] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
      const at = on(tileX + x, tileY + y); if (positionCollides(at, roomPlanCollisionForSpace(registry, spaceId)!)) continue;
      expect(seatResidents(residentSeats(registry, spaceId), [somebody(1n, at)]).size, `${kind} ${tileX},${tileY} in ${spaceId} from ${x},${y}`).toBe(1); places++;
    }
    expect(places).toBeGreaterThan(60);
  });
  it('gives nobody the seat of somebody else, in whatever order they come', () => {
    const seats = residentSeats(registry, INN), people = [somebody(1n, on(18, 23)), somebody(2n, on(19, 23)), somebody(3n, on(20, 23)), somebody(4n, on(19, 24), 'eat')];
    const given = seatResidents(seats, people);
    expect(given.size).toBeGreaterThan(2);
    expect(new Set(given.values()).size).toBe(given.size);
    expect([...seatResidents(seats, [...people].reverse())].sort()).toEqual([...given].sort());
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
  });
});
