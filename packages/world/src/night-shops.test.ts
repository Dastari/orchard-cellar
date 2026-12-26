import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('spacetimedb/server', () => {
  const column: object = new Proxy({}, { get: () => () => column });
  return { table: () => ({}), t: new Proxy({}, { get: () => () => column }), SenderError: class SenderError extends Error {} };
});
import { bootstrapContentRegistry, nightKeepers, TILE_SIZE_FIXED } from '@orchard/sim';
import { memoryTable } from './memory-table.fixture.js';
import { callShopkeeper, isCalledUp, letInBy, ownNightShopRows, tickNightShops, wasJustServed } from './night-shops.js';

const registry = bootstrapContentRegistry(), of = (id: string) => nightKeepers(registry).find(({ definition }) => definition === id)!, smith = of('npc:willow_smith'), inn = of('npc:willow_innkeeper');
const me = { toHexString: () => 'me', isEqual: (other: { toHexString(): string }) => other.toHexString() === 'me' };
const db = {
  night_guest: memoryTable('identity', { by_keeper: row => row['npcId'] }), world_npc: memoryTable('id'), player_position: memoryTable('identity'), player_stats: memoryTable('identity'),
  world_clock: memoryTable('id'), world_speech: memoryTable('id', { by_space: row => row['spaceId'] }),
};
const ctx = { db, sender: me } as never;
let tick = 1_000n, hour = 3, welcome = false;
const place = (spaceId: number, tileX: number, tileY: number) => ({ spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + 1) * TILE_SIZE_FIXED });
const stand = (spaceId: number, tileX: number, tileY: number) => { db.player_position['identity' as 'id'].delete(me); db.player_position.insert({ identity: me, ...place(spaceId, tileX, tileY) }); };
const atDoor = () => stand(0, smith.door!.tileX, smith.door!.tileY), atCounter = (one = smith) => stand(one.spaceId, one.counter.tileX, one.counter.tileY + 2);
const does = (one: typeof smith, wanderDirection: string, spaceId = one.spaceId) => { db.world_npc.id.delete(one.npcId); db.world_npc.insert({ id: one.npcId, health: 100, moving: false, wanderDirection, displayName: one.name, ...place(spaceId, one.counter.tileX, one.counter.tileY) }); };
const call = (npcId = smith.npcId) => callShopkeeper(ctx, registry, { hour: () => hour, welcome: () => welcome }, npcId);
const step = (count = 1, players = db.player_position.all()) => { for (let n = 0; n < count; n += 1) tickNightShops(ctx, registry, { tick: tick += 1n, hour, players: players as never }); };
const stage = () => ownNightShopRows(ctx)[0]?.stage, said = () => db.world_speech.all().map(({ body }) => body);

beforeEach(() => {
  for (const table of Object.values(db)) table.restore(new Map());
  tick = 1_000n; hour = 3; welcome = false;
  db.world_clock.insert({ id: 0, get authorityTick() { return tick; } }); db.player_stats.insert({ identity: me, healthCenti: 5_000 });
  does(smith, 'sleep'); does(inn, 'sleep');
});

describe('a knock at a shop', () => {
  it('gets the keeper up, opens the shop and not the bedroom, and is answered at the counter once', () => {
    atDoor(); expect(isCalledUp(ctx, smith.npcId)).toBe(false); call();
    expect(stage()).toBe('called'); expect(isCalledUp(ctx, smith.npcId)).toBe(true); expect(isCalledUp(ctx, inn.npcId)).toBe(false);
    expect([...letInBy(ctx, registry, me as never)]).toEqual(['private_area:ember_and_iron']);
    atCounter(); step(20); expect(stage()).toBe('inside'); expect(said()).toEqual([]);
    does(smith, 'working'); step(3); expect(said()).toHaveLength(1); expect(smith.words).toContain(said()[0]);
    db.world_speech.restore(new Map()); step(50); expect(said()).toEqual([]);
  });
  it('is over when the customer leaves, and ends by itself after ten minutes with a moment to go', () => {
    atDoor(); call(); atCounter(); step(); atDoor(); step(); expect(stage()).toBeUndefined(); expect(isCalledUp(ctx, smith.npcId)).toBe(false);
    call(); atCounter(); step(); tick += 12_000n; step();
    expect(stage()).toBe('past'); expect(isCalledUp(ctx, smith.npcId)).toBe(false); expect(letInBy(ctx, registry, me as never).size).toBe(0);
    expect(wasJustServed(ctx, registry, me as never, 'private_area:ember_and_iron')).toBe(true); expect(wasJustServed(ctx, registry, me as never, 'private_area:ember_and_iron_rooms')).toBe(false);
    atDoor(); expect(() => call()).toThrow('shop_keeper_tired'); step(1_200); expect(stage()).toBeUndefined(); call(); expect(stage()).toBe('called');
  });
  it('goes unheard where it makes no sense', () => {
    stand(0, smith.door!.tileX + 5, smith.door!.tileY); expect(() => call()).toThrow('shop_out_of_reach');
    atDoor(); hour = 12; expect(() => call()).toThrow('shop_is_open'); hour = 3;
    does(smith, 'walking', 0); expect(() => call()).toThrow('shop_nobody_home'); expect(() => call(1n)).toThrow('shop_nobody_home');
    expect(db.night_guest.all()).toEqual([]);
  });
  it('is no help to somebody who slipped in, while a guest may call from the counter', () => {
    atCounter(); expect(() => call()).toThrow('npc_asleep'); welcome = true; call(); expect(stage()).toBe('inside');
  });
  it('ends when the customer leaves the game', () => { atDoor(); call(); step(1, []); expect(stage()).toBeUndefined(); });
});

describe('a word at the counter', () => {
  it('rings for the innkeeper at any hour of the night, and only from the counter', () => {
    atCounter(inn); call(inn.npcId); expect(stage()).toBe('inside'); expect(letInBy(ctx, registry, me as never).size).toBe(0);
    stand(0, inn.door!.tileX, inn.door!.tileY); step(); expect(stage()).toBeUndefined(); expect(() => call(inn.npcId)).toThrow('shop_out_of_reach');
  });
  it('wakes a keeper who fell asleep while the shop is open, and costs no scolding', () => {
    hour = 20; atCounter(); call(); step(5); expect(stage()).toBe('inside'); does(smith, 'working'); step(5); expect(said()).toEqual([]);
    atDoor(); step(); atCounter(); expect(() => call()).toThrow('shop_is_open');
  });
});
