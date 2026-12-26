import { AUTHORITY_TICKS_PER_DAY, bootstrapContentRegistry, calendarAtTick, SIM_STEPS_PER_AUTHORITY_TICK, TILE_SIZE_FIXED } from '@orchard/sim';
import { SHIP_DATA } from '@orchard/sim/sailing';
import { SHIP_PARTS } from '@orchard/sim/ship-parts';
import { groundOpen } from '@orchard/sim/sea-streams';
import { Identity } from 'spacetimedb';
import { expect, it, vi } from 'vitest';
import { holdTables, memoryTable } from './memory-table.fixture.js';
import { cartHoldNumber } from './horse-carts.js';
import { ensureShipHold, pilotHold } from './ship-cargo.js';
import { fitPart, haulNet, loseOutfit, partsOf, shipOf, showLoad } from './ship-outfit.js';

vi.mock('spacetimedb/server', () => import('spacetimedb'));
type Db = Parameters<typeof ensureShipHold>[0] & Parameters<typeof showLoad>[0] & Parameters<typeof haulNet>[0];
const owner = Identity.fromString('a'.repeat(64)), visitor = Identity.fromString('b'.repeat(64)), registry = bootstrapContentRegistry();
const boatOf = (kind: string) => ({ id: 100n, kind, health: 10, rider: owner });
function launch(kind: string) {
  const db = { ...holdTables(), chance_key: { id: { find: () => null } }, ship_outfit: memoryTable('boatId'), inventory_overflow: { insert: vi.fn() }, inventory_overflow_retry: { identity: { find: () => ({}), delete: vi.fn() } } } as unknown as Db;
  ensureShipHold(db, 100n, kind, owner);
  return { db, boat: boatOf(kind) };
}
const helm = { throttle: 1, speed: 90, anchor: 'up' }, open = { x: 460 * TILE_SIZE_FIXED, y: 500 * TILE_SIZE_FIXED };
/** So many ticks under the net, a quarter of a tile each. */
function trawl({ db, boat }: ReturnType<typeof launch>, ticks: number, from = open, calendar = 0n) {
  let caught = 0;
  for (let tick = 0; tick < ticks; tick += 1) if (haulNet(db, registry, boat, helm, { spaceId: 0, ...from }, { x: from.x + TILE_SIZE_FIXED / 4, y: from.y }, calendar, BigInt(tick))) caught += 1;
  return caught;
}

it('fits a part to the ship of whoever steers it, once', () => {
  const { db, boat } = launch('orchard_sloop');
  expect(fitPart(db, owner, boat, 'copper_sheathing')).toBe('copper_sheathing');
  const fast = (id: bigint) => shipOf(db, { ...boat, id })!.topSpeed;
  expect(fast(100n)).toBeGreaterThan(fast(7n));
  expect(() => fitPart(db, owner, boat, 'copper_sheathing')).toThrow('ship_part_fitted');
  expect(() => fitPart(db, visitor, boat, 'storm_sail')).toThrow('ship_of_somebody_else');
  expect(() => fitPart(db, owner, boat, 'rope')).toThrow('ship_part_unknown');
  expect(() => fitPart(db, owner, null, 'storm_sail')).toThrow('ship_part_no_ship');
  expect(() => fitPart(db, owner, { ...boat, kind: 'boat' }, 'storm_sail')).toThrow('ship_part_no_ship');
  expect(partsOf(db, 100n)).toEqual(['copper_sheathing']);
});

it('gives the parts of a lost ship back to its owner once', () => {
  const { db, boat } = launch('orchard_sloop'), give = vi.fn();
  for (const { item } of Object.values(SHIP_PARTS)) fitPart(db, owner, boat, item);
  loseOutfit(db, 100n, give); loseOutfit(db, 100n, give);
  expect(give.mock.calls).toEqual(Object.values(SHIP_PARTS).map(({ item }) => [owner, item])); expect(partsOf(db, 100n)).toEqual([]);
});

it('shows from outside how full the hold is, and keeps what is fitted', () => {
  const { db, boat } = launch('trading_ketch'); fitPart(db, owner, boat, 'storm_sail');
  const fill = (stacks: number) => {
    db.ship_hold.id.update({ ...db.ship_hold.boatId.find(100n)!, cells: Array.from({ length: stacks }, (_, index) => ({ index, itemKind: 'apple', quantity: 1, durability: 0, lit: false })) });
    showLoad(db, 100n); return db.ship_outfit.boatId.find(100n);
  };
  expect([0, 5, 20, 40, 0].map(stacks => fill(stacks)?.load)).toEqual([0, 1, 2, 3, 0]); expect(partsOf(db, 100n)).toEqual(['storm_sail']);
});

it('leaves the load of a horse cart to the cart', () => {
  const { db } = launch('orchard_sloop'), cart = cartHoldNumber(3n);
  db.ship_hold.id.update({ ...db.ship_hold.boatId.find(100n)!, boatId: cart, cells: [{ index: 0, itemKind: 'apple', quantity: 1, durability: 0, lit: false }] });
  showLoad(db, cart); expect(db.ship_outfit.boatId.find(cart)).toBeNull();
});

it('catches fish into the hold with the net out, about one in so many tiles, and stops when the hold is full', () => {
  const net = SHIP_DATA.fishing_smack!.net!, smack = launch('fishing_smack'), tiles = 1_200, caught = trawl(smack, tiles * 4);
  expect(caught).toBeGreaterThan(tiles / net.tiles / 2); expect(caught).toBeLessThan(tiles / net.tiles * 2);
  const hold = pilotHold(smack.db, owner, smack.boat)!;
  expect(hold.cells.every(({ itemKind }) => itemKind === net.item)).toBe(true); expect(hold.cells.reduce((sum, { quantity }) => sum + quantity, 0)).toBe(caught);
  const full = launch('fishing_smack');
  full.db.ship_hold.id.update({ ...full.db.ship_hold.boatId.find(100n)!, cells: Array.from({ length: hold.capacity }, (_, index) => ({ index, itemKind: 'apple', quantity: 1, durability: 0, lit: false })) });
  expect(trawl(full, tiles)).toBe(0); expect(trawl(launch('orchard_sloop'), tiles)).toBe(0);
});

it('catches more over a fishing ground than beside it', () => {
  const ground = [...registry.seas.values()].flatMap(({ grounds = [] }) => grounds).find(({ seasons }) => seasons.length === 4)!;
  const at = { x: ground.at[0] * TILE_SIZE_FIXED, y: ground.at[1] * TILE_SIZE_FIXED };
  const hours = Array.from({ length: 24 }, (_, hour) => BigInt(hour * AUTHORITY_TICKS_PER_DAY / 24)), isOpen = (tick: bigint) => groundOpen(ground, calendarAtTick(Number(tick) * SIM_STEPS_PER_AUTHORITY_TICK));
  const now = hours.find(isOpen)!, later = hours.find(tick => !isOpen(tick))!, catchOf = (from: typeof at, tick: bigint) => trawl(launch('fishing_smack'), 38_400, from, tick);
  const beside = catchOf(open, now);
  expect(catchOf(at, now)).toBeGreaterThan(beside * 1.8); expect(catchOf(at, later)).toBe(beside);
});
