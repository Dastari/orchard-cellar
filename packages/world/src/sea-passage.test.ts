import { bootstrapContentRegistry, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { passageEnd, passageNow, seaPassages } from '@orchard/sim/sea-passage';
import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { memoryTable } from './memory-table.fixture.js';
import { ashore, boardPassage, crewAt, joinCrew, leavePassage, rescueHarbour, tickPassages, type CrewedShip } from './sea-passage.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));
type Db = Parameters<typeof boardPassage>[0];
const registry = bootstrapContentRegistry(), passage = seaPassages(registry)[0]!, one = BigInt((passage.takes + passage.waits) * AUTHORITY_HZ), who = (at: number) => Identity.fromString(String(at).repeat(64));
const open: CollisionMap = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) };
const quay = (end: 0 | 1) => { const { spaceId, tileX, tileY } = passageEnd(passage, end); return { spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED }; };
function world(coins = 100n) {
  const db = { passage_rider: memoryTable('identity'), player_wallet: memoryTable('identity') } as unknown as Db;
  for (let at = 0; at < 10; at += 1) db.player_wallet.insert({ identity: who(at), balanceBronze: coins } as never);
  const place = { ...quay(0), facing: 'down' }, land = vi.fn(), overboard = vi.fn(), ships = new Map<bigint, CrewedShip>(), carry = vi.fn((_who: Identity, to: object) => { Object.assign(place, to); });
  return { db, place, land, carry, overboard, ships, coins: (at = 1) => db.player_wallet.identity.find(who(at))!.balanceBronze, tick: (tick: bigint, map = registry) => tickPassages(db, map, tick, { position: () => place, carry, land, ground: () => open, ship: id => ships.get(id) ?? null, overboard }) };
}

it('takes the fare, puts one on deck and says no to everybody it cannot take', () => {
  const { db, coins } = world(); boardPassage(db, registry, who(1), quay(0), 5n);
  expect(coins()).toBe(100n - BigInt(passage.price)); expect(db.passage_rider.identity.find(who(1))).toMatchObject({ passage: passage.id, toEnd: 1, place: 0, paid: passage.price });
  expect(() => boardPassage(db, registry, who(1), quay(0), 5n)).toThrow('passage_aboard'); expect(() => boardPassage(db, registry, who(2), quay(1), 5n)).toThrow('passage_away');
  expect(() => boardPassage(db, registry, who(2), { ...quay(0), x: 0 }, 5n)).toThrow('passage_not_here'); expect(() => boardPassage(db, registry, who(2), quay(0), BigInt(passage.waits * AUTHORITY_HZ + 5))).toThrow('passage_away');
  expect(() => boardPassage(world(1n).db, registry, who(1), quay(0), 5n)).toThrow('passage_too_dear');
  for (let at = 2; at <= passage.places; at += 1) boardPassage(db, registry, who(at), quay(0), 5n);
  expect(() => boardPassage(db, registry, who(9), quay(0), 5n)).toThrow('passage_full'); expect(coins(9)).toBe(100n);
});
it('carries its riders with it, all the way, and puts them ashore once', () => {
  const { db, place, land, tick } = world(); boardPassage(db, registry, who(1), quay(0), 5n);
  for (let at = 6n; at < one; at += 7n) { tick(at); const now = passageNow(passage, Number(at)); expect(Math.hypot(place.x / TILE_SIZE_FIXED - now.x, place.y / TILE_SIZE_FIXED - now.y)).toBeLessThan(3); }
  expect(land).not.toHaveBeenCalled(); tick(one + 1n); tick(one + 2n);
  expect(land).toHaveBeenCalledExactlyOnceWith(who(1), quay(1)); expect(db.passage_rider.identity.find(who(1))).toBeNull();
});
it('gives the fare back to whoever steps ashore before it leaves, and nobody steps off at sea', () => {
  const { db, coins } = world(); boardPassage(db, registry, who(1), quay(0), 5n);
  expect(() => leavePassage(db, registry, who(1), one - 5n)).toThrow('passage_under_way');
  expect(leavePassage(db, registry, who(1), 9n).end).toBe(0); expect(coins()).toBe(100n); expect(() => leavePassage(db, registry, who(1), 9n)).toThrow('passage_not_aboard');
});
it('leaves nobody at sea when a passage is closed', () => {
  const { db, land, tick } = world(); boardPassage(db, registry, who(1), quay(0), 5n);
  tick(one - 50n, { ...registry, seas: new Map([...registry.seas].map(([id, sea]) => [id, { ...sea, passages: sea.passages.map(row => ({ ...row, open: false })) }])) } as never);
  expect(land).toHaveBeenCalledExactlyOnceWith(who(1), quay(0)); expect(db.passage_rider.identity.find(who(1))).toBeNull();
});
it('puts people on free ground near the end of the quay', () => {
  const blocked = new Uint8Array(832 * 832), { tileX, tileY } = passageEnd(passage, 1); for (let y = tileY - 1; y <= tileY + 1; y += 1) for (let x = tileX - 1; x <= tileX + 1; x += 1) blocked[y * 832 + x] = 1;
  const to = ashore(passage, 1, { ...open, blocked }); expect(Math.max(Math.abs(to.x / TILE_SIZE_FIXED - .5 - tileX), Math.abs(to.y / TILE_SIZE_FIXED - .5 - tileY))).toBe(2);
});
it('takes friends along on a ship that somebody steers, as many as it has places for', () => {
  const { db, place, ships, tick, overboard, carry } = world(), sloop = { id: 7n, kind: 'orchard_sloop' }, everybody = () => true, ship: CrewedShip = { kind: 'orchard_sloop', spaceId: 0, x: 80_000, y: 80_000, heading: 16_384 };
  expect(joinCrew(db, who(1), sloop, everybody)).toBeNull(); expect(joinCrew(db, who(2), sloop, everybody)).toBeNull(); expect(() => joinCrew(db, who(3), sloop, everybody)).toThrow('passage_full'); expect(() => joinCrew(db, who(1), sloop, everybody)).toThrow('passage_aboard');
  // Somebody who left the game makes room for a friend who is there.
  expect(joinCrew(db, who(3), sloop, one => !one.isEqual(who(2)))?.isEqual(who(2))).toBe(true); expect(db.passage_rider.identity.find(who(3))).toMatchObject({ passage: 'ship:7', place: 1 });
  db.passage_rider.identity.delete(who(3)); ships.set(7n, ship); tick(1n); expect(place).toMatchObject(crewAt(ship, 0));
  ships.set(7n, { ...ship, x: 90_000, spaceId: 3 }); tick(2n); expect(place).toMatchObject(crewAt({ ...ship, x: 90_000, spaceId: 3 }, 0)); const moved = carry.mock.calls.length; tick(3n); expect(carry.mock.calls.length).toBe(moved);
  ships.clear(); tick(4n); expect(overboard).toHaveBeenCalledExactlyOnceWith(who(1)); expect(db.passage_rider.identity.find(who(1))).toBeNull();
});

it('recovers a rider when a passage disappears altogether', () => {
  const { db, tick, overboard } = world();
  boardPassage(db, registry, who(1), quay(0), 5n);
  tick(one - 50n, { ...registry, seas: new Map() });
  expect(overboard).toHaveBeenCalledExactlyOnceWith(who(1));
  expect(db.passage_rider.identity.find(who(1))).toBeNull();
});

it('keeps a berth through disconnection and gets a penniless passenger back without a refund exploit', () => {
  const island = registry.spaces.get('space:island')!;
  const spaces = new Map(registry.spaces);
  spaces.set('space:test_port', { ...island, id: 'space:test_port', spaceId: 1 });
  const seas = new Map(registry.seas);
  const sea = seas.get('sea:home_waters')!;
  const line = sea.passages[0]!;
  seas.set(sea.id, { ...sea, passages: [{ ...line, legs: [line.legs[0]!, { ...line.legs[0]!, space: 'space:test_port' }] }] });
  const both = { ...registry, spaces, seas };
  const { db, tick, land, coins } = world(BigInt(passage.price));
  const far = { ...quay(1), spaceId: 1 };
  boardPassage(db, both, who(1), quay(0), 5n);
  expect(coins()).toBe(0n);
  // Passage rows persist while the browser is away. Only the authority advances.
  tick(one - 2n, both);
  expect(db.passage_rider.identity.find(who(1))?.toEnd).toBe(1);
  tick(one, both);
  expect(land).toHaveBeenCalledWith(who(1), far);
  boardPassage(db, both, who(1), far, one + 1n);
  expect(db.passage_rider.identity.find(who(1))?.paid).toBe(0);
  leavePassage(db, both, who(1), one + 2n);
  expect(coins()).toBe(0n);
  boardPassage(db, both, who(1), far, one + 3n);
  tick(one * 2n, both);
  expect(land).toHaveBeenLastCalledWith(who(1), quay(0));
  expect(rescueHarbour(both, 0, open)).toEqual(quay(0));
  expect(rescueHarbour(both, 1, open)).toEqual(far);
  expect(rescueHarbour(both, 2, open)).toBeNull();
  expect(rescueHarbour(both, 1, { ...open, blocked: open.blocked.slice().fill(1) })).toBeNull();
});
