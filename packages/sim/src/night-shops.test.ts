import { describe, expect, it } from 'vitest';
import { bootstrapContentRegistry } from './content/bootstrap-registry.js';
import { parseNpcDefinition } from './content/npc-definition.js';
import { privateAreasAt } from './private-areas.js';
import { TILE_SIZE_FIXED } from './state.js';
import { callKeeper, NIGHT_COME_SECONDS, NIGHT_REST_SECONDS, NIGHT_STAY_SECONDS, nightDearerPermille, nightKeeperIn, nightKeeperOf, nightKeepers, nightServes, nightShopIsOpen, stepNightGuest } from './night-shops.js';

const registry = bootstrapContentRegistry(), rate = 20, seconds = (count: number) => BigInt(count * rate);
const keeper = (id: string) => nightKeepers(registry).find(({ definition }) => definition === id)!;

describe('shops at night', () => {
  it('answer a knock in every shop of the village, and a bell in the inn', () => {
    expect(nightKeepers(registry).map(({ definition, call, dearerPermille }) => [definition, call, dearerPermille]).sort()).toEqual([
      ['npc:bakery_seller', 'knock', 250], ['npc:willow_archivist', 'knock', 250], ['npc:willow_carpenter', 'knock', 250], ['npc:willow_furnisher', 'knock', 250],
      ['npc:willow_innkeeper', 'bell', 0], ['npc:willow_smith', 'knock', 250], ['npc:willow_storekeeper', 'knock', 250]]);
    for (const one of nightKeepers(registry)) {
      expect(one.words.length, one.name).toBeGreaterThan(0); expect(one.door, one.name).toBeDefined(); expect(nightKeeperIn(registry, one.spaceId)).toBe(one); expect(nightKeeperOf(registry, one.npcId)).toBe(one);
      // A door that never closes is never knocked at, and a bell needs a room into which everybody may go.
      expect(one.areas.length > 0, one.name).toBe(one.call === 'knock');
    }
  });
  it('wakes the keeper of the house, and leaves whoever only sleeps there in their rooms', () => {
    const lodger = registry.npcs.get('npc:furnisher_father')!, bed = lodger.day!.bed!;
    expect(nightKeeperOf(registry, BigInt(lodger.runtimeId))).toBeNull(); expect(nightKeeperIn(registry, bed.spaceId)?.definition).toBe('npc:willow_furnisher');
    // A knock opens the shop. The room with the bed stays closed.
    const rooms = privateAreasAt(registry, [], { spaceId: bed.spaceId, x: (bed.tileX + .5) * TILE_SIZE_FIXED, y: (bed.tileY + .9) * TILE_SIZE_FIXED }).map(({ id }) => id);
    expect(rooms).toContain('private_area:thread_and_timber_rooms'); expect(keeper('npc:willow_furnisher').areas).toEqual(['private_area:thread_and_timber']);
  });
  it('ask a quarter more by the hour, and not in the first minute after closing', () => {
    const { npcId } = keeper('npc:willow_smith'), inn = keeper('npc:willow_innkeeper');
    expect([nightDearerPermille(registry, npcId, 12, 12), nightDearerPermille(registry, npcId, 21, 20), nightDearerPermille(registry, npcId, 21, 21), nightDearerPermille(registry, npcId, 3, 3), nightDearerPermille(registry, npcId, 7, 6)]).toEqual([0, 0, 250, 250, 0]);
    expect(nightDearerPermille(registry, inn.npcId, 3, 3)).toBe(0); expect([nightShopIsOpen(registry, inn, 12), nightShopIsOpen(registry, inn, 3)]).toEqual([true, false]);
    expect(nightDearerPermille(registry, BigInt(registry.npcs.get('npc:marlow')!.runtimeId), 3, 3)).toBe(0);
  });
  it('sell food at the inn by themselves, while the cook sleeps', () => {
    expect(registry.shops.get('shop:willow_innkeeper')!.offers.map(({ item }) => item)).toEqual(expect.arrayContaining(['item:cooked_beef', 'item:cooked_fish', 'item:orchard_tea']));
  });
});

describe('a customer at night', () => {
  const knock = callKeeper(null, { tick: 0n, rate, inHouse: false })!, open = false;
  it('has a minute to come in, then ten to buy, and may knock again at once after leaving', () => {
    expect(knock).toEqual({ stage: 'called', sinceTick: 0n, dueTick: seconds(NIGHT_COME_SECONDS) });
    const inside = stepNightGuest(knock, { tick: 100n, rate, inHouse: true, open })!;
    expect(inside).toEqual({ stage: 'inside', sinceTick: 100n, dueTick: 100n + seconds(NIGHT_STAY_SECONDS) }); expect(nightServes(inside)).toBe(true);
    expect(stepNightGuest(inside, { tick: 5_000n, rate, inHouse: true, open })).toBe(inside);
    expect(stepNightGuest(inside, { tick: 5_000n, rate, inHouse: false, open })).toBeNull();
  });
  it('lets the keeper sleep for a minute when the time is over', () => {
    const inside = callKeeper(null, { tick: 0n, rate, inHouse: true })!, past = stepNightGuest(inside, { tick: inside.dueTick, rate, inHouse: true, open })!;
    expect(past.stage).toBe('past'); expect(nightServes(past)).toBe(false);
    expect(callKeeper(past, { tick: past.dueTick - 1n, rate, inHouse: true })).toBeNull(); expect(callKeeper(past, { tick: past.dueTick, rate, inHouse: true })?.stage).toBe('inside');
    expect(stepNightGuest(past, { tick: past.sinceTick + seconds(NIGHT_REST_SECONDS), rate, inHouse: true, open })).toBeNull();
    // Nobody came in after the knock.
    expect(stepNightGuest(knock, { tick: knock.dueTick, rate, inHouse: false, open })?.stage).toBe('past');
  });
  it('goes on being served when the shop opens, for a keeper may be asleep behind an open door', () => {
    const inside = callKeeper(null, { tick: 0n, rate, inHouse: true })!; expect(stepNightGuest(inside, { tick: 50n, rate, inHouse: true, open: true })).toBe(inside);
    expect(stepNightGuest({ ...inside, stage: 'past' }, { tick: 50n, rate, inHouse: true, open: true })).toBeNull();
  });
  it('needs no knock any more when the shop opens, and a second knock changes nothing', () => {
    expect(stepNightGuest(knock, { tick: 5n, rate, inHouse: false, open: true })).toBeNull(); expect(callKeeper(knock, { tick: 40n, rate, inHouse: false })).toBe(knock);
  });
});

describe('what stands in the data about it', () => {
  const smith = registry.npcs.get('npc:willow_smith')!, night = smith.day!.night!;
  it('needs an hour of the night or a way to call them, and words for it', () => {
    expect(parseNpcDefinition(smith).day).toEqual(smith.day); expect(registry.npcs.get('npc:willow_storekeeper')!.day!.night!.until).toBe(1);
    for (const wrong of [{}, { until: 12 }, { call: 'shout', words: night.words }, { call: 'knock' }, { ...night, words: [] }, { ...night, words: ['a'.repeat(81)] }, { ...night, dearerPermille: 1_001 }]) expect(() => parseNpcDefinition({ ...smith, day: { night: wrong } }), JSON.stringify(wrong)).toThrow('$.day.night');
  });
});
