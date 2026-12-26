import { bootstrapContentRegistry, nightKeepers, TILE_SIZE_FIXED } from '@orchard/sim';
import { describe, expect, it, vi } from 'vitest';
import { comesToDoor, counterCalls, knockAt, nightDoorNote, type NightView } from './night-shops.js';

const registry = bootstrapContentRegistry(), of = (id: string) => nightKeepers(registry).find(({ definition }) => definition === id)!;
const smith = of('npc:willow_smith'), inn = of('npc:willow_innkeeper'), door = { toSpace: smith.spaceId }, stranger = { everywhere: false, areas: new Set<string>() };
const view = (more: Partial<NightView> = {}, wanderDirection = 'sleep'): NightView => ({ registry, spaceId: 0, hour: 3, tick: 0n, lead: 0n, position: { x: 0, y: 0 }, own: undefined, welcome: stranger,
  npc: () => ({ spaceId: smith.spaceId, wanderDirection, displayName: 'Bram' }), ...more });
const own = (stage: string, npcId = smith.npcId) => ({ npcId, stage, dueTick: 0n });

describe('a shop door at night', () => {
  it('offers a knock where somebody sleeps behind a closed door', () => {
    expect(knockAt(view(), door)).toBe(smith); expect(knockAt(view({ own: own('past') }), door)).toBe(smith);
    for (const no of [view({ hour: 12 }), view({ own: own('called') }), view({ welcome: { ...stranger, everywhere: true } })]) expect(knockAt(no, door)).toBeNull();
    expect(knockAt(view(), { toSpace: inn.spaceId })).toBeNull(); expect(knockAt(view(), { toSpace: 0 })).toBeNull();
    // Newcomers just walk in, and nobody gets up for somebody whom the house never lets in.
    for (const welcome of [{ ...stranger, newcomer: true }, { ...stranger, blocked: new Set(smith.areas) }]) expect(knockAt(view({ welcome }), door)).toBeNull();
    expect(nightDoorNote(view({ welcome: { ...stranger, blocked: new Set(smith.areas) } }), door)).toBe('Private');
  });
  it('says when it opens and how long that is, and afterwards that somebody is coming', () => {
    // The clock of the game stands at six in the morning when it begins: an hour of 46 minutes a day, and of 200.
    expect(nightDoorNote(view({ hour: 6 }), door)).toBe('Closed, opens at 7, in about 2 minutes');
    expect(nightDoorNote(view({ hour: 6, lead: [{ atTick: 0n, calendarTick: 0n, dayMinutes: 200 }] }), door)).toBe('Closed, opens at 7, in about 8 minutes');
    expect(comesToDoor(view({ own: own('called') }), door)).toBe('Bram is getting up. Come in'); expect(comesToDoor(view(), door)).toBeNull(); expect(nightDoorNote(view({ hour: 12 }), door)).toBeNull();
  });
});

describe('the counter at night', () => {
  const inside = (keeper: typeof smith, more: Partial<NightView> = {}, does = 'sleep') => counterCalls(view({ spaceId: keeper.spaceId, ...more }, does), called);
  const called = vi.fn();
  it('has a bell at the inn for everybody, until the innkeeper is there', () => {
    const [bell] = inside(inn); expect(bell).toMatchObject({ prompt: '[E] Ring the bell', x: (inn.counter.tileX + .5) * TILE_SIZE_FIXED });
    bell!.activate(); expect(called).toHaveBeenCalledWith(inn);
    expect(inside(inn, {}, 'working')).toEqual([]); expect(inside(inn, { own: own('inside', inn.npcId) })).toEqual([]); expect(inside(inn, { hour: 12 }, 'break')).toEqual([]);
  });
  it('is no place to call from for somebody who slipped in, but for a guest it is, and by day for everybody', () => {
    expect(inside(smith)).toEqual([]);
    expect(inside(smith, { welcome: { everywhere: false, areas: new Set(smith.areas) } })).toMatchObject([{ prompt: '[E] Call Bram' }]); expect(inside(smith, { welcome: { ...stranger, everywhere: true } })).toHaveLength(1);
    expect(inside(smith, { hour: 12 })).toHaveLength(1); expect(inside(smith, { hour: 12 }, 'working')).toEqual([]);
  });
});
