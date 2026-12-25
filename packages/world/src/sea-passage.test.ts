import { bootstrapContentRegistry, TILE_SIZE_FIXED, type CollisionMap } from '@orchard/sim';
import { AUTHORITY_HZ } from '@orchard/sim/net-timing';
import { passageEnd, passageNow, seaPassages } from '@orchard/sim/sea-passage';
import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { memoryTable } from './memory-table.fixture.js';
import { ashore, boardPassage, crewAt, joinCrew, leavePassage, tickPassages, type CrewedShip } from './sea-passage.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));
type Db = Parameters<typeof boardPassage>[0];
const registry = bootstrapContentRegistry(), passage = seaPassages(registry)[0]!, one = BigInt((passage.takes + passage.waits) * AUTHORITY_HZ), who = (at: number) => Identity.fromString(String(at).repeat(64));
const open: CollisionMap = { width: 832, height: 832, blocked: new Uint8Array(832 * 832) };
const quay = (end: 0 | 1) => { const { spaceId, tileX, tileY } = passageEnd(passage, end); return { spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY + .5) * TILE_SIZE_FIXED }; };
function world(coins = 100n) {
  const db = { passage_rider: memoryTable('identity'), player_wallet: memoryTable('identity') } as unknown as Db;
  for (let at = 0; at < 10; at += 1) if (!db.player_wallet.identity.find(who(at))) db.player_wallet.insert({ identity: who(at), balanceBronze: coins } as never);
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
it('takes people up in a lift from its foot and down from its top, and lets them out behind its head', () => {
  const [id, sea] = [...registry.seas][0]!, { tileX, tileY } = passageEnd(passage, 0), foot = [tileX, tileY] as const, high = [tileX, tileY - 1] as const;
  const lift = { ...sea.passages[0]!, id: 'lift', craft: 'cage' as const, price: 0, places: 3, ends: [{ name: 'below', at: foot }, { name: 'above', at: high }] as const, legs: [{ space: sea.space, line: [foot, foot], high: [0, 4] }] }, map = { ...registry, seas: new Map([[id, { ...sea, passages: [lift] }]]) } as never;
  const at = (row: number) => ({ spaceId: quay(0).spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: row * TILE_SIZE_FIXED }), { db } = world();
  boardPassage(db, map, who(1), at(tileY + .1), 5n); expect(() => boardPassage(db, map, who(2), at(tileY - .1), 5n)).toThrow('passage_away'); expect(() => boardPassage(db, map, who(2), at(tileY + .1), one + 5n)).toThrow('passage_away');
  boardPassage(db, map, who(2), at(tileY - .1), one + 5n); expect([1, 2].map(rider => db.passage_rider.identity.find(who(rider))!.toEnd)).toEqual([1, 0]);
  const blocked = new Uint8Array(832 * 832); blocked[high[1] * 832 + high[0]] = 1; expect(ashore(seaPassages(map)[0]!, 1, { ...open, blocked })).toEqual({ spaceId: quay(0).spaceId, x: (tileX + .5) * TILE_SIZE_FIXED, y: (tileY - 1.5) * TILE_SIZE_FIXED });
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

it('lets nobody aboard at the lower end of a slide, though the seat lies there', () => {
  const slide = { ...registry, seas: new Map([...registry.seas!].map(([id, sea]) => [id, { ...sea, passages: sea.passages.map(data => ({ ...data, craft: 'slide' as const, oneWay: true as const })) }])) } as typeof registry, below = BigInt((passage.takes + passage.waits) * AUTHORITY_HZ + 5), { db, coins } = world();
  expect(() => boardPassage(db, slide, who(1), quay(1), below)).toThrow('passage_one_way'); expect(coins()).toBe(100n);
  expect(boardPassage(db, slide, who(1), quay(0), 5n)).toMatchObject({ spaceId: quay(0).spaceId }); expect(db.passage_rider.identity.find(who(1))).toMatchObject({ toEnd: 1 });
});
