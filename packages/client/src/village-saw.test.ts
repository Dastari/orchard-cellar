import { describe, expect, it, vi } from 'vitest';
import { bootstrapContentRegistry } from '@orchard/sim';
import { VILLAGE_SAW } from '@orchard/engine/village-saw';
import { sawRuns, sawyers, standsStill } from './village-saw.js';

const registry = bootstrapContentRegistry(), ids = sawyers(registry), [id] = ids;
type Worker = { spaceId: number; x: number; y: number; moving: boolean; wanderDirection: string };
const at = (spaceId: number, tileX: number, tileY: number) => ({ spaceId, x: tileX * 256 + 128, y: tileY * 256 + 224 }), { workplace } = VILLAGE_SAW, there = at(workplace.spaceId, workplace.tileX, workplace.tileY);
const view = (worker?: Worker) => ({ content: { registry }, npcs: { get: vi.fn((one: bigint) => one === id ? worker : undefined) } });
const working = { ...there, moving: false, wanderDirection: 'working' }, still = (worker?: Worker) => { const asks = standsStill(view(worker)); return VILLAGE_SAW.parts.map(({ asset, tileX, tileY }) => asks(asset, tileX, tileY)); };

describe('the sawmill of the village (BUG-263)', () => {
  it('is the place of work of one resident, who has a bed and hours by the clock of the game', () => {
    expect(ids).toHaveLength(1);
    const { day, shop, questGiver } = [...registry.npcs.values()].find(({ runtimeId }) => BigInt(runtimeId) === id)!;
    expect(day).toMatchObject({ hours: { from: 9, to: 17 }, bed: expect.anything() });
    // Nobody waits at a counter for them, or for a quest.
    expect(shop).toBeUndefined(); expect(questGiver).toEqual([]);
  });

  it('runs while they work there, shaft and saw together', () => {
    expect(sawRuns(view(working))).toBe(true); expect(still(working)).toEqual([false, false, false, false]);
  });

  it('stands still, shaft and saw together, when nobody is there', () => {
    // In bed, on the way, at a break, in a talk, or too far away to be known.
    for (const worker of [{ ...there, moving: false, wanderDirection: 'sleep' }, { ...there, moving: true, wanderDirection: 'walking' }, { ...there, moving: true, wanderDirection: 'working' }, { ...there, moving: false, wanderDirection: 'break' }, { ...there, moving: false, wanderDirection: 'idle' }, undefined]) {
      expect(still(worker), JSON.stringify(worker)).toEqual([true, true, true, true]);
    }
  });

  it('stands still while they work somewhere else, as at the counter of the shop they live in', () => {
    const { day } = [...registry.npcs.values()].find(({ runtimeId }) => BigInt(runtimeId) === id)!;
    for (const place of [at(day!.bed!.spaceId, 17, 22), at(day!.bed!.spaceId, workplace.tileX, workplace.tileY), at(workplace.spaceId, workplace.tileX + 3, workplace.tileY)])
      expect(still({ ...working, ...place }), JSON.stringify(place)).toEqual([true, true, true, true]);
  });

  it('never stops the wheel or the shafts of other works, and asks after nobody for them', () => {
    const now = view(), asks = standsStill(now);
    expect([asks('scenery_village_waterwheel', 142, 393), asks('scenery_village_shaft', 184, 410), asks('scenery_village_shaft', 145, 445), asks('scenery_village_trip_hammer', 146, 393)]).toEqual([false, false, false, false]);
    expect(now.npcs.get).not.toHaveBeenCalled();
  });
});

describe('Willowharbour machinery (BUG-267)', () => {
  it('stops unattended benches, hammer drive, lathe, net winch and millstones', () => {
    const asks = standsStill(view());
    for (const [piece, x, y] of [
      ['sawbench', 150, 391], ['sawbench', 168, 411], ['steam_engine', 183, 411], ['shaft', 184, 411],
      ['trip_hammer', 186, 411], ['lathe', 171, 420], ['net_winch', 210, 391], ['millstone', 144, 444], ['shaft', 145, 444],
    ] as const) expect(asks('scenery_village_' + piece, x, y), piece).toBe(true);
  });

  it('shares the mill yard with the sawyer but never starts a different workshop', () => {
    const asks = standsStill(view(working));
    expect(asks('scenery_village_sawbench', 150, 391)).toBe(false);
    expect(asks('scenery_village_sawbench', 168, 411)).toBe(true);
    expect(asks('scenery_village_mill_sails', 148, 444)).toBe(false);
    expect(standsStill(view({ ...working, moving: true }))('scenery_village_sawbench', 150, 391)).toBe(true);
  });
});
